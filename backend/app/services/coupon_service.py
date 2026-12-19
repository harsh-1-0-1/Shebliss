from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Category, Coupon, CouponRedemption, Order, OrderStatus, Product
from app.services.cart_service import resolve_variant_details
from app.utils.discount_pricing import (
    AppliedDiscount,
    DiscountOutcome,
    PriceLine,
    choose_discounts,
    compute_discount,
    subtotal_of,
)


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def coupon_status(coupon: Coupon, now: datetime | None = None) -> str:
    now = now or datetime.now(timezone.utc)
    if not coupon.is_active:
        return "disabled"
    if coupon.valid_from and _aware(coupon.valid_from) > now:
        return "scheduled"
    if coupon.valid_until and _aware(coupon.valid_until) < now:
        return "expired"
    if coupon.usage_limit is not None and coupon.times_used >= coupon.usage_limit:
        return "used_up"
    return "active"


def coupon_label(coupon: Coupon) -> str:
    return coupon.title or coupon.code or f"Discount #{coupon.id}"


async def _category_ids(db: AsyncSession, coupon: Coupon, cache: dict) -> set[int]:
    if coupon.scope != "categories":
        return set()
    if "tree" not in cache:
        cache["tree"] = dict((await db.execute(select(Category.id, Category.parent_id))).all())
    tree: dict[int, int | None] = cache["tree"]
    wanted = set(coupon.scope_ids or [])
    result = set(wanted)
    for cat_id in tree:
        parent = tree.get(cat_id)
        seen = set()
        while parent is not None and parent not in seen:
            if parent in wanted:
                result.add(cat_id)
                break
            seen.add(parent)
            parent = tree.get(parent)
    return result


async def _used_by_customer(db: AsyncSession, coupon_id: int, user_id: int) -> bool:
    count = (
        await db.execute(
            select(func.count())
            .select_from(CouponRedemption)
            .outerjoin(Order, CouponRedemption.order_id == Order.id)
            .where(
                CouponRedemption.coupon_id == coupon_id,
                CouponRedemption.user_id == user_id,
                or_(Order.id.is_(None), Order.status != OrderStatus.CANCELLED),
            )
        )
    ).scalar() or 0
    return count > 0


async def _rule_error(db: AsyncSession, coupon: Coupon, subtotal: float, user_id: int | None) -> str | None:
    status = coupon_status(coupon)
    if status == "disabled":
        return "This coupon is no longer active"
    if status == "scheduled":
        return "This coupon is not active yet"
    if status == "expired":
        return "This coupon has expired"
    if status == "used_up":
        return "This coupon has reached its usage limit"
    if subtotal < (coupon.min_order_amount or 0):
        return f"Order subtotal must be at least ₹{coupon.min_order_amount:,.0f} to use this coupon"
    if coupon.once_per_customer and user_id and await _used_by_customer(db, coupon.id, user_id):
        return "You have already used this coupon"
    return None


async def _apply(
    db: AsyncSession, coupon: Coupon, lines: list[PriceLine], user_id: int | None, cache: dict,
) -> tuple[AppliedDiscount | None, str | None]:
    error = await _rule_error(db, coupon, subtotal_of(lines), user_id)
    if error:
        return None, error
    result = compute_discount(coupon, lines, await _category_ids(db, coupon, cache))
    if result is None:
        if coupon.kind == "bxgy":
            return None, f"Add {coupon.buy_quantity} + {coupon.get_quantity} qualifying items to use this offer"
        return None, "This coupon doesn't apply to the items in your cart"
    amount, free_shipping = result
    return AppliedDiscount(
        coupon_id=coupon.id,
        label=coupon_label(coupon),
        code=coupon.code if coupon.method == "code" else None,
        amount=amount,
        free_shipping=free_shipping,
        combinable=coupon.combinable,
        automatic=coupon.method == "automatic",
    ), None


async def _find_code(db: AsyncSession, code: str) -> Coupon | None:
    return (
        await db.execute(
            select(Coupon).where(func.upper(Coupon.code) == code.strip().upper(), Coupon.method == "code")
        )
    ).scalar_one_or_none()


async def evaluate(
    db: AsyncSession,
    lines: list[PriceLine],
    *,
    coupon_code: str | None = None,
    user_id: int | None = None,
) -> DiscountOutcome:
    cache: dict = {}
    code_discount = None
    if coupon_code and coupon_code.strip():
        coupon = await _find_code(db, coupon_code)
        if not coupon:
            raise ValueError("Invalid coupon code")
        code_discount, error = await _apply(db, coupon, lines, user_id, cache)
        if error:
            raise ValueError(error)

    automatic: list[AppliedDiscount] = []
    for coupon in (await db.execute(select(Coupon).where(Coupon.method == "automatic"))).scalars().all():
        applied, _ = await _apply(db, coupon, lines, user_id, cache)
        if applied:
            automatic.append(applied)

    chosen = choose_discounts(code_discount, automatic)
    message = None
    if code_discount and code_discount not in chosen:
        message = "A better automatic discount is already applied and can't be combined with this code"
    return DiscountOutcome(subtotal=subtotal_of(lines), applied=chosen, message=message)


async def lines_from_items(db: AsyncSession, items: list) -> list[PriceLine]:
    product_ids = {item.product_id for item in items}
    products = {
        p.id: p
        for p in (await db.execute(select(Product).where(Product.id.in_(product_ids)))).scalars().all()
    }
    lines = []
    for item in items:
        product = products.get(item.product_id)
        if not product or not product.is_active:
            continue
        details = resolve_variant_details(product, item.selected_options, item.quantity)
        lines.append(PriceLine(product.id, product.category_id, float(details["unit_price"]), int(item.quantity)))
    return lines


async def lines_from_order_items(db: AsyncSession, order_items: list[dict]) -> list[PriceLine]:
    ids = {oi["product_id"] for oi in order_items}
    categories = dict((await db.execute(select(Product.id, Product.category_id).where(Product.id.in_(ids)))).all())
    return [
        PriceLine(oi["product_id"], categories.get(oi["product_id"]), float(oi["unit_price"]), int(oi["quantity"]))
        for oi in order_items
    ]


async def redeem(db: AsyncSession, outcome: DiscountOutcome, user_id: int, order_id: int) -> None:
    for applied in outcome.applied:
        coupon = (
            await db.execute(select(Coupon).where(Coupon.id == applied.coupon_id).with_for_update())
        ).scalar_one()
        if coupon.usage_limit is not None and coupon.times_used >= coupon.usage_limit:
            raise ValueError(f"'{coupon_label(coupon)}' has reached its usage limit")
        coupon.times_used += 1
        db.add(CouponRedemption(coupon_id=coupon.id, user_id=user_id, order_id=order_id, amount=applied.amount))
    await db.flush()


def outcome_lines(outcome: DiscountOutcome) -> list[dict]:
    return [
        {
            "coupon_id": d.coupon_id,
            "label": d.label,
            "code": d.code,
            "amount": d.amount,
            "free_shipping": d.free_shipping,
            "automatic": d.automatic,
        }
        for d in outcome.applied
    ]


async def validate_coupon(db: AsyncSession, code: str, subtotal: float) -> tuple[Coupon, float]:
    coupon = await _find_code(db, code)
    if not coupon:
        raise ValueError("Invalid coupon code")
    applied, error = await _apply(db, coupon, [PriceLine(0, None, subtotal, 1)], None, {})
    if error:
        raise ValueError(error)
    return coupon, applied.amount


async def list_coupons(db: AsyncSession) -> list[Coupon]:
    result = await db.execute(select(Coupon).order_by(Coupon.created_at.desc()))
    return list(result.scalars().all())


def _normalize(data: dict) -> dict:
    data = dict(data)
    if data.get("code"):
        data["code"] = data["code"].strip().upper()
    if data.get("method") == "automatic":
        data["code"] = None
    if data.get("scope") == "order":
        data["scope_ids"] = None
    return data


async def create_coupon(db: AsyncSession, data: dict) -> Coupon:
    coupon = Coupon(**_normalize(data))
    db.add(coupon)
    await db.flush()
    return coupon


async def update_coupon(db: AsyncSession, coupon_id: int, data: dict) -> Coupon | None:
    coupon = await db.get(Coupon, coupon_id)
    if not coupon:
        return None
    for field, value in _normalize(data).items():
        setattr(coupon, field, value)
    await db.flush()
    return coupon


async def delete_coupon(db: AsyncSession, coupon_id: int) -> bool:
    coupon = await db.get(Coupon, coupon_id)
    if not coupon:
        return False
    await db.delete(coupon)
    await db.flush()
    return True


async def toggle_coupon(db: AsyncSession, coupon_id: int) -> Coupon | None:
    coupon = await db.get(Coupon, coupon_id)
    if not coupon:
        return None
    coupon.is_active = not coupon.is_active
    await db.flush()
    return coupon
