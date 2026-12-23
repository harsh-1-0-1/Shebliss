from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.core.config import settings
from app.db.models import Cart, CartItem, Order, OrderItem, PaymentStatus, User
from app.services import email_service, settings_service

MAX_AGE = timedelta(days=7)


def cart_link() -> str:
    base = settings.SITE_URL.rstrip("/")
    return f"{base}/cart" if base else ""


def _unpaid_order_filter():
    later = aliased(Order)
    return (
        (Order.payment_method == "razorpay")
        & Order.payment_status.in_([PaymentStatus.PENDING, PaymentStatus.FAILED])
        & ~exists().where(
            later.user_id == Order.user_id,
            later.payment_status == PaymentStatus.PAID,
            later.created_at > Order.created_at,
        )
    )


async def due_carts(db: AsyncSession, delay_hours: int, now: datetime | None = None) -> list[Cart]:
    now = now or datetime.now(timezone.utc)
    result = await db.execute(
        select(Cart)
        .join(User, Cart.user_id == User.id)
        .where(
            Cart.user_id.is_not(None),
            User.is_active.is_(True),
            Cart.reminder_sent_at.is_(None),
            Cart.updated_at <= now - timedelta(hours=delay_hours),
            Cart.updated_at >= now - MAX_AGE,
            exists().where(CartItem.cart_id == Cart.id),
        )
        .options(selectinload(Cart.user), selectinload(Cart.items).selectinload(CartItem.product))
    )
    return list(result.scalars().all())


async def due_orders(db: AsyncSession, delay_hours: int, now: datetime | None = None) -> list[Order]:
    now = now or datetime.now(timezone.utc)
    result = await db.execute(
        select(Order)
        .where(
            _unpaid_order_filter(),
            Order.reminder_sent_at.is_(None),
            Order.created_at <= now - timedelta(hours=delay_hours),
            Order.created_at >= now - MAX_AGE,
        )
        .options(selectinload(Order.user), selectinload(Order.items).selectinload(OrderItem.product))
    )
    return list(result.scalars().all())


def _items(rows) -> list[tuple[str, int]]:
    return [
        (getattr(row, "display_name", None) or (row.product.name if row.product else "Item"), row.quantity)
        for row in rows
    ]


async def _send(user: User, items: list[tuple[str, int]]) -> bool:
    if not items or not user or not user.is_active:
        return False
    return await email_service.send_abandoned_cart_email(user.email, user.full_name, items, cart_link())


async def run_reminders(db: AsyncSession, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    store = await settings_service.get_or_create_settings(db)
    if not store.abandoned_cart_reminders_enabled or not email_service._smtp_configured():
        return {"carts": 0, "orders": 0}
    delay = store.abandoned_cart_delay_hours

    reminded_users: set[int] = set()
    carts_sent = 0
    for cart in await due_carts(db, delay, now):
        if await _send(cart.user, _items(cart.items)):
            cart.reminder_sent_at = now
            reminded_users.add(cart.user_id)
            carts_sent += 1

    orders_sent = 0
    for order in await due_orders(db, delay, now):
        if order.user_id in reminded_users:
            order.reminder_sent_at = now
            continue
        if await _send(order.user, _items(order.items)):
            order.reminder_sent_at = now
            reminded_users.add(order.user_id)
            orders_sent += 1

    await db.flush()
    return {"carts": carts_sent, "orders": orders_sent}


async def send_order_reminder(db: AsyncSession, order_id: int) -> Order | None:
    order = (
        await db.execute(
            select(Order)
            .where(Order.id == order_id)
            .options(selectinload(Order.user), selectinload(Order.items).selectinload(OrderItem.product))
        )
    ).scalar_one_or_none()
    if not order:
        return None
    if order.payment_status == PaymentStatus.PAID:
        raise ValueError("This order is already paid")
    if not email_service._smtp_configured():
        raise ValueError("Email is not configured on the server (SMTP settings)")
    if not await _send(order.user, _items(order.items)):
        raise ValueError("The reminder email could not be sent")
    order.reminder_sent_at = datetime.now(timezone.utc)
    await db.flush()
    return order
