import math

from fastapi import APIRouter, Depends, HTTPException, Query
from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_admin
from app.db.models import User
from app.db.session import get_db
from app.schemas.admin import NotificationReadRequest
from app.schemas.order import OrderResponse
from app.services import admin_notification_service, admin_service, email_service

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/stats")
async def get_stats(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await admin_service.get_stats(db)


@router.get("/counts")
async def get_counts(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await admin_service.get_counts(db)


@router.get("/search")
async def search(
    q: str = Query(..., min_length=1, max_length=100),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await admin_service.search(db, q)


@router.get("/notifications")
async def list_notifications(
    limit: int = Query(20, ge=1, le=50),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    items, unread = await admin_notification_service.list_notifications(db, limit=limit)
    return {
        "items": [
            {
                "id": n.id,
                "kind": n.kind,
                "title": n.title,
                "body": n.body,
                "link": n.link,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in items
        ],
        "unread": unread,
    }


@router.post("/notifications/read", status_code=204)
async def mark_notifications_read(
    body: NotificationReadRequest,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    await admin_notification_service.mark_read(db, body.ids)


@router.get("/orders")
async def list_orders(
    status: str | None = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    orders, total = await admin_service.list_orders(db, status=status, page=page, limit=limit)
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [OrderResponse.model_validate(o) for o in orders],
        "total": total,
        "page": page,
        "pages": pages,
    }


@router.get("/orders/{order_id}")
async def get_order(
    order_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    order = await admin_service.get_order(db, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return OrderResponse.model_validate(order)


@router.put("/orders/{order_id}/status")
async def update_order_status(
    order_id: int,
    body: dict,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    new_status = body.get("status")
    if not new_status:
        raise HTTPException(status_code=400, detail="status is required")
    previous = await admin_service.get_order_status(db, order_id)
    try:
        order = await admin_service.update_order_status(db, order_id, new_status)
    except admin_service.OrderStatusChangeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not order:
        raise HTTPException(status_code=404, detail="Order not found or invalid status")
    if previous != order.status:
        await db.commit()
        try:
            await email_service.send_order_status_email(db, order.id, order.status.value)
        except Exception as exc:
            logger.exception("Order status email failed for order {}: {}", order.id, exc)
    return OrderResponse.model_validate(order)


@router.get("/users")
async def list_users(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    search: str | None = Query(None, max_length=100),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    users, total = await admin_service.list_users(db, page=page, limit=limit, search=search)
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [
            {
                "id": u.id, "email": u.email, "full_name": u.full_name,
                "phone": u.phone, "is_active": u.is_active, "is_admin": u.is_admin,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ],
        "total": total,
        "page": page,
        "pages": pages,
    }


@router.patch("/users/{user_id}")
async def update_user(
    user_id: int,
    body: dict,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot modify your own account")

    is_active = body.get("is_active")
    is_admin = body.get("is_admin")
    if is_active is None and is_admin is None:
        raise HTTPException(status_code=400, detail="Provide is_active and/or is_admin")
    for value in (is_active, is_admin):
        if value is not None and not isinstance(value, bool):
            raise HTTPException(status_code=400, detail="is_active and is_admin must be booleans")

    user = await admin_service.update_user(
        db, user_id, is_active=is_active, is_admin=is_admin
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "is_active": user.is_active,
        "is_admin": user.is_admin,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }
