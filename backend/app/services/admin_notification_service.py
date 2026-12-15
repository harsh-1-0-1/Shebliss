from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import AdminNotification, Order, OrderItem
from app.services.settings_service import LOW_STOCK_THRESHOLD


async def create(
    db: AsyncSession,
    kind: str,
    title: str,
    body: str | None = None,
    link: str | None = None,
) -> AdminNotification:
    notification = AdminNotification(kind=kind, title=title, body=body[:500] if body else None, link=link)
    db.add(notification)
    await db.flush()
    return notification


async def notify_new_order(db: AsyncSession, order_id: int) -> None:
    result = await db.execute(
        select(Order)
        .where(Order.id == order_id)
        .options(
            selectinload(Order.user),
            selectinload(Order.address),
            selectinload(Order.items).selectinload(OrderItem.product),
        )
    )
    order = result.scalar_one_or_none()
    if not order:
        return

    customer = order.address.full_name if order.address else order.user.full_name
    payment = "COD" if order.payment_method == "cod" else "Paid online"
    await create(
        db,
        "order",
        f"New order #{order.id}",
        f"{customer} · Rs. {order.total_amount:.2f} · {payment}",
        f"/admin/orders?order={order.id}",
    )

    seen: set[int] = set()
    for item in order.items:
        product = item.product
        if not product or product.id in seen or not product.is_active:
            continue
        seen.add(product.id)
        if product.stock_qty > LOW_STOCK_THRESHOLD:
            continue
        link = f"/admin/products?low_stock=1&product={product.id}"
        existing = await db.execute(
            select(AdminNotification.id).where(
                AdminNotification.kind == "low_stock",
                AdminNotification.link == link,
                AdminNotification.is_read == False,  # noqa: E712
            )
        )
        if existing.first():
            continue
        label = "Out of stock" if product.stock_qty <= 0 else f"Low stock: {product.stock_qty} left"
        await create(db, "low_stock", f"{label} · {product.name}", None, link)


async def list_notifications(
    db: AsyncSession, limit: int = 20
) -> tuple[list[AdminNotification], int]:
    rows = await db.execute(
        select(AdminNotification).order_by(AdminNotification.created_at.desc(), AdminNotification.id.desc()).limit(limit)
    )
    unread = (
        await db.execute(
            select(func.count()).select_from(AdminNotification).where(AdminNotification.is_read == False)  # noqa: E712
        )
    ).scalar() or 0
    return list(rows.scalars().all()), unread


async def mark_read(db: AsyncSession, ids: list[int] | None = None) -> None:
    stmt = update(AdminNotification).where(AdminNotification.is_read == False)  # noqa: E712
    if ids:
        stmt = stmt.where(AdminNotification.id.in_(ids))
    await db.execute(stmt.values(is_read=True))
    await db.flush()
