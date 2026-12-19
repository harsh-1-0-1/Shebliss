from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Category, MenuItem, Page, Product

MENUS = ("header", "footer")
LINK_TYPES = ("category", "page", "product", "url")


async def get_items(db: AsyncSession, menu: str) -> list[MenuItem]:
    return list(
        (
            await db.execute(
                select(MenuItem).where(MenuItem.menu == menu).order_by(MenuItem.position, MenuItem.id)
            )
        ).scalars().all()
    )


def _tree(items: list[MenuItem], render) -> list[dict]:
    children: dict[int, list[MenuItem]] = {}
    for item in items:
        if item.parent_id:
            children.setdefault(item.parent_id, []).append(item)
    return [
        {**render(item), "children": [{**render(c), "children": []} for c in children.get(item.id, [])]}
        for item in items
        if not item.parent_id
    ]


async def admin_tree(db: AsyncSession, menu: str) -> list[dict]:
    def render(item: MenuItem) -> dict:
        return {
            "id": item.id,
            "label": item.label,
            "link_type": item.link_type,
            "target_id": item.target_id,
            "url": item.url,
        }

    return _tree(await get_items(db, menu), render)


async def _hrefs(db: AsyncSession, items: list[MenuItem]) -> dict[int, str | None]:
    ids = {t: {i.target_id for i in items if i.link_type == t and i.target_id} for t in ("category", "page", "product")}
    categories = dict(
        (await db.execute(select(Category.id, Category.slug).where(Category.id.in_(ids["category"]), Category.is_active.is_(True)))).all()
    ) if ids["category"] else {}
    pages = dict(
        (await db.execute(select(Page.id, Page.slug).where(Page.id.in_(ids["page"]), Page.is_published.is_(True)))).all()
    ) if ids["page"] else {}
    products = dict(
        (await db.execute(select(Product.id, Product.slug).where(Product.id.in_(ids["product"]), Product.is_active.is_(True)))).all()
    ) if ids["product"] else {}
    result: dict[int, str | None] = {}
    for item in items:
        if item.link_type == "url":
            result[item.id] = item.url
        elif item.link_type == "category":
            slug = categories.get(item.target_id)
            result[item.id] = f"/category/{slug}" if slug else None
        elif item.link_type == "page":
            slug = pages.get(item.target_id)
            result[item.id] = f"/pages/{slug}" if slug else None
        else:
            slug = products.get(item.target_id)
            result[item.id] = f"/products/{slug}" if slug else None
    return result


async def public_tree(db: AsyncSession, menu: str) -> list[dict]:
    items = await get_items(db, menu)
    hrefs = await _hrefs(db, items)
    live = [i for i in items if hrefs.get(i.id)]
    live_ids = {i.id for i in live}
    live = [i for i in live if not i.parent_id or i.parent_id in live_ids]
    return _tree(live, lambda i: {"label": i.label, "href": hrefs[i.id]})


def _validate(entry: dict, depth: int) -> None:
    if entry["link_type"] not in LINK_TYPES:
        raise ValueError(f"Unknown link type '{entry['link_type']}'")
    if entry["link_type"] == "url":
        url = (entry.get("url") or "").strip()
        if not (url.startswith("/") or url.startswith("https://") or url.startswith("http://")):
            raise ValueError(f"'{entry['label']}': custom links must start with /, http:// or https://")
    elif not entry.get("target_id"):
        raise ValueError(f"'{entry['label']}': pick a {entry['link_type']} to link to")
    if depth > 0 and entry.get("children"):
        raise ValueError("Menus support one level of sub-items")


async def replace_menu(db: AsyncSession, menu: str, entries: list[dict]) -> list[dict]:
    if menu not in MENUS:
        raise ValueError(f"Unknown menu '{menu}'")
    for entry in entries:
        _validate(entry, 0)
        for child in entry.get("children") or []:
            _validate(child, 1)

    await db.execute(delete(MenuItem).where(MenuItem.menu == menu, MenuItem.parent_id.is_not(None)))
    await db.execute(delete(MenuItem).where(MenuItem.menu == menu))
    for position, entry in enumerate(entries):
        parent = MenuItem(
            menu=menu,
            label=entry["label"].strip(),
            link_type=entry["link_type"],
            target_id=entry.get("target_id") if entry["link_type"] != "url" else None,
            url=entry.get("url", "").strip() if entry["link_type"] == "url" else None,
            position=position,
        )
        db.add(parent)
        await db.flush()
        for child_pos, child in enumerate(entry.get("children") or []):
            db.add(MenuItem(
                menu=menu,
                label=child["label"].strip(),
                link_type=child["link_type"],
                target_id=child.get("target_id") if child["link_type"] != "url" else None,
                url=child.get("url", "").strip() if child["link_type"] == "url" else None,
                parent_id=parent.id,
                position=child_pos,
            ))
    await db.flush()
    return await admin_tree(db, menu)
