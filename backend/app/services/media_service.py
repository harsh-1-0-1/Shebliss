import re
from pathlib import PurePosixPath

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Banner, BlogPost, Category, MediaAsset, OrderItem, Page, Product, Story
from app.utils.image_processing import is_readable_image
from app.utils.image_upload import delete_image_file, extract_relative_key, resolve_image_url, upload_image_file

IMAGE_EXTENSIONS = {".webp", ".jpg", ".jpeg", ".png", ".gif"}
KEY_PATTERN = re.compile(r"store/[A-Za-z0-9_\-./]+")


def _is_image(key: str) -> bool:
    return PurePosixPath(key).suffix.lower() in IMAGE_EXTENSIONS


def _normalize(value) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    key = extract_relative_key(value)
    if not key or key.startswith(("http://", "https://", "/")):
        return None
    return key


def _walk(value, found: set[str]) -> None:
    if isinstance(value, dict):
        for v in value.values():
            _walk(v, found)
    elif isinstance(value, list):
        for v in value:
            _walk(v, found)
    elif isinstance(value, str):
        key = _normalize(value)
        if key and key.startswith("store/"):
            found.add(key)


async def usage_map(db: AsyncSession) -> dict[str, list[str]]:
    usage: dict[str, list[str]] = {}

    def add(key: str | None, label: str) -> None:
        key = _normalize(key) if key else None
        if key:
            usage.setdefault(key, [])
            if label not in usage[key]:
                usage[key].append(label)

    for name, images, variants in (await db.execute(select(Product.name, Product.images, Product.variants))).all():
        for key in images or []:
            add(key, f"Product: {name}")
        found: set[str] = set()
        _walk(variants or {}, found)
        for key in found:
            add(key, f"Product variant: {name}")
    for name, image in (await db.execute(select(Category.name, Category.image_url))).all():
        add(image, f"Collection: {name}")
    for title, image in (await db.execute(select(BlogPost.title, BlogPost.cover_image_url))).all():
        add(image, f"Blog: {title}")
    for title, image, public_id in (await db.execute(select(Banner.title, Banner.image_url, Banner.image_public_id))).all():
        add(public_id or image, f"Banner: {title or 'untitled'}")
    for story_id, thumb in (await db.execute(select(Story.id, Story.thumbnail))).all():
        add(thumb, f"Story #{story_id}")
    for title, body in (await db.execute(select(Page.title, Page.body))).all():
        for match in KEY_PATTERN.findall(body or ""):
            add(match, f"Page: {title}")
    order_images = select(OrderItem.resolved_image_url).where(OrderItem.resolved_image_url.is_not(None)).distinct()
    for (image,) in (await db.execute(order_images)).all():
        add(image, "Past orders")
        for match in KEY_PATTERN.findall(image):
            add(match, "Past orders")
    return usage


def product_image_keys(product: Product) -> set[str]:
    keys = {key for key in (_normalize(k) for k in product.images or []) if key}
    _walk(product.variants or {}, keys)
    return keys


async def unused_keys(db: AsyncSession, keys: set[str]) -> list[str]:
    if not keys:
        return []
    usage = await usage_map(db)
    library = set((await db.execute(select(MediaAsset.key).where(MediaAsset.key.in_(keys)))).scalars().all())
    return sorted(k for k in keys if k not in usage and k not in library)


async def list_media(
    db: AsyncSession, *, search: str | None = None, unused_only: bool = False, page: int = 1, limit: int = 48,
) -> tuple[list[dict], int]:
    usage = await usage_map(db)
    assets = {a.key: a for a in (await db.execute(select(MediaAsset))).scalars().all()}
    keys = {k for k in usage if _is_image(k)} | {k for k in assets if _is_image(k)}
    rows = []
    for key in keys:
        asset = assets.get(key)
        used_by = usage.get(key, [])
        rows.append({
            "key": key,
            "url": resolve_image_url(key),
            "filename": asset.filename if asset else PurePosixPath(key).name,
            "used_by": used_by,
            "uploaded_in_library": asset is not None,
            "can_delete": asset is not None and not used_by,
            "created_at": asset.created_at if asset else None,
        })
    if search and search.strip():
        term = search.strip().lower()
        rows = [
            r for r in rows
            if term in r["key"].lower() or term in (r["filename"] or "").lower()
            or any(term in u.lower() for u in r["used_by"])
        ]
    if unused_only:
        rows = [r for r in rows if not r["used_by"]]
    rows.sort(key=lambda r: (r["created_at"] is None, -(r["created_at"].timestamp() if r["created_at"] else 0), r["key"]))
    start = (page - 1) * limit
    return rows[start:start + limit], len(rows)


async def upload(db: AsyncSession, file: UploadFile) -> MediaAsset:
    if not is_readable_image(await file.read()):
        raise ValueError("This file isn't a readable image")
    await file.seek(0)
    key = await upload_image_file(file, folder="media")
    asset = MediaAsset(key=key, filename=(file.filename or "")[:255] or None, content_type=file.content_type, size_bytes=file.size)
    db.add(asset)
    await db.flush()
    return asset


async def delete(db: AsyncSession, key: str) -> None:
    asset = (await db.execute(select(MediaAsset).where(MediaAsset.key == key))).scalar_one_or_none()
    if not asset:
        raise LookupError("Only images uploaded to the media library can be deleted here")
    used_by = (await usage_map(db)).get(key)
    if used_by:
        raise ValueError(f"This image is still used by: {', '.join(used_by[:3])}")
    await db.delete(asset)
    await db.flush()
    await delete_image_file(key)
