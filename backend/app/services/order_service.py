
import httpx
from loguru import logger
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified

from app.core.config import settings
from app.db.models import (
    Address,
    Cart,
    CartItem,
    Order,
    OrderEvent,
    OrderItem,
    OrderStatus,
    PaymentStatus,
    Product,
    Refund,
)
from app.schemas.order import CheckoutDetails, DirectCheckoutItem
from app.services import coupon_service, payment_terms_service, shipping_service
from app.services.cart_service import options_key, resolve_variant_details
from app.utils.redis import cache_delete, cache_delete_pattern
from app.utils.variant_pricing import (
    StockMapMissingError,
    adjust_combo_stock,
    option_ids_from_selection,
    unit_cost_for,
)


async def invalidate_product_cache(db: AsyncSession, product_ids: set[int]) -> None:
    product_ids = {pid for pid in product_ids if pid is not None}
    if not product_ids:
        return
    slugs = (await db.execute(select(Product.slug).where(Product.id.in_(product_ids)))).scalars().all()
    for slug in slugs:
        await cache_delete(f"product:{slug}")
    await cache_delete_pattern("products:*")


async def _create_razorpay_order(
    order: Order, email: str, full_name: str, phone: str, source: str,
) -> dict:
    amount_paise = int(round(payment_terms_service.online_amount_due(order) * 100))
    is_advance = order.payment_method == "cod"
    description = f"{settings.APP_NAME} order #{order.id}"
    if is_advance:
        description = f"COD advance for {settings.APP_NAME} order #{order.id}"
    notes = {"order_id": str(order.id), "source": source}
    if is_advance:
        notes["kind"] = "cod_advance"
    data = {
        "key_id": settings.RAZORPAY_KEY_ID,
        "order_id": None,
        "amount": amount_paise,
        "currency": "INR",
        "name": settings.APP_NAME,
        "description": description,
        "prefill": {"name": full_name, "email": email, "contact": phone or ""},
        "notes": notes,
    }
    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        logger.warning("Razorpay credentials missing; returning local checkout metadata for order_id={}", order.id)
        return data

    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(
            "https://api.razorpay.com/v1/orders",
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": f"{settings.APP_NAME.lower().replace(' ', '-')}-{order.id}",
                "notes": data["notes"],
            },
        )
        response.raise_for_status()
        razorpay_order = response.json()
    data["order_id"] = razorpay_order.get("id")
    return data


async def _reserve_product_for_order(
    db: AsyncSession,
    product_id: int,
    quantity: int,
    selected_options: dict | list | None,
) -> dict:
    product_result = await db.execute(
        select(Product).where(Product.id == product_id).with_for_update()
    )
    product = product_result.scalar_one_or_none()
    if not product or not product.is_active:
        raise ValueError(f"Product '{product_id}' is unavailable")

    details = resolve_variant_details(
        product, selected_options, quantity, validate_stock=True,
    )
    if float(details.get("unit_price") or 0) <= 0:
        raise ValueError(f"'{product.name}' has no price set and can't be ordered")
    combo_key = details.get("combo_key")
    variant_snapshot = details.get("variant_snapshot", [])

    if combo_key:
        # Old format: Update stock in variants.stock map
        variants = product.variants or {}
        variants["stock"][combo_key] = int(variants["stock"].get(combo_key, 0)) - quantity
        product.variants = variants
        product.stock_qty = sum(int(v or 0) for v in variants.get("stock", {}).values())
        flag_modified(product, "variants")
    elif variant_snapshot and isinstance((product.variants or {}).get("stock_map"), dict):
        if not adjust_combo_stock(product, details.get("selected_options") or [], -quantity):
            raise StockMapMissingError(
                f"Stock map missing for product '{product.name}' (id={product.id})"
            )
    elif variant_snapshot:
        # New format: Decrement stock per selected option
        variants = product.variants or {}
        variant_groups = variants.get("variant_groups", [])
        selected_ids = details.get("selected_options", [])

        for group in variant_groups:
            for option in group.get("options", []):
                if option.get("id") in selected_ids:
                    current_stock = int(option.get("stock", 0))
                    option["stock"] = max(0, current_stock - quantity)

        product.variants = variants
        flag_modified(product, "variants")
        # Recalculate stock_qty as: min over groups of (sum of option stocks in that group).
        #
        # Why this formula — derived directly from the decrement code above:
        # A purchase of (S, Red) decrements ONLY S.stock and ONLY Red.stock.
        # Option stocks are therefore independent shared marginals: Red's 3 units can
        # be consumed by (S,Red) OR (M,Red) — they share the same pool.
        #
        # Consequence: a group's total capacity = sum of its options' stocks, because
        # those options are mutually exclusive choices whose pools don't overlap.
        # The binding group is whichever has the smallest total capacity (min across groups).
        #
        # Counterexample that eliminates "min of per-group max":
        #   Group A (sizes): S:5, M:5  → capacity 10
        #   Group B (colors): Red:3, Blue:3 → capacity 6
        #   Sellable: 3×(S,Red) + 3×(M,Blue) = 6 total. Correct answer: 6.
        #   min(max(5,5), max(3,3)) = 5 — wrong, understates real capacity by 1.
        #   min(10, 6) = 6 — correct.
        #
        # Counterexample that eliminates "sum all options across all groups":
        #   Same setup: sum = 10+6 = 16 — obviously wrong, double-counts.
        group_totals = [
            sum(int(opt.get("stock", 0)) for opt in grp.get("options", []))
            for grp in variant_groups
        ]
        product.stock_qty = min(group_totals) if group_totals else 0
    else:
        # Simple product: Atomic SQL update
        update_stmt = (
            update(Product)
            .where(Product.id == product_id, Product.stock_qty >= quantity)
            .values(stock_qty=Product.stock_qty - quantity)
        )
        res = await db.execute(update_stmt)
        if res.rowcount == 0:
            raise ValueError(
                f"Insufficient stock for '{product.name}': requested {quantity}"
            )
        await db.refresh(product, ["stock_qty"])

    # CRITICAL: Prepare selected_options with denormalized snapshot for order history
    # Format: {"option_ids": [...], "snapshot": [{label, name, price}, ...]}
    # This ensures order history displays correctly even if product is edited later
    order_selected_options = details.get("selected_options")
    if variant_snapshot:
        # New format: Store both IDs and snapshot
        order_selected_options = {
            "option_ids": order_selected_options if isinstance(order_selected_options, list) else [],
            "snapshot": variant_snapshot,
        }

    return {
        "product_id": product.id,
        "product_name": product.name,
        "product_slug": product.slug,
        "category_id": product.category_id,
        "quantity": quantity,
        "unit_price": details["unit_price"],
        "unit_cost": unit_cost_for(product, option_ids_from_selection(order_selected_options)),
        "selected_options": order_selected_options,
        "resolved_image_url": details["resolved_image_url"],
    }


async def checkout(
    db: AsyncSession, user_id: int, address_id: int, cart_id: int,
    email: str, full_name: str, phone: str, payment_method: str = "razorpay",
    coupon_code: str | None = None,
) -> tuple[Order, dict | None]:
    """
    1. Validate cart + stock
    2. Create order & order items (snapshot prices)
    3. Decrement stock with row-level locking
    4. Clear cart (COD only; Razorpay clears it once the payment is captured)
    5. Create Razorpay order
    """
    address = await db.execute(
        select(Address).where(Address.id == address_id, Address.user_id == user_id)
    )
    address = address.scalar_one_or_none()
    if not address:
        raise ValueError("Address not found")

    cart_result = await db.execute(
        select(Cart).where(Cart.id == cart_id, Cart.user_id == user_id)
        .options(selectinload(Cart.items).selectinload(CartItem.product))
    )
    cart = cart_result.scalar_one_or_none()
    if not cart or not cart.items:
        raise ValueError("Cart is empty or not found")

    total_amount = 0.0
    order_items_data: list[dict] = []

    # Sort by product_id to guarantee a consistent lock-acquisition order across
    # concurrent checkouts and prevent deadlocks on the FOR UPDATE rows.
    for ci in sorted(cart.items, key=lambda ci: ci.product_id):
        item_data = await _reserve_product_for_order(
            db, ci.product_id, ci.quantity, ci.selected_options,
        )
        line = round(item_data["unit_price"] * item_data["quantity"], 2)
        total_amount += line
        order_items_data.append(item_data)

    total_amount = round(total_amount, 2)
    subtotal = total_amount

    outcome = await coupon_service.evaluate(
        db,
        await coupon_service.lines_from_order_items(db, order_items_data),
        coupon_code=coupon_code,
        user_id=user_id,
    )
    discount_amount = outcome.discount_total
    discounted = round(max(subtotal - discount_amount, 0.0), 2)
    shipping_amount, _ = await shipping_service.shipping_for(db, discounted, outcome.free_shipping)
    terms = await payment_terms_service.payment_terms(db, payment_method, discounted, shipping_amount)
    total_amount = terms.total

    order = Order(
        user_id=user_id,
        status=OrderStatus.PENDING,
        total_amount=total_amount,
        subtotal=subtotal,
        discount_amount=discount_amount,
        coupon_code=outcome.label,
        discount_lines=coupon_service.outcome_lines(outcome) or None,
        shipping_amount=shipping_amount,
        payment_discount_amount=terms.payment_discount,
        advance_amount=terms.advance,
        payment_method=payment_method,
        payment_status=PaymentStatus.PENDING,
        address_id=address_id,
    )
    db.add(order)
    await db.flush()

    for oi_data in order_items_data:
        db.add(OrderItem(order_id=order.id, **oi_data))
    await db.flush()
    await coupon_service.redeem(db, outcome, user_id, order.id)

    needs_online_payment = payment_method == "razorpay" or terms.advance > 0
    if not needs_online_payment:
        for ci in list(cart.items):
            await db.delete(ci)
        await db.flush()

    razorpay_data = None
    if needs_online_payment:
        try:
            razorpay_data = await _create_razorpay_order(order, email, full_name, phone, "cart")
        except Exception as e:
            logger.error("Razorpay order creation failed during checkout for order {}: {}", order.id, e)
            await db.rollback()
            raise ValueError(f"Failed to initialize payment gateway: {str(e)}")

    order.razorpay_order_id = razorpay_data.get("order_id") if razorpay_data else None
    await db.flush()

    await invalidate_product_cache(db, {oi["product_id"] for oi in order_items_data})
    logger.info("Checkout complete: order_id={} amount={} payment_method={}", order.id, total_amount, payment_method)
    return order, razorpay_data


async def direct_checkout(
    db: AsyncSession, user_id: int, address_id: int, items: list[DirectCheckoutItem],
    email: str, full_name: str, phone: str, payment_method: str = "razorpay",
    coupon_code: str | None = None,
) -> tuple[Order, dict | None]:
    address = await db.execute(
        select(Address).where(Address.id == address_id, Address.user_id == user_id)
    )
    address = address.scalar_one_or_none()
    if not address:
        raise ValueError("Address not found")
    if not items:
        raise ValueError("Checkout session is empty")

    total_amount = 0.0
    order_items_data: list[dict] = []

    # Sort by product_id to guarantee a consistent lock-acquisition order across
    # concurrent checkouts and prevent deadlocks on the FOR UPDATE rows.
    for item in sorted(items, key=lambda i: i.product_id):
        item_data = await _reserve_product_for_order(
            db, item.product_id, item.quantity, item.selected_options,
        )
        total_amount += round(item_data["unit_price"] * item_data["quantity"], 2)
        order_items_data.append(item_data)

    subtotal = round(total_amount, 2)
    total_amount = subtotal

    outcome = await coupon_service.evaluate(
        db,
        await coupon_service.lines_from_order_items(db, order_items_data),
        coupon_code=coupon_code,
        user_id=user_id,
    )
    discount_amount = outcome.discount_total
    discounted = round(max(subtotal - discount_amount, 0.0), 2)
    shipping_amount, _ = await shipping_service.shipping_for(db, discounted, outcome.free_shipping)
    terms = await payment_terms_service.payment_terms(db, payment_method, discounted, shipping_amount)
    total_amount = terms.total

    order = Order(
        user_id=user_id,
        status=OrderStatus.PENDING,
        total_amount=total_amount,
        subtotal=subtotal,
        discount_amount=discount_amount,
        coupon_code=outcome.label,
        discount_lines=coupon_service.outcome_lines(outcome) or None,
        shipping_amount=shipping_amount,
        payment_discount_amount=terms.payment_discount,
        advance_amount=terms.advance,
        payment_method=payment_method,
        payment_status=PaymentStatus.PENDING,
        address_id=address_id,
    )
    db.add(order)
    await db.flush()

    for oi_data in order_items_data:
        db.add(OrderItem(order_id=order.id, **oi_data))
    await db.flush()
    await coupon_service.redeem(db, outcome, user_id, order.id)

    razorpay_data = None
    if payment_method == "razorpay" or terms.advance > 0:
        try:
            razorpay_data = await _create_razorpay_order(order, email, full_name, phone, "direct_checkout")
        except Exception as e:
            logger.error("Razorpay order creation failed during direct checkout for order {}: {}", order.id, e)
            await db.rollback()
            raise ValueError(f"Failed to initialize payment gateway: {str(e)}")

    order.razorpay_order_id = razorpay_data.get("order_id") if razorpay_data else None
    await db.flush()

    await invalidate_product_cache(db, {oi["product_id"] for oi in order_items_data})
    logger.info("Direct checkout complete: order_id={} amount={} payment_method={}", order.id, order.total_amount, payment_method)
    return order, razorpay_data


async def list_orders(
    db: AsyncSession, user_id: int, page: int = 1, limit: int = 20, min_order_id: int | None = None,
) -> tuple[list[Order], int]:
    filters = [Order.user_id == user_id]
    if min_order_id is not None:
        filters.append(Order.id > min_order_id)
    count_q = select(func.count()).select_from(Order).where(*filters)
    total = (await db.execute(count_q)).scalar() or 0
    offset = (page - 1) * limit
    result = await db.execute(
        select(Order).where(*filters)
        .options(
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.user),
            selectinload(Order.address),
        )
        .order_by(Order.created_at.desc())
        .offset(offset).limit(limit)
    )
    return list(result.scalars().all()), total


async def get_order(db: AsyncSession, order_id: int, user_id: int) -> Order | None:
    result = await db.execute(
        select(Order).where(Order.id == order_id, Order.user_id == user_id)
        .options(
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.user),
            selectinload(Order.address),
        )
    )
    return result.scalar_one_or_none()


def _order_item_options_key(selected_options: dict | list | None) -> str:
    if isinstance(selected_options, dict) and "option_ids" in selected_options:
        selected_options = selected_options.get("option_ids") or []
    return options_key(selected_options)


async def _remove_ordered_items_from_cart(db: AsyncSession, order: Order) -> None:
    if not order.user_id:
        return
    cart_result = await db.execute(
        select(Cart).where(Cart.user_id == order.user_id).options(selectinload(Cart.items))
    )
    cart = cart_result.scalar_one_or_none()
    if not cart:
        return
    items_result = await db.execute(select(OrderItem).where(OrderItem.order_id == order.id))
    ordered = {
        (oi.product_id, _order_item_options_key(oi.selected_options))
        for oi in items_result.scalars().all()
    }
    for ci in list(cart.items):
        if (ci.product_id, options_key(ci.selected_options)) in ordered:
            await db.delete(ci)
    await db.flush()


async def mark_paid(
    db: AsyncSession, order_id: int, payment_id: str, amount_paid_paise: int, clear_cart: bool = False,
) -> Order | None:
    """Mark order as paid from Razorpay webhook, with amount verification and idempotency."""
    result = await db.execute(select(Order).where(Order.id == order_id))
    order = result.scalar_one_or_none()
    if not order:
        return None

    if order.payment_status == PaymentStatus.PAID:
        logger.info("Idempotency guard: Order {} is already PAID. Ignoring.", order_id)
        return order

    if order.payment_method == "cod":
        return await _mark_advance_paid(db, order, payment_id, amount_paid_paise, clear_cart)

    expected_paise = int(round(order.total_amount * 100))
    if amount_paid_paise != expected_paise:
        logger.critical(
            "Amount mismatch for order_id={}. Expected: {} paise, Received: {} paise. Flagging for manual review.",
            order_id, expected_paise, amount_paid_paise
        )
        return order

    order.payment_status = PaymentStatus.PAID
    order.status = OrderStatus.CONFIRMED
    order.payment_id = payment_id
    await db.flush()
    if clear_cart:
        await _remove_ordered_items_from_cart(db, order)
    logger.info("Order {} marked PAID, payment_id={}", order_id, payment_id)
    return order


async def _mark_advance_paid(
    db: AsyncSession, order: Order, payment_id: str, amount_paid_paise: int, clear_cart: bool,
) -> Order:
    if order.advance_paid_amount > 0:
        logger.info("Idempotency guard: advance for order {} already recorded. Ignoring.", order.id)
        return order
    expected_paise = int(round(order.advance_amount * 100))
    if expected_paise <= 0 or amount_paid_paise != expected_paise:
        logger.critical(
            "COD advance mismatch for order_id={}. Expected: {} paise, Received: {} paise. Flagging for manual review.",
            order.id, expected_paise, amount_paid_paise,
        )
        return order

    order.advance_paid_amount = order.advance_amount
    order.status = OrderStatus.CONFIRMED
    order.payment_id = payment_id
    balance = round(order.total_amount - order.advance_paid_amount, 2)
    if balance <= 0:
        order.payment_status = PaymentStatus.PAID
        message = f"Rs. {order.advance_paid_amount:.2f} paid online via Razorpay ({payment_id}). Nothing to collect on delivery"
    else:
        message = (
            f"COD advance of Rs. {order.advance_paid_amount:.2f} paid online via Razorpay ({payment_id}). "
            f"Collect Rs. {balance:.2f} on delivery"
        )
    db.add(OrderEvent(order_id=order.id, kind="payment", message=message))
    await db.flush()
    if clear_cart:
        await _remove_ordered_items_from_cart(db, order)
    logger.info("COD advance received for order {}, payment_id={}", order.id, payment_id)
    return order


async def mark_failed(db: AsyncSession, order_id: int) -> Order | None:
    result = await db.execute(select(Order).where(Order.id == order_id))
    order = result.scalar_one_or_none()
    if not order:
        return None

    if order.status != OrderStatus.PENDING or order.payment_status == PaymentStatus.PAID:
        return order

    order.payment_status = PaymentStatus.FAILED
    await db.flush()
    logger.info("Order {} marked FAILED", order_id)
    return order


async def record_refund(
    db: AsyncSession,
    order_id: int,
    refund_id: str,
    refund_amount_paise: int,
    log_event: bool = True,
) -> Order | None:
    """
    Record a (potentially partial) refund for an order.
    - Creates a Refund row for every individual refund event.
    - Accumulates partial_refund_amount on the Order.
    - Sets payment_status to PARTIALLY_REFUNDED or REFUNDED based on total.
    """
    result = await db.execute(select(Order).where(Order.id == order_id))
    order = result.scalar_one_or_none()
    if not order:
        return None

    # Idempotency: skip if this exact Razorpay refund_id was already recorded
    existing = await db.execute(select(Refund).where(Refund.razorpay_refund_id == refund_id))
    if existing.scalar_one_or_none():
        logger.info("Refund {} already recorded for order {}. Ignoring.", refund_id, order_id)
        return order

    refund_amount_rupees = refund_amount_paise / 100.0

    refundable = payment_terms_service.refundable_online(order)
    remaining_refundable = round(refundable - (order.partial_refund_amount or 0.0), 2)
    if remaining_refundable <= 0:
        logger.warning(
            "Order {} is already fully refunded. Ignoring new refund {} of ₹{}.",
            order_id, refund_id, refund_amount_rupees
        )
        return order

    actual_refund_amount = min(refund_amount_rupees, remaining_refundable)

    # Insert the individual refund record
    db.add(Refund(
        order_id=order_id,
        razorpay_refund_id=refund_id,
        amount=actual_refund_amount,
    ))

    # Accumulate the running total on the order
    order.partial_refund_amount = round(
        (order.partial_refund_amount or 0.0) + actual_refund_amount, 2
    )

    # Determine the correct status
    if order.partial_refund_amount >= refundable:
        order.payment_status = PaymentStatus.REFUNDED
        logger.info(
            "Order {} fully refunded. Total refunded: {}",
            order_id, order.partial_refund_amount
        )
    else:
        order.payment_status = PaymentStatus.PARTIALLY_REFUNDED
        logger.info(
            "Order {} partially refunded. Refunded so far: {} / {}",
            order_id, order.partial_refund_amount, order.total_amount
        )

    if log_event:
        db.add(OrderEvent(
            order_id=order_id,
            kind="refund",
            message=f"Refund of Rs. {actual_refund_amount:.2f} recorded from Razorpay ({refund_id})",
        ))
    await db.flush()
    return order


def restore_item_stock(product: Product, item: OrderItem) -> None:
    """Restore stock for a single order item based on how it was stored at checkout.

    Three formats are handled:
      1. None / empty  — simple product, increment stock_qty directly.
      2. {"option_ids": [...], "snapshot": [...]}  — new variant_groups format.
      3. {"size": ..., "color": ..., "pot": ...}   — legacy old format.
    """
    opts = item.selected_options

    if not opts:
        # ── Simple product ─────────────────────────────────────────────────
        product.stock_qty += item.quantity

    elif isinstance(opts, dict) and "option_ids" in opts:
        # ── New variant_groups format ──────────────────────────────────────
        # selected_options = {"option_ids": ["opt_1", "opt_3"], "snapshot": [...]}
        option_ids: list = opts.get("option_ids") or []
        variants = product.variants or {}
        variant_groups = variants.get("variant_groups", [])

        if not adjust_combo_stock(product, option_ids, item.quantity) and variant_groups:
            # Restore per-option stock for each selected option ID
            for group in variant_groups:
                for option in group.get("options", []):
                    if option.get("id") in option_ids:
                        option["stock"] = int(option.get("stock", 0)) + item.quantity

            product.variants = variants
            flag_modified(product, "variants")

            # Recalculate stock_qty as min of per-group totals (mirrors checkout logic)
            group_totals = [
                sum(int(opt.get("stock", 0)) for opt in grp.get("options", []))
                for grp in variant_groups
            ]
            product.stock_qty = min(group_totals) if group_totals else 0

    elif isinstance(opts, dict):
        # ── Legacy old format (size | color | pot keys) ────────────────────
        combo_key = None
        if "size" in opts and "color" in opts and "pot" in opts:
            combo_key = f"{opts['size']}|{opts['color']}|{opts['pot']}"

        variants = product.variants or {}
        if combo_key and isinstance(variants.get("stock"), dict):
            variants["stock"][combo_key] = int(variants["stock"].get(combo_key, 0)) + item.quantity
            product.variants = variants
            product.stock_qty = sum(int(v or 0) for v in variants["stock"].values())
            flag_modified(product, "variants")


def apply_checkout_details(order: Order, details: CheckoutDetails | None) -> None:
    if details is None:
        return

    def clean(value: str | None) -> str | None:
        value = (value or "").strip()
        return value or None

    data: dict = {"whatsapp_updates": details.whatsapp_updates}
    if details.is_gift:
        data["is_gift"] = True
        data["hide_prices"] = details.hide_prices
        if clean(details.gift_message):
            data["gift_message"] = clean(details.gift_message)
    if clean(details.delivery_instructions):
        data["delivery_instructions"] = clean(details.delivery_instructions)
    if details.gstin:
        data["gstin"] = details.gstin
        if clean(details.business_name):
            data["business_name"] = clean(details.business_name)
    order.checkout_details = data
