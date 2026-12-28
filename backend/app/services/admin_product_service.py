import asyncio
import csv
import io

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified

from app.db.models import Category, Product
from app.services import product_service
from app.services.settings_service import LOW_STOCK_THRESHOLD
from app.utils.image_upload import delete_image_file, resolve_image_url
from app.utils.variant_pricing import calculate_profit_margin

BULK_ACTIONS = ("hide", "restore", "delete", "set_category", "add_category", "remove_category", "adjust_stock")
CATEGORY_ACTIONS = ("set_category", "add_category", "remove_category")
MAX_MATCHING_IDS = 2000


async def _invalidate(products: list[Product]) -> None:
    await product_service.invalidate_product_caches([p.slug for p in products])


async def delete_image_files(keys: list[str]) -> None:
    limit = asyncio.Semaphore(8)

    async def run(key: str) -> None:
        async with limit:
            await delete_image_file(key)

    await asyncio.gather(*(run(key) for key in keys), return_exceptions=True)


def _has_variant_stock(product: Product) -> bool:
    return isinstance((product.variants or {}).get("stock_map"), dict)


async def bulk_update(
    db: AsyncSession,
    product_ids: list[int],
    action: str,
    *,
    category_id: int | None = None,
    from_category_id: int | None = None,
    stock_delta: int | None = None,
) -> dict:
    if action not in BULK_ACTIONS:
        raise ValueError(f"Unknown action '{action}'")
    if action == "delete":
        raise ValueError("Use bulk_delete for deletes")
    target: Category | None = None
    if action in CATEGORY_ACTIONS:
        target = await db.get(Category, category_id) if category_id is not None else None
        if not target:
            raise ValueError("Category not found")
    if action == "adjust_stock" and not stock_delta:
        raise ValueError("stock_delta must be a non-zero number")

    products = list(
        (await db.execute(select(Product).where(Product.id.in_(product_ids)).with_for_update())).scalars().all()
    )
    found = {p.id for p in products}
    not_found = [pid for pid in product_ids if pid not in found]
    updated: list[int] = []
    skipped: list[int] = []
    for product in products:
        if action == "hide":
            product.is_active = False
        elif action == "restore":
            product.is_active = True
        elif action == "set_category":
            drop = {category_id, from_category_id}
            product.category_id = category_id
            product.additional_categories = [c for c in product.additional_categories if c.id not in drop]
        elif action == "add_category":
            if product.category_id == category_id or category_id in product.additional_category_ids:
                skipped.append(product.id)
                continue
            product.additional_categories = [*product.additional_categories, target]
        elif action == "remove_category":
            if category_id not in product.additional_category_ids:
                skipped.append(product.id)
                continue
            product.additional_categories = [c for c in product.additional_categories if c.id != category_id]
        elif action == "adjust_stock":
            if _has_variant_stock(product):
                skipped.append(product.id)
                continue
            product.stock_qty = max(0, (product.stock_qty or 0) + stock_delta)
        updated.append(product.id)

    await db.flush()
    await _invalidate(products)
    return {"updated": updated, "skipped": skipped, "not_found": not_found}


async def matching_product_ids(
    db: AsyncSession,
    *,
    search: str | None = None,
    category_slug: str | None = None,
    status: str = "all",
    max_stock: int | None = None,
) -> tuple[list[int], int]:
    items, total, _ = await product_service.list_products(
        db, search=search, category_slug=category_slug, status=status, max_stock=max_stock, limit=MAX_MATCHING_IDS,
    )
    return [p.id for p in items], total


async def bulk_delete(db: AsyncSession, product_ids: list[int]) -> tuple[dict, list[str]]:
    products = list(
        (await db.execute(select(Product).where(Product.id.in_(product_ids)).with_for_update())).scalars().all()
    )
    found = {p.id for p in products}
    image_keys = await product_service.delete_products_permanently(db, products)
    await db.commit()
    result = {
        "updated": sorted(found),
        "skipped": [],
        "not_found": [pid for pid in product_ids if pid not in found],
    }
    return result, image_keys


async def export_products_csv(
    db: AsyncSession,
    *,
    search: str | None = None,
    category_slug: str | None = None,
    status: str = "all",
    max_stock: int | None = None,
    max_rows: int = 5000,
) -> str:
    items, _, _ = await product_service.list_products(
        db, search=search, category_slug=category_slug, status=status, max_stock=max_stock, limit=max_rows,
    )
    categories = dict((await db.execute(select(Category.id, Category.name))).all())
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "ID", "Name", "Slug", "Category", "Price", "Original price", "Cost per item", "Profit", "Margin %",
        "Stock", "Status", "Tags", "Created",
    ])
    for p in items:
        profit, margin = calculate_profit_margin(p.price, p.cost_price)
        writer.writerow([
            p.id,
            p.name,
            p.slug,
            categories.get(p.category_id, ""),
            p.price,
            p.original_price if p.original_price is not None else "",
            p.cost_price if p.cost_price is not None else "",
            profit if profit is not None else "",
            margin if margin is not None else "",
            p.stock_qty,
            "active" if p.is_active else "hidden",
            ", ".join(p.tags or []),
            p.created_at.date().isoformat() if p.created_at else "",
        ])
    return buf.getvalue()


def _variant_rows(product: Product) -> list[dict]:
    variants = product.variants or {}
    stock_map = variants.get("stock_map")
    if not isinstance(stock_map, dict):
        return []
    names = {
        opt.get("id"): opt.get("name") or opt.get("id")
        for group in variants.get("variant_groups", [])
        for opt in group.get("options", [])
    }
    return [
        {"key": key, "label": " / ".join(names.get(part, part) for part in key.split("__")), "stock": int(qty or 0)}
        for key, qty in stock_map.items()
    ]


async def list_inventory(
    db: AsyncSession,
    *,
    search: str | None = None,
    low_stock: bool = False,
    page: int = 1,
    limit: int = 50,
    threshold: int = LOW_STOCK_THRESHOLD,
) -> tuple[list[dict], int]:
    q = select(Product).options(selectinload(Product.category)).order_by(Product.name)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        q = q.where(or_(Product.name.ilike(pattern), Product.slug.ilike(pattern)))
    rows = []
    for p in (await db.execute(q)).scalars().all():
        variants = _variant_rows(p)
        if low_stock and p.stock_qty > threshold and all(v["stock"] > threshold for v in variants):
            continue
        rows.append({
            "id": p.id,
            "name": p.name,
            "slug": p.slug,
            "category": p.category.name if p.category else None,
            "image": resolve_image_url(p.images[0]) if p.images else None,
            "is_active": p.is_active,
            "stock_qty": p.stock_qty,
            "variants": variants,
        })
    start = (page - 1) * limit
    return rows[start:start + limit], len(rows)


async def set_stock(db: AsyncSession, product_id: int, quantity: int, variant_key: str | None = None) -> Product | None:
    product = (
        await db.execute(select(Product).where(Product.id == product_id).with_for_update())
    ).scalar_one_or_none()
    if not product:
        return None
    if variant_key is None:
        if _has_variant_stock(product):
            raise ValueError("This product tracks stock per variant; pick a variant")
        product.stock_qty = quantity
    else:
        variants = product.variants or {}
        stock_map = variants.get("stock_map")
        if not isinstance(stock_map, dict) or variant_key not in stock_map:
            raise ValueError("Variant not found")
        stock_map[variant_key] = quantity
        product.variants = variants
        flag_modified(product, "variants")
        product.stock_qty = sum(int(v or 0) for v in stock_map.values())
    await db.flush()
    await _invalidate([product])
    return product


def inventory_row(product: Product) -> dict:
    return {"id": product.id, "stock_qty": product.stock_qty, "variants": _variant_rows(product)}
