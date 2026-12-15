import csv
import io
import secrets
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models import NewsletterSubscriber


def unsubscribe_link(token: str) -> str:
    return f"{settings.SITE_URL.rstrip('/')}/api/v1/newsletter/unsubscribe?token={token}"


async def subscribe(db: AsyncSession, email: str, source: str | None = None) -> NewsletterSubscriber:
    email = email.strip().lower()
    subscriber = (
        await db.execute(select(NewsletterSubscriber).where(NewsletterSubscriber.email == email))
    ).scalar_one_or_none()
    if subscriber:
        if subscriber.unsubscribed_at is not None:
            subscriber.unsubscribed_at = None
            subscriber.subscribed_at = datetime.now(timezone.utc)
            subscriber.source = source or subscriber.source
    else:
        subscriber = NewsletterSubscriber(email=email, source=source, token=secrets.token_urlsafe(32))
        db.add(subscriber)
    await db.flush()
    return subscriber


async def unsubscribe(db: AsyncSession, token: str) -> NewsletterSubscriber | None:
    subscriber = (
        await db.execute(select(NewsletterSubscriber).where(NewsletterSubscriber.token == token))
    ).scalar_one_or_none()
    if subscriber and subscriber.unsubscribed_at is None:
        subscriber.unsubscribed_at = datetime.now(timezone.utc)
        await db.flush()
    return subscriber


def _query(search: str | None, status: str):
    q = select(NewsletterSubscriber)
    if search and search.strip():
        q = q.where(NewsletterSubscriber.email.ilike(f"%{search.strip()}%"))
    if status == "subscribed":
        q = q.where(NewsletterSubscriber.unsubscribed_at.is_(None))
    elif status == "unsubscribed":
        q = q.where(NewsletterSubscriber.unsubscribed_at.is_not(None))
    return q


async def list_subscribers(
    db: AsyncSession, *, search: str | None = None, status: str = "all", page: int = 1, limit: int = 50,
) -> tuple[list[NewsletterSubscriber], int, int]:
    q = _query(search, status)
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar() or 0
    items = (
        await db.execute(q.order_by(NewsletterSubscriber.subscribed_at.desc()).offset((page - 1) * limit).limit(limit))
    ).scalars().all()
    active = (
        await db.execute(
            select(func.count()).select_from(NewsletterSubscriber).where(NewsletterSubscriber.unsubscribed_at.is_(None))
        )
    ).scalar() or 0
    return list(items), total, active


async def export_csv(db: AsyncSession, *, search: str | None = None, status: str = "subscribed") -> str:
    rows = (await db.execute(_query(search, status).order_by(NewsletterSubscriber.subscribed_at.desc()))).scalars()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Email", "Source", "Subscribed", "Unsubscribed", "Unsubscribe link"])
    for s in rows:
        writer.writerow([
            s.email,
            s.source or "",
            s.subscribed_at.date().isoformat() if s.subscribed_at else "",
            s.unsubscribed_at.date().isoformat() if s.unsubscribed_at else "",
            unsubscribe_link(s.token),
        ])
    return buf.getvalue()
