import math

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_staff_or_admin
from app.db.models import User
from app.db.session import get_db
from app.schemas.content import (
    MediaItem,
    MediaListResponse,
    MenuItemAdmin,
    MenuLink,
    MenuReplace,
    PageBase,
    PageLink,
    PageOut,
    PageUpdate,
)
from app.services import media_service, menu_service, page_service
from app.utils.image_upload import resolve_image_url

public_router = APIRouter(tags=["content"])
admin_router = APIRouter(prefix="/admin/content", tags=["admin-content"])

ALLOWED_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
MAX_MEDIA_SIZE = 5 * 1024 * 1024


@public_router.get("/pages/policies", response_model=list[PageLink])
async def list_policy_pages(db: AsyncSession = Depends(get_db)):
    return await page_service.published_policies(db)


@public_router.get("/pages/{slug}", response_model=PageOut)
async def get_public_page(slug: str, db: AsyncSession = Depends(get_db)):
    page = await page_service.get_published(db, slug)
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    return page


@public_router.get("/menus/{menu}", response_model=list[MenuLink])
async def get_public_menu(menu: str, db: AsyncSession = Depends(get_db)):
    if menu not in menu_service.MENUS:
        raise HTTPException(status_code=404, detail="Menu not found")
    return await menu_service.public_tree(db, menu)


@admin_router.get("/pages", response_model=list[PageOut])
async def admin_list_pages(
    search: str | None = Query(None, max_length=100),
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    return await page_service.list_pages(db, search)


@admin_router.get("/pages/{page_id}", response_model=PageOut)
async def admin_get_page(
    page_id: int,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    page = await page_service.get_page(db, page_id)
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    return page


@admin_router.post("/pages", response_model=PageOut, status_code=201)
async def admin_create_page(
    body: PageBase,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await page_service.create_page(db, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@admin_router.patch("/pages/{page_id}", response_model=PageOut)
async def admin_update_page(
    page_id: int,
    body: PageUpdate,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        page = await page_service.update_page(db, page_id, body.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    return page


@admin_router.delete("/pages/{page_id}", status_code=204)
async def admin_delete_page(
    page_id: int,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if not await page_service.delete_page(db, page_id):
        raise HTTPException(status_code=404, detail="Page not found")


@admin_router.get("/menus/{menu}", response_model=list[MenuItemAdmin])
async def admin_get_menu(
    menu: str,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if menu not in menu_service.MENUS:
        raise HTTPException(status_code=404, detail="Menu not found")
    return await menu_service.admin_tree(db, menu)


@admin_router.put("/menus/{menu}", response_model=list[MenuItemAdmin])
async def admin_replace_menu(
    menu: str,
    body: MenuReplace,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await menu_service.replace_menu(db, menu, [item.model_dump() for item in body.items])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@admin_router.get("/media", response_model=MediaListResponse)
async def admin_list_media(
    search: str | None = Query(None, max_length=100),
    unused: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(48, ge=1, le=200),
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    items, total = await media_service.list_media(db, search=search, unused_only=unused, page=page, limit=limit)
    return {"items": items, "total": total, "page": page, "pages": math.ceil(total / limit) if total else 0}


@admin_router.post("/media", response_model=MediaItem, status_code=201)
async def admin_upload_media(
    image: UploadFile = File(...),
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if image.content_type not in ALLOWED_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail="Images must be JPG, PNG, WEBP or GIF")
    if image.size is not None and image.size > MAX_MEDIA_SIZE:
        raise HTTPException(status_code=400, detail="Images must be 5MB or smaller")
    try:
        asset = await media_service.upload(db, image)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "key": asset.key,
        "url": resolve_image_url(asset.key),
        "filename": asset.filename,
        "used_by": [],
        "uploaded_in_library": True,
        "can_delete": True,
        "created_at": asset.created_at,
    }


@admin_router.delete("/media", status_code=204)
async def admin_delete_media(
    key: str = Query(..., min_length=5, max_length=512),
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        await media_service.delete(db, key)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
