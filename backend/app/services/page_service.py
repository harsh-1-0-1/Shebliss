import re

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Page

POLICY_SLUGS = ("refund-policy", "privacy-policy", "terms-of-service", "shipping-policy")


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:200] or "page"


async def list_pages(db: AsyncSession, search: str | None = None) -> list[Page]:
    q = select(Page).order_by(Page.title)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        q = q.where(or_(Page.title.ilike(pattern), Page.slug.ilike(pattern)))
    return list((await db.execute(q)).scalars().all())


async def get_page(db: AsyncSession, page_id: int) -> Page | None:
    return await db.get(Page, page_id)


async def get_published(db: AsyncSession, slug: str) -> Page | None:
    return (
        await db.execute(select(Page).where(Page.slug == slug, Page.is_published.is_(True)))
    ).scalar_one_or_none()


async def published_policies(db: AsyncSession) -> list[Page]:
    rows = (
        await db.execute(select(Page).where(Page.slug.in_(POLICY_SLUGS), Page.is_published.is_(True)))
    ).scalars().all()
    order = {slug: i for i, slug in enumerate(POLICY_SLUGS)}
    return sorted(rows, key=lambda p: order[p.slug])


async def _ensure_unique(db: AsyncSession, slug: str, exclude_id: int | None = None) -> None:
    q = select(Page.id).where(Page.slug == slug)
    if exclude_id:
        q = q.where(Page.id != exclude_id)
    if (await db.execute(q)).first():
        raise ValueError(f"Another page already uses the address /pages/{slug}")


async def create_page(db: AsyncSession, data: dict) -> Page:
    data = dict(data)
    data["slug"] = slugify(data.get("slug") or data["title"])
    await _ensure_unique(db, data["slug"])
    page = Page(**data)
    db.add(page)
    await db.flush()
    return page


async def update_page(db: AsyncSession, page_id: int, data: dict) -> Page | None:
    page = await db.get(Page, page_id)
    if not page:
        return None
    data = dict(data)
    if "slug" in data:
        data["slug"] = slugify(data["slug"] or data.get("title") or page.title)
        await _ensure_unique(db, data["slug"], page.id)
    for field, value in data.items():
        setattr(page, field, value)
    await db.flush()
    return page


async def delete_page(db: AsyncSession, page_id: int) -> bool:
    page = await db.get(Page, page_id)
    if not page:
        return False
    await db.delete(page)
    await db.flush()
    return True
