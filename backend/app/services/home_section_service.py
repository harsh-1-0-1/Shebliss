from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import HomeSection, HomeSectionProduct, Product
from app.schemas.home_section import HomeSectionCreate, HomeSectionUpdate
from app.utils.image_upload import resolve_image_url
from app.utils.redis import cache_delete

PUBLIC_CACHE_KEY = "products:home_sections"


async def invalidate_cache() -> None:
    await cache_delete(PUBLIC_CACHE_KEY)


async def _products_by_id(db: AsyncSession, ids: set[int]) -> dict[int, Product]:
    if not ids:
        return {}
    result = await db.execute(select(Product).where(Product.id.in_(ids)))
    return {p.id: p for p in result.scalars().all()}


async def _set_products(db: AsyncSession, section: HomeSection, product_ids: list[int]) -> None:
    found = await _products_by_id(db, set(product_ids))
    missing = [pid for pid in product_ids if pid not in found]
    if missing:
        raise ValueError("Unknown product id(s): " + ", ".join(str(pid) for pid in missing))
    section.items = [
        HomeSectionProduct(product_id=pid, position=index) for index, pid in enumerate(product_ids)
    ]


async def list_sections(db: AsyncSession) -> list[HomeSection]:
    result = await db.execute(select(HomeSection).order_by(HomeSection.sort_order, HomeSection.id))
    return list(result.scalars().all())


async def get_section(db: AsyncSession, section_id: int) -> HomeSection | None:
    return await db.get(HomeSection, section_id)


async def create_section(db: AsyncSession, payload: HomeSectionCreate) -> HomeSection:
    current_max = await db.scalar(select(func.max(HomeSection.sort_order)))
    section = HomeSection(
        title=payload.title,
        subtitle=(payload.subtitle or "").strip() or None,
        is_active=payload.is_active,
        sort_order=(current_max if current_max is not None else -1) + 1,
        items=[],
    )
    await _set_products(db, section, payload.product_ids)
    db.add(section)
    await db.flush()
    await db.refresh(section)
    return section


async def update_section(db: AsyncSession, section: HomeSection, payload: HomeSectionUpdate) -> HomeSection:
    data = payload.model_dump(exclude_unset=True)
    if data.get("title") is not None:
        section.title = data["title"]
    if "subtitle" in data:
        section.subtitle = (data["subtitle"] or "").strip() or None
    if data.get("is_active") is not None:
        section.is_active = data["is_active"]
    if data.get("product_ids") is not None:
        section.items.clear()
        await db.flush()
        await _set_products(db, section, data["product_ids"])
    await db.flush()
    await db.refresh(section)
    return section


async def delete_section(db: AsyncSession, section: HomeSection) -> None:
    await db.delete(section)
    await db.flush()


async def reorder_sections(db: AsyncSession, ids: list[int]) -> None:
    sections = {s.id: s for s in await list_sections(db)}
    if len(ids) != len(set(ids)) or set(ids) != set(sections):
        raise ValueError("The section list is out of date. Reload and try again.")
    for position, section_id in enumerate(ids):
        sections[section_id].sort_order = position
    await db.flush()


async def admin_payload(db: AsyncSession, sections: list[HomeSection]) -> list[dict]:
    products = await _products_by_id(db, {i.product_id for s in sections for i in s.items})
    payload = []
    for section in sections:
        briefs = []
        for item in section.items:
            product = products.get(item.product_id)
            if product is None:
                continue
            briefs.append({
                "id": product.id,
                "name": product.name,
                "slug": product.slug,
                "price": product.price,
                "image": resolve_image_url(product.images[0]) if product.images else None,
                "is_active": product.is_active,
            })
        payload.append({
            "id": section.id,
            "title": section.title,
            "subtitle": section.subtitle,
            "sort_order": section.sort_order,
            "is_active": section.is_active,
            "products": briefs,
        })
    return payload


async def public_sections(db: AsyncSession) -> list[tuple[HomeSection, list[Product]]]:
    sections = [s for s in await list_sections(db) if s.is_active]
    products = await _products_by_id(db, {i.product_id for s in sections for i in s.items})
    result = []
    for section in sections:
        visible = [
            products[i.product_id]
            for i in section.items
            if i.product_id in products and products[i.product_id].is_active
        ]
        if visible:
            result.append((section, visible))
    return result
