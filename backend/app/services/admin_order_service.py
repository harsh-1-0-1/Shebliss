import csv
import io
from datetime import date, datetime, time, timedelta, timezone

import httpx
from loguru import logger
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.db.models import Address, Order, OrderEvent, OrderItem, OrderStatus, PaymentStatus, User
from app.services import payment_terms_service
from app.services.order_service import invalidate_product_cache, record_refund, restore_item_stock

IST = timezone(timedelta(hours=5, minutes=30))


class OrderActionError(ValueError):
    pass


def _order_options():
    return (
        selectinload(Order.items).selectinload(OrderItem.product),
        selectinload(Order.user),
        selectinload(Order.address),
    )


def _apply_filters(
    q,
    *,
    status: str | None = None,
    search: str | None = None,
    payment_status: str | None = None,
    payment_method: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    archived: bool = False,
):
    q = q.where(Order.archived_at.is_not(None) if archived else Order.archived_at.is_(None))
    if status == "to_fulfil":
        q = q.where(
            or_(
                Order.status == OrderStatus.CONFIRMED,
                (Order.status == OrderStatus.PENDING)
                & (Order.payment_method == "cod")
                & (Order.advance_amount <= Order.advance_paid_amount),
            )
        )
    elif status:
        try:
            q = q.where(Order.status == OrderStatus(status))
        except ValueError:
            pass
    if payment_status:
        try:
            q = q.where(Order.payment_status == PaymentStatus(payment_status))
        except ValueError:
            pass
    if payment_method in ("cod", "razorpay"):
        q = q.where(Order.payment_method == payment_method)
    if date_from:
        q = q.where(Order.created_at >= datetime.combine(date_from, time.min, tzinfo=IST))
    if date_to:
        q = q.where(Order.created_at < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=IST))
    if search and search.strip():
        term = search.strip().lstrip("#")
        pattern = f"%{term}%"
        conditions = [
            Order.user_id.in_(
                select(User.id).where(
                    or_(User.email.ilike(pattern), User.full_name.ilike(pattern), User.phone.ilike(pattern))
                )
            ),
            Order.address_id.in_(
                select(Address.id).where(or_(Address.full_name.ilike(pattern), Address.phone.ilike(pattern)))
            ),
            Order.tracking_number.ilike(pattern),
        ]
        if term.isdigit():
            conditions.append(Order.id == int(term))
        q = q.where(or_(*conditions))
    return q


async def list_orders(
    db: AsyncSession,
    *,
    page: int = 1,
    limit: int = 20,
    **filters,
) -> tuple[list[Order], int]:
    q = _apply_filters(select(Order), **filters)
    count_q = _apply_filters(select(func.count()).select_from(Order), **filters)
    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.options(*_order_options()).order_by(Order.created_at.desc()).offset((page - 1) * limit).limit(limit)
    )
    return list(result.scalars().all()), total


async def export_orders_csv(db: AsyncSession, max_rows: int = 5000, **filters) -> str:
    q = _apply_filters(select(Order), **filters)
    result = await db.execute(q.options(*_order_options()).order_by(Order.created_at.desc()).limit(max_rows))
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Order", "Date (IST)", "Customer", "Email", "Phone", "City", "State", "Pincode",
        "Items", "Subtotal", "Discount", "Coupon", "Total", "Refunded",
        "Payment method", "Payment status", "Status", "Courier", "Tracking number",
    ])
    for o in result.scalars().all():
        addr = o.address
        items = "; ".join(f"{i.display_name} x{i.quantity}" for i in o.items)
        writer.writerow([
            o.id,
            o.created_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") if o.created_at else "",
            addr.full_name if addr else (o.user.full_name if o.user else ""),
            o.user.email if o.user else "",
            addr.phone if addr else (o.user.phone if o.user else ""),
            addr.city if addr else "",
            addr.state if addr else "",
            addr.pincode if addr else "",
            items,
            f"{o.subtotal:.2f}",
            f"{o.discount_amount:.2f}",
            o.coupon_code or "",
            f"{o.total_amount:.2f}",
            f"{o.partial_refund_amount or 0:.2f}",
            o.payment_method,
            o.payment_status.value,
            o.status.value,
            o.courier or "",
            o.tracking_number or "",
        ])
    return buf.getvalue()


async def get_order(db: AsyncSession, order_id: int, *, for_update: bool = False) -> Order | None:
    q = select(Order).where(Order.id == order_id).options(
        *_order_options(), selectinload(Order.events), selectinload(Order.refunds)
    )
    if for_update:
        q = q.with_for_update()
    return (await db.execute(q)).scalar_one_or_none()


def add_event(db: AsyncSession, order: Order, kind: str, message: str, actor: str | None = None) -> OrderEvent:
    event = OrderEvent(order_id=order.id, kind=kind, message=message, actor=actor)
    db.add(event)
    return event


async def _reload(db: AsyncSession, order: Order) -> Order:
    await db.refresh(order, ["events", "refunds"])
    return order


async def set_archived(db: AsyncSession, order_id: int, archived: bool, actor: str | None = None) -> Order | None:
    order = await get_order(db, order_id)
    if not order:
        return None
    if archived == (order.archived_at is not None):
        return order
    order.archived_at = datetime.now(timezone.utc) if archived else None
    add_event(db, order, "archive", "Order archived" if archived else "Order restored from archive", actor)
    await db.flush()
    return await _reload(db, order)


async def update_status(db: AsyncSession, order_id: int, status: str, actor: str | None = None) -> Order | None:
    order = await get_order(db, order_id)
    if not order:
        return None
    try:
        new_status = OrderStatus(status.lower())
    except ValueError:
        raise OrderActionError("Invalid status")
    if order.status == new_status:
        return order
    if order.status == OrderStatus.CANCELLED:
        raise OrderActionError("A cancelled order cannot be reopened")
    if new_status == OrderStatus.CANCELLED:
        for item in order.items:
            if item.product:
                restore_item_stock(item.product, item)
    now = datetime.now(timezone.utc)
    if new_status == OrderStatus.SHIPPED and not order.shipped_at:
        order.shipped_at = now
    if new_status == OrderStatus.DELIVERED:
        order.delivered_at = now
        order.shipped_at = order.shipped_at or now
    previous = order.status
    order.status = new_status
    message = f"Status changed from {previous.value} to {new_status.value}"
    if new_status == OrderStatus.CANCELLED:
        message += "; stock returned to inventory"
    add_event(db, order, "status", message, actor)
    await db.flush()
    if new_status == OrderStatus.CANCELLED:
        await invalidate_product_cache(db, {item.product_id for item in order.items})
    return await _reload(db, order)


async def fulfil(
    db: AsyncSession,
    order_id: int,
    *,
    courier: str,
    tracking_number: str,
    tracking_url: str | None,
    actor: str | None = None,
) -> Order | None:
    order = await get_order(db, order_id)
    if not order:
        return None
    if order.status == OrderStatus.CANCELLED:
        raise OrderActionError("A cancelled order cannot be fulfilled")
    if order.status == OrderStatus.DELIVERED:
        raise OrderActionError("This order is already delivered")
    if order.payment_method != "cod" and order.payment_status != PaymentStatus.PAID:
        raise OrderActionError("Online payment for this order has not been received")
    if order.payment_method == "cod" and order.advance_paid_amount < order.advance_amount:
        raise OrderActionError("The COD advance for this order has not been paid yet")
    was_shipped = order.status == OrderStatus.SHIPPED
    order.courier = courier.strip()
    order.tracking_number = tracking_number.strip()
    order.tracking_url = (tracking_url or "").strip() or None
    order.status = OrderStatus.SHIPPED
    order.shipped_at = order.shipped_at or datetime.now(timezone.utc)
    verb = "Tracking updated" if was_shipped else "Shipped"
    add_event(db, order, "fulfilment", f"{verb} via {order.courier}, tracking {order.tracking_number}", actor)
    await db.flush()
    return await _reload(db, order)


async def mark_cod_paid(db: AsyncSession, order_id: int, actor: str | None = None) -> Order | None:
    order = await get_order(db, order_id)
    if not order:
        return None
    if order.payment_method != "cod":
        raise OrderActionError("Only cash on delivery orders can be marked as paid")
    if order.payment_status == PaymentStatus.PAID:
        return order
    if order.status == OrderStatus.CANCELLED:
        raise OrderActionError("A cancelled order cannot be marked as paid")
    order.payment_status = PaymentStatus.PAID
    cash = round(order.total_amount - (order.advance_paid_amount or 0.0), 2)
    add_event(db, order, "payment", f"Cash of Rs. {cash:.2f} collected", actor)
    await db.flush()
    return await _reload(db, order)


async def add_note(db: AsyncSession, order_id: int, note: str, actor: str | None = None) -> Order | None:
    order = await get_order(db, order_id)
    if not order:
        return None
    add_event(db, order, "note", note.strip(), actor)
    await db.flush()
    return await _reload(db, order)


async def _create_razorpay_refund(payment_id: str, amount_paise: int, order_id: int) -> dict:
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(
            f"https://api.razorpay.com/v1/payments/{payment_id}/refund",
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
            json={"amount": amount_paise, "notes": {"order_id": str(order_id)}},
        )
    if response.status_code >= 400:
        try:
            detail = response.json().get("error", {}).get("description")
        except ValueError:
            detail = None
        logger.error("Razorpay refund failed for order {}: {} {}", order_id, response.status_code, response.text[:500])
        raise OrderActionError(detail or "Razorpay refused the refund")
    return response.json()


async def refund(
    db: AsyncSession, order_id: int, amount: float, reason: str | None = None, actor: str | None = None
) -> Order | None:
    order = await get_order(db, order_id, for_update=True)
    if not order:
        return None
    is_cod_advance = order.payment_method == "cod" and (order.advance_paid_amount or 0) > 0
    if not order.payment_id or (order.payment_method != "razorpay" and not is_cod_advance):
        raise OrderActionError("Only orders paid online through Razorpay can be refunded here")
    if is_cod_advance:
        if order.payment_status == PaymentStatus.REFUNDED:
            raise OrderActionError("The COD advance has already been refunded")
    elif order.payment_status not in (PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED):
        raise OrderActionError("This order has no captured payment to refund")
    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        raise OrderActionError("Razorpay keys are not configured")
    refundable = payment_terms_service.refundable_online(order)
    remaining = round(refundable - (order.partial_refund_amount or 0.0), 2)
    amount = round(amount, 2)
    if amount <= 0 or amount > remaining:
        raise OrderActionError(f"Refund amount must be between Rs. 0.01 and Rs. {remaining:.2f}")

    rp_refund = await _create_razorpay_refund(order.payment_id, int(round(amount * 100)), order.id)
    await record_refund(
        db, order.id, rp_refund["id"], int(rp_refund.get("amount", round(amount * 100))), log_event=False
    )
    message = f"Refunded Rs. {amount:.2f} through Razorpay ({rp_refund['id']})"
    if reason and reason.strip():
        message += f". Reason: {reason.strip()}"
    add_event(db, order, "refund", message, actor)
    await db.flush()
    return await _reload(db, order)


async def list_abandoned_checkouts(
    db: AsyncSession, page: int = 1, limit: int = 20
) -> tuple[list[Order], int]:
    filt = (
        (Order.payment_method == "razorpay")
        & Order.payment_status.in_([PaymentStatus.PENDING, PaymentStatus.FAILED])
        & (Order.created_at < datetime.now(timezone.utc) - timedelta(minutes=15))
    )
    total = (await db.execute(select(func.count()).select_from(Order).where(filt))).scalar() or 0
    result = await db.execute(
        select(Order).where(filt).options(*_order_options())
        .order_by(Order.created_at.desc()).offset((page - 1) * limit).limit(limit)
    )
    return list(result.scalars().all()), total
