from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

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
from app.services import settings_service
from app.services.admin_order_service import IST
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
    is_staff: bool | None = None,
) -> User | None:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        return None
    if is_active is not None:
        user.is_active = is_active
    if is_admin is not None:
        user.is_admin = is_admin
    if is_staff is not None:
        user.is_staff = is_staff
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
    low_stock_threshold = await settings_service.low_stock_threshold(db)
    return {
        "orders_to_fulfil": await _count(
            db, select(func.count()).select_from(Order).where(_to_fulfil_filter(), Order.archived_at.is_(None))
        ),
        "cod_to_collect": await _count(
            db,
            select(func.count()).select_from(Order).where(
                Order.archived_at.is_(None),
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
        "low_stock_threshold": low_stock_threshold,
        "low_stock_products": await _count(
            db,
            select(func.count()).select_from(Product).where(
                Product.is_active == True,  # noqa: E712
                Product.stock_qty <= low_stock_threshold,
            ),
        ),
    }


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



async def get_order_status(db: AsyncSession, order_id: int) -> OrderStatus | None:
    return (await db.execute(select(Order.status).where(Order.id == order_id))).scalar_one_or_none()


DASHBOARD_RANGES = {"today": 1, "7d": 7, "30d": 30, "90d": 90}
MAX_DASHBOARD_DAYS = 366


def resolve_dashboard_range(
    range_key: str, date_from: date | None = None, date_to: date | None = None, today: date | None = None,
) -> tuple[date, date]:
    today = today or datetime.now(IST).date()
    if range_key == "custom":
        if not date_from or not date_to:
            raise ValueError("date_from and date_to are required for a custom range")
        if date_from > date_to:
            raise ValueError("date_from must be on or before date_to")
        if (date_to - date_from).days + 1 > MAX_DASHBOARD_DAYS:
            raise ValueError(f"Custom range cannot exceed {MAX_DASHBOARD_DAYS} days")
        return date_from, date_to
    days = DASHBOARD_RANGES.get(range_key)
    if not days:
        raise ValueError(f"Unknown range '{range_key}'")
    return today - timedelta(days=days - 1), today


def _ist_bounds(date_from: date, date_to: date) -> tuple[datetime, datetime]:
    return (
        datetime.combine(date_from, time.min, tzinfo=IST),
        datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=IST),
    )


def _ist_date(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(IST).date()


def _metric(value: float, previous: float) -> dict:
    change = round((value - previous) / previous * 100, 1) if previous else None
    return {"value": value, "previous": previous, "change_pct": change}


async def _period_totals(db: AsyncSession, start: datetime, end: datetime) -> dict:
    in_range = (Order.created_at >= start, Order.created_at < end)
    paid = (*in_range, Order.payment_status == PaymentStatus.PAID)
    placed = (*in_range, Order.status != OrderStatus.CANCELLED)

    revenue, paid_orders = (await db.execute(
        select(func.coalesce(func.sum(Order.total_amount), 0), func.count(Order.id)).where(*paid)
    )).one()
    orders = await _count(db, select(func.count()).select_from(Order).where(*placed))
    items_sold = (await db.execute(
        select(func.coalesce(func.sum(OrderItem.quantity), 0))
        .join(Order, OrderItem.order_id == Order.id)
        .where(*placed)
    )).scalar() or 0
    new_customers = await _count(
        db, select(func.count()).select_from(User).where(User.created_at >= start, User.created_at < end)
    )
    revenue = round(float(revenue), 2)
    return {
        "revenue": revenue,
        "orders": orders,
        "average_order_value": round(revenue / paid_orders, 2) if paid_orders else 0.0,
        "items_sold": int(items_sold),
        "new_customers": new_customers,
    }


async def get_dashboard(db: AsyncSession, date_from: date, date_to: date) -> dict:
    days = (date_to - date_from).days + 1
    prev_from = date_from - timedelta(days=days)
    prev_to = date_from - timedelta(days=1)
    start, end = _ist_bounds(date_from, date_to)

    current = await _period_totals(db, start, end)
    previous = await _period_totals(db, *_ist_bounds(prev_from, prev_to))

    series = {date_from + timedelta(days=i): {"revenue": 0.0, "orders": 0} for i in range(days)}
    rows = (await db.execute(
        select(Order.created_at, Order.total_amount, Order.payment_status)
        .where(Order.created_at >= start, Order.created_at < end, Order.status != OrderStatus.CANCELLED)
    )).all()
    for created_at, amount, payment_status in rows:
        bucket = series.get(_ist_date(created_at))
        if bucket is None:
            continue
        bucket["orders"] += 1
        if payment_status == PaymentStatus.PAID:
            bucket["revenue"] += float(amount or 0)

    line_revenue = func.sum(OrderItem.unit_price * OrderItem.quantity)
    line_name = func.coalesce(Product.name, OrderItem.product_name, "Deleted product")
    top = (await db.execute(
        select(OrderItem.product_id, line_name, func.sum(OrderItem.quantity), line_revenue)
        .join(Order, OrderItem.order_id == Order.id)
        .outerjoin(Product, OrderItem.product_id == Product.id)
        .where(Order.created_at >= start, Order.created_at < end, Order.payment_status == PaymentStatus.PAID)
        .group_by(OrderItem.product_id, line_name)
        .order_by(line_revenue.desc())
        .limit(5)
    )).all()
    top_ids = [row[0] for row in top if row[0] is not None]
    top_images = dict((await db.execute(select(Product.id, Product.images).where(Product.id.in_(top_ids)))).all())

    return {
        "date_from": date_from,
        "date_to": date_to,
        "previous_from": prev_from,
        "previous_to": prev_to,
        "metrics": {key: _metric(current[key], previous[key]) for key in current},
        "series": [
            {"date": day, "revenue": round(v["revenue"], 2), "orders": v["orders"]} for day, v in series.items()
        ],
        "top_products": [
            {
                "id": pid,
                "name": name,
                "image": resolve_image_url(top_images[pid][0]) if top_images.get(pid) else None,
                "quantity": int(qty or 0),
                "revenue": round(float(rev or 0), 2),
            }
            for pid, name, qty, rev in top
        ],
    }
