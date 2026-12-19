import csv
import io
import re

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import Order, OrderStatus, PaymentStatus, User

TAG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9 _-]{0,39}$")
MAX_TAGS = 20


def normalize_tags(tags: list[str]) -> list[str]:
    cleaned: list[str] = []
    for raw in tags:
        tag = " ".join(raw.strip().lower().split())
        if not tag:
            continue
        if not TAG_PATTERN.match(tag):
            raise ValueError(f"Invalid tag '{raw}': use letters, numbers, spaces, - or _ (max 40)")
        if tag not in cleaned:
            cleaned.append(tag)
    if len(cleaned) > MAX_TAGS:
        raise ValueError(f"A customer can have at most {MAX_TAGS} tags")
    return cleaned


def _customer_query(search: str | None, tag: str | None):
    q = select(User)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        q = q.where(or_(User.email.ilike(pattern), User.full_name.ilike(pattern), User.phone.ilike(pattern)))
    if tag and tag.strip():
        q = q.where(cast(User.tags, String).ilike(f'%"{tag.strip().lower()}"%'))
    return q


async def order_stats(db: AsyncSession, user_ids: list[int]) -> dict[int, dict]:
    if not user_ids:
        return {}
    spent = func.coalesce(func.sum(Order.total_amount).filter(Order.payment_status == PaymentStatus.PAID), 0)
    placed = func.count(Order.id).filter(Order.status != OrderStatus.CANCELLED)
    rows = (
        await db.execute(
            select(Order.user_id, placed, spent, func.max(Order.created_at))
            .where(Order.user_id.in_(user_ids))
            .group_by(Order.user_id)
        )
    ).all()
    stats = {uid: {"orders_count": 0, "total_spent": 0.0, "last_order_at": None} for uid in user_ids}
    for uid, count, total, last in rows:
        stats[uid] = {"orders_count": int(count or 0), "total_spent": round(float(total or 0), 2), "last_order_at": last}
    return stats


async def list_customers(
    db: AsyncSession, *, page: int = 1, limit: int = 20, search: str | None = None, tag: str | None = None,
) -> tuple[list[User], int, dict[int, dict]]:
    q = _customer_query(search, tag)
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar() or 0
    users = list(
        (await db.execute(q.order_by(User.created_at.desc()).offset((page - 1) * limit).limit(limit))).scalars().all()
    )
    return users, total, await order_stats(db, [u.id for u in users])


async def list_tags(db: AsyncSession) -> list[str]:
    tags: set[str] = set()
    for row in (await db.execute(select(User.tags).where(User.tags.is_not(None)))).scalars().all():
        tags.update(row or [])
    return sorted(tags)


async def export_customers_csv(
    db: AsyncSession, *, search: str | None = None, tag: str | None = None, max_rows: int = 10000,
) -> str:
    users = list(
        (await db.execute(_customer_query(search, tag).order_by(User.created_at.desc()).limit(max_rows))).scalars().all()
    )
    stats = await order_stats(db, [u.id for u in users])
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Name", "Email", "Phone", "Orders", "Total spent", "Created", "Tags"])
    for u in users:
        s = stats[u.id]
        writer.writerow([
            u.full_name,
            u.email,
            u.phone or "",
            s["orders_count"],
            s["total_spent"],
            u.created_at.date().isoformat() if u.created_at else "",
            ", ".join(u.tags or []),
        ])
    return buf.getvalue()


async def get_customer(db: AsyncSession, user_id: int) -> tuple[User, list[Order], dict] | None:
    user = (
        await db.execute(select(User).where(User.id == user_id).options(selectinload(User.addresses)))
    ).scalar_one_or_none()
    if not user:
        return None
    orders = list(
        (
            await db.execute(
                select(Order)
                .where(Order.user_id == user_id)
                .options(selectinload(Order.items), selectinload(Order.address))
                .order_by(Order.created_at.desc())
            )
        ).scalars().all()
    )
    stats = (await order_stats(db, [user_id]))[user_id]
    return user, orders, stats


async def update_customer(
    db: AsyncSession, user_id: int, *, admin_note: str | None = None, tags: list[str] | None = None,
) -> User | None:
    user = await db.get(User, user_id)
    if not user:
        return None
    if admin_note is not None:
        user.admin_note = admin_note.strip() or None
    if tags is not None:
        user.tags = normalize_tags(tags)
    await db.flush()
    return user
