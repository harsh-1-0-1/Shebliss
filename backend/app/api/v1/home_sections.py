import json

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_staff_or_admin
from app.db.session import get_db
from app.schemas.home_section import (
    HomeSectionAdminResponse,
    HomeSectionCreate,
    HomeSectionPublicResponse,
    HomeSectionReorder,
    HomeSectionUpdate,
)
from app.schemas.product import ProductResponse
from app.services import home_section_service
from app.utils.redis import cache_get, cache_set

router = APIRouter(prefix="/home-sections", tags=["home-sections"])

CACHE_TTL = 300


@router.get("", response_model=list[HomeSectionPublicResponse])
async def list_home_sections(response: Response, db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "no-cache"
    cached = await cache_get(home_section_service.PUBLIC_CACHE_KEY)
    if cached is not None:
        return cached

    rows = await home_section_service.public_sections(db)
    payload = [
        HomeSectionPublicResponse(
            id=section.id,
            title=section.title,
            subtitle=section.subtitle,
            products=[ProductResponse.model_validate(p) for p in products],
        )
        for section, products in rows
    ]
    data = [json.loads(item.model_dump_json()) for item in payload]
    await cache_set(home_section_service.PUBLIC_CACHE_KEY, data, ttl=CACHE_TTL)
    return data


@router.get("/admin", response_model=list[HomeSectionAdminResponse])
async def admin_list_home_sections(
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_staff_or_admin),
):
    sections = await home_section_service.list_sections(db)
    return await home_section_service.admin_payload(db, sections)


@router.post("/admin", response_model=HomeSectionAdminResponse, status_code=status.HTTP_201_CREATED)
async def admin_create_home_section(
    body: HomeSectionCreate,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_staff_or_admin),
):
    try:
        section = await home_section_service.create_section(db, body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await home_section_service.invalidate_cache()
    return (await home_section_service.admin_payload(db, [section]))[0]


@router.patch("/admin/reorder", status_code=status.HTTP_204_NO_CONTENT)
async def admin_reorder_home_sections(
    body: HomeSectionReorder,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_staff_or_admin),
):
    try:
        await home_section_service.reorder_sections(db, body.ids)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await home_section_service.invalidate_cache()


@router.put("/admin/{section_id}", response_model=HomeSectionAdminResponse)
async def admin_update_home_section(
    section_id: int,
    body: HomeSectionUpdate,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_staff_or_admin),
):
    section = await home_section_service.get_section(db, section_id)
    if not section:
        raise HTTPException(status_code=404, detail="Section not found")
    try:
        section = await home_section_service.update_section(db, section, body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await home_section_service.invalidate_cache()
    return (await home_section_service.admin_payload(db, [section]))[0]


@router.delete("/admin/{section_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_home_section(
    section_id: int,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_staff_or_admin),
):
    section = await home_section_service.get_section(db, section_id)
    if not section:
        raise HTTPException(status_code=404, detail="Section not found")
    await home_section_service.delete_section(db, section)
    await home_section_service.invalidate_cache()
