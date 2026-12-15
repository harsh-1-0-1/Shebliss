import math
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_admin
from app.db.models import User
from app.db.session import get_db
from app.schemas.admin import DashboardResponse, NotificationReadRequest
from app.schemas.order import (
    AdminOrderResponse,
    OrderFulfilRequest,
    OrderNoteRequest,
    OrderRefundRequest,
    OrderResponse,
    OrderStatusUpdate,
)
from app.services import admin_notification_service, admin_order_service, admin_service, email_service

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/stats")
async def get_stats(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await admin_service.get_stats(db)


@router.get("/dashboard", response_model=DashboardResponse)
async def get_dashboard(
    range_key: Literal["today", "7d", "30d", "90d", "custom"] = Query("30d", alias="range"),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        start, end = admin_service.resolve_dashboard_range(range_key, date_from, date_to)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"range": range_key, **await admin_service.get_dashboard(db, start, end)}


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


def _actor(admin: User) -> str:
    return admin.full_name or admin.email


def _order_filters(
    status: str | None = Query(None),
    search: str | None = Query(None, max_length=100),
    payment_status: str | None = Query(None),
    payment_method: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
) -> dict:
    return {
        "status": status,
        "search": search,
        "payment_status": payment_status,
        "payment_method": payment_method,
        "date_from": date_from,
        "date_to": date_to,
    }


@router.get("/orders")
async def list_orders(
    filters: dict = Depends(_order_filters),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    orders, total = await admin_order_service.list_orders(db, page=page, limit=limit, **filters)
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [OrderResponse.model_validate(o) for o in orders],
        "total": total,
        "page": page,
        "pages": pages,
    }


@router.get("/orders/export")
async def export_orders(
    filters: dict = Depends(_order_filters),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    content = await admin_order_service.export_orders_csv(db, **filters)
    stamp = datetime.now(admin_order_service.IST).strftime("%Y%m%d-%H%M")
    return Response(
        content="\ufeff" + content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="orders-{stamp}.csv"'},
    )


@router.get("/abandoned-checkouts")
async def list_abandoned_checkouts(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    orders, total = await admin_order_service.list_abandoned_checkouts(db, page=page, limit=limit)
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [OrderResponse.model_validate(o) for o in orders],
        "total": total,
        "page": page,
        "pages": pages,
    }


@router.get("/orders/{order_id}", response_model=AdminOrderResponse)
async def get_order(
    order_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    order = await admin_order_service.get_order(db, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return order


async def _send_status_email(db: AsyncSession, order_id: int, status: str) -> None:
    await db.commit()
    try:
        await email_service.send_order_status_email(db, order_id, status)
    except Exception as exc:
        logger.exception("Order status email failed for order {}: {}", order_id, exc)


async def _run_action(coro):
    try:
        order = await coro
    except admin_order_service.OrderActionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return order


@router.put("/orders/{order_id}/status", response_model=AdminOrderResponse)
async def update_order_status(
    order_id: int,
    body: OrderStatusUpdate,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    previous = await admin_service.get_order_status(db, order_id)
    order = await _run_action(admin_order_service.update_status(db, order_id, body.status, _actor(admin)))
    if previous != order.status:
        await _send_status_email(db, order.id, order.status.value)
    return order


@router.post("/orders/{order_id}/fulfil", response_model=AdminOrderResponse)
async def fulfil_order(
    order_id: int,
    body: OrderFulfilRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    previous = await admin_service.get_order_status(db, order_id)
    order = await _run_action(
        admin_order_service.fulfil(
            db,
            order_id,
            courier=body.courier,
            tracking_number=body.tracking_number,
            tracking_url=body.tracking_url,
            actor=_actor(admin),
        )
    )
    if previous != order.status:
        await _send_status_email(db, order.id, order.status.value)
    return order


@router.post("/orders/{order_id}/mark-paid", response_model=AdminOrderResponse)
async def mark_order_paid(
    order_id: int,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.mark_cod_paid(db, order_id, _actor(admin)))


@router.post("/orders/{order_id}/refund", response_model=AdminOrderResponse)
async def refund_order(
    order_id: int,
    body: OrderRefundRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.refund(db, order_id, body.amount, body.reason, _actor(admin)))


@router.post("/orders/{order_id}/notes", response_model=AdminOrderResponse)
async def add_order_note(
    order_id: int,
    body: OrderNoteRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.add_note(db, order_id, body.note, _actor(admin)))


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
