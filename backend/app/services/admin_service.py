from datetime import datetime, timezone

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import (
    Address,
    CorporateInquiry,
    DamageClaim,
    DamageClaimStatus,
    InquiryStatus,
    Order,
    OrderItem,
    OrderStatus,
    PaymentStatus,
    Product,
    ProductReview,
    ReviewStatus,
    User,
)
from app.services.order_service import restore_item_stock
from app.services.settings_service import LOW_STOCK_THRESHOLD
from app.utils.image_upload import resolve_image_url


async def get_stats(db: AsyncSession) -> dict:
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    total_products = (await db.execute(
        select(func.count()).select_from(Product).where(Product.is_active == True)  # noqa: E712
    )).scalar() or 0

    total_orders = (await db.execute(
        select(func.count()).select_from(Order)
    )).scalar() or 0

    total_users = (await db.execute(
        select(func.count()).select_from(User)
    )).scalar() or 0

    revenue_today = (await db.execute(
        select(func.coalesce(func.sum(Order.total_amount), 0))
        .where(Order.payment_status == PaymentStatus.PAID)
        .where(Order.created_at >= today_start)
    )).scalar() or 0

    revenue_month = (await db.execute(
        select(func.coalesce(func.sum(Order.total_amount), 0))
        .where(Order.payment_status == PaymentStatus.PAID)
        .where(Order.created_at >= month_start)
    )).scalar() or 0

    status_counts_q = await db.execute(
        select(Order.status, func.count())
        .group_by(Order.status)
    )
    orders_by_status = {s.value: 0 for s in OrderStatus}
    for status, count in status_counts_q.all():
        orders_by_status[status.value if hasattr(status, "value") else status] = count

    open_damage_claims = (await db.execute(
        select(func.count()).select_from(DamageClaim).where(
            DamageClaim.status.notin_([
                DamageClaimStatus.CLOSED,
                DamageClaimStatus.REJECTED,
            ])
        )
    )).scalar() or 0

    return {
        "total_products": total_products,
        "total_orders": total_orders,
        "total_users": total_users,
        "revenue_today": round(float(revenue_today), 2),
        "revenue_month": round(float(revenue_month), 2),
        "orders_by_status": orders_by_status,
        "open_damage_claims": open_damage_claims,
    }


async def list_orders(
    db: AsyncSession,
    status: str | None = None,
    page: int = 1,
    limit: int = 20,
) -> tuple[list[Order], int]:
    q = select(Order)
    count_q = select(func.count()).select_from(Order)

    if status:
        try:
            os = OrderStatus(status)
        except ValueError:
            os = None
        if os:
            q = q.where(Order.status == os)
            count_q = count_q.where(Order.status == os)

    total = (await db.execute(count_q)).scalar() or 0
    offset = (page - 1) * limit
    result = await db.execute(
        q.options(
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.user),
            selectinload(Order.address),
        )
        .order_by(Order.created_at.desc())
        .offset(offset).limit(limit)
    )
    return list(result.scalars().all()), total


async def get_order_status(db: AsyncSession, order_id: int) -> OrderStatus | None:
    return (await db.execute(select(Order.status).where(Order.id == order_id))).scalar_one_or_none()


class OrderStatusChangeError(ValueError):
    pass


async def update_order_status(db: AsyncSession, order_id: int, status: str) -> Order | None:
    result = await db.execute(
        select(Order).where(Order.id == order_id)
        .options(
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.user),
            selectinload(Order.address),
        )
    )
    order = result.scalar_one_or_none()
    if not order:
        return None
    try:
        new_status = OrderStatus(status.lower())
    except ValueError:
        return None
    if order.status == new_status:
        return order
    if order.status == OrderStatus.CANCELLED:
        raise OrderStatusChangeError("A cancelled order cannot be reopened")
    if new_status == OrderStatus.CANCELLED:
        for item in order.items:
            if item.product:
                restore_item_stock(item.product, item)
    order.status = new_status
    await db.flush()
    return order


async def list_users(
    db: AsyncSession, page: int = 1, limit: int = 20, search: str | None = None,
) -> tuple[list[User], int]:
    q = select(User)
    count_q = select(func.count()).select_from(User)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filt = or_(User.email.ilike(pattern), User.full_name.ilike(pattern), User.phone.ilike(pattern))
        q = q.where(filt)
        count_q = count_q.where(filt)
    total = (await db.execute(count_q)).scalar() or 0
    offset = (page - 1) * limit
    result = await db.execute(
        q.order_by(User.created_at.desc())
        .offset(offset).limit(limit)
    )
    return list(result.scalars().all()), total


async def update_user(
    db: AsyncSession,
    user_id: int,
    *,
    is_active: bool | None = None,
    is_admin: bool | None = None,
) -> User | None:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        return None
    if is_active is not None:
        user.is_active = is_active
    if is_admin is not None:
        user.is_admin = is_admin
    await db.flush()
    return user


def _to_fulfil_filter():
    return or_(
        Order.status == OrderStatus.CONFIRMED,
        (Order.status == OrderStatus.PENDING) & (Order.payment_method == "cod"),
    )


async def _count(db: AsyncSession, stmt) -> int:
    return (await db.execute(stmt)).scalar() or 0


async def get_counts(db: AsyncSession) -> dict:
    return {
        "orders_to_fulfil": await _count(db, select(func.count()).select_from(Order).where(_to_fulfil_filter())),
        "cod_to_collect": await _count(
            db,
            select(func.count()).select_from(Order).where(
                Order.payment_method == "cod",
                Order.payment_status != PaymentStatus.PAID,
                Order.status != OrderStatus.CANCELLED,
            ),
        ),
        "open_damage_claims": await _count(
            db,
            select(func.count()).select_from(DamageClaim).where(
                DamageClaim.status.notin_([DamageClaimStatus.CLOSED, DamageClaimStatus.REJECTED])
            ),
        ),
        "new_inquiries": await _count(
            db,
            select(func.count()).select_from(CorporateInquiry).where(CorporateInquiry.status == InquiryStatus.NEW),
        ),
        "pending_reviews": await _count(
            db,
            select(func.count()).select_from(ProductReview).where(ProductReview.status == ReviewStatus.PENDING),
        ),
        "low_stock_products": await _count(
            db,
            select(func.count()).select_from(Product).where(
                Product.is_active == True,  # noqa: E712
                Product.stock_qty <= LOW_STOCK_THRESHOLD,
            ),
        ),
    }


async def get_order(db: AsyncSession, order_id: int) -> Order | None:
    result = await db.execute(
        select(Order).where(Order.id == order_id).options(
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.user),
            selectinload(Order.address),
        )
    )
    return result.scalar_one_or_none()


async def search(db: AsyncSession, q: str, limit: int = 5) -> dict:
    term = q.strip().lstrip("#")
    pattern = f"%{term}%"

    order_filters = [
        Address.full_name.ilike(pattern),
        Address.phone.ilike(pattern),
        User.email.ilike(pattern),
        User.full_name.ilike(pattern),
    ]
    if term.isdigit():
        order_filters.append(Order.id == int(term))
    orders = (
        await db.execute(
            select(Order, Address.full_name, User.full_name)
            .join(User, Order.user_id == User.id)
            .outerjoin(Address, Order.address_id == Address.id)
            .where(or_(*order_filters))
            .order_by(Order.created_at.desc())
            .limit(limit)
        )
    ).all()

    products = (
        await db.execute(
            select(Product)
            .where(or_(Product.name.ilike(pattern), Product.slug.ilike(pattern), cast(Product.tags, String).ilike(pattern)))
            .order_by(Product.is_active.desc(), Product.name)
            .limit(limit)
        )
    ).scalars().all()

    customers = (
        await db.execute(
            select(User)
            .where(or_(User.email.ilike(pattern), User.full_name.ilike(pattern), User.phone.ilike(pattern)))
            .order_by(User.created_at.desc())
            .limit(limit)
        )
    ).scalars().all()

    return {
        "orders": [
            {
                "id": o.id,
                "customer": address_name or user_name,
                "total_amount": o.total_amount,
                "status": o.status.value,
                "payment_status": o.payment_status.value,
                "created_at": o.created_at.isoformat() if o.created_at else None,
            }
            for o, address_name, user_name in orders
        ],
        "products": [
            {
                "id": p.id,
                "name": p.name,
                "slug": p.slug,
                "price": p.price,
                "stock_qty": p.stock_qty,
                "is_active": p.is_active,
                "image": resolve_image_url(p.images[0]) if p.images else None,
            }
            for p in products
        ],
        "customers": [
            {"id": u.id, "full_name": u.full_name, "email": u.email, "phone": u.phone}
            for u in customers
        ],
    }

