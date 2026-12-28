import math
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_admin, require_staff_or_admin
from app.db.models import ReviewStatus, User
from app.db.session import get_db
from app.schemas.admin import (
    AdminReviewListResponse,
    CustomerDetail,
    CustomerUpdate,
    DashboardResponse,
    InventoryListResponse,
    InventoryValueResponse,
    MonthlyProfitResponse,
    NotificationReadRequest,
    ProductBulkAction,
    ProductBulkResult,
    ProductIdList,
    ReviewBulkAction,
    StockUpdate,
    StockUpdateResult,
)
from app.schemas.content import InvoiceTax
from app.schemas.newsletter import NewsletterListResponse
from app.schemas.order import (
    AdminOrderResponse,
    AdminOrderSummaryResponse,
    OrderFulfilRequest,
    OrderNoteRequest,
    OrderRefundRequest,
    OrderResponse,
    OrderStatusUpdate,
)
from app.services import (
    admin_customer_service,
    admin_notification_service,
    admin_order_service,
    admin_product_service,
    admin_review_service,
    admin_service,
    email_service,
    newsletter_service,
    reminder_service,
    report_service,
    settings_service,
    tax_service,
)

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
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    return await admin_service.get_counts(db)


@router.get("/search")
async def search(
    q: str = Query(..., min_length=1, max_length=100),
    user: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    results = await admin_service.search(db, q)
    if not user.is_admin:
        results["customers"] = []
    return results


@router.get("/notifications")
async def list_notifications(
    limit: int = Query(20, ge=1, le=50),
    _admin: User = Depends(require_staff_or_admin),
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
    _admin: User = Depends(require_staff_or_admin),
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
    archived: bool = Query(False),
) -> dict:
    return {
        "archived": archived,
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
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    orders, total = await admin_order_service.list_orders(db, page=page, limit=limit, **filters)
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [AdminOrderSummaryResponse.model_validate(o) for o in orders],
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
    _admin: User = Depends(require_staff_or_admin),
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
    admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if not admin.is_admin and body.status == "cancelled":
        raise HTTPException(status_code=403, detail="Only admins can cancel orders")
    previous = await admin_service.get_order_status(db, order_id)
    order = await _run_action(admin_order_service.update_status(db, order_id, body.status, _actor(admin)))
    if previous != order.status:
        await _send_status_email(db, order.id, order.status.value)
    return order


@router.post("/orders/{order_id}/fulfil", response_model=AdminOrderResponse)
async def fulfil_order(
    order_id: int,
    body: OrderFulfilRequest,
    admin: User = Depends(require_staff_or_admin),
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


@router.post("/orders/{order_id}/archive", response_model=AdminOrderResponse)
async def archive_order(
    order_id: int,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.set_archived(db, order_id, True, _actor(admin)))


@router.post("/orders/{order_id}/unarchive", response_model=AdminOrderResponse)
async def unarchive_order(
    order_id: int,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.set_archived(db, order_id, False, _actor(admin)))


@router.post("/orders/{order_id}/notes", response_model=AdminOrderResponse)
async def add_order_note(
    order_id: int,
    body: OrderNoteRequest,
    admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    return await _run_action(admin_order_service.add_note(db, order_id, body.note, _actor(admin)))


@router.get("/users")
async def list_users(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    search: str | None = Query(None, max_length=100),
    tag: str | None = Query(None, max_length=40),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    users, total, stats = await admin_customer_service.list_customers(
        db, page=page, limit=limit, search=search, tag=tag
    )
    pages = math.ceil(total / limit) if total else 0
    return {
        "items": [
            {
                "id": u.id, "email": u.email, "full_name": u.full_name,
                "phone": u.phone, "is_active": u.is_active, "is_admin": u.is_admin, "is_staff": u.is_staff,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "tags": u.tags or [],
                "orders_count": stats[u.id]["orders_count"],
                "total_spent": stats[u.id]["total_spent"],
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
    is_staff = body.get("is_staff")
    if is_active is None and is_admin is None and is_staff is None:
        raise HTTPException(status_code=400, detail="Provide is_active, is_admin and/or is_staff")
    for value in (is_active, is_admin, is_staff):
        if value is not None and not isinstance(value, bool):
            raise HTTPException(status_code=400, detail="is_active, is_admin and is_staff must be booleans")

    user = await admin_service.update_user(
        db, user_id, is_active=is_active, is_admin=is_admin, is_staff=is_staff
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
        "is_staff": user.is_staff,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


def _csv_response(content: str, name: str) -> Response:
    stamp = datetime.now(admin_order_service.IST).strftime("%Y%m%d-%H%M")
    return Response(
        content="\ufeff" + content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}-{stamp}.csv"'},
    )


@router.post("/products/bulk", response_model=ProductBulkResult)
async def bulk_update_products(
    body: ProductBulkAction,
    background_tasks: BackgroundTasks,
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if body.action == "delete":
        result, image_keys = await admin_product_service.bulk_delete(db, body.ids)
        background_tasks.add_task(admin_product_service.delete_image_files, image_keys)
        return result
    try:
        return await admin_product_service.bulk_update(
            db,
            body.ids,
            body.action,
            category_id=body.category_id,
            from_category_id=body.from_category_id,
            stock_delta=body.stock_delta,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/products/ids", response_model=ProductIdList)
async def matching_product_ids(
    search: str | None = Query(None, max_length=100),
    category_slug: str | None = Query(None, max_length=255),
    status: Literal["all", "active", "inactive"] = Query("all"),
    max_stock: int | None = Query(None, ge=0),
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    ids, total = await admin_product_service.matching_product_ids(
        db, search=search, category_slug=category_slug, status=status, max_stock=max_stock
    )
    return {"ids": ids, "total": total}


@router.get("/products/export")
async def export_products(
    search: str | None = Query(None, max_length=100),
    category_slug: str | None = Query(None, max_length=255),
    status: Literal["all", "active", "inactive"] = Query("all"),
    max_stock: int | None = Query(None, ge=0),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    content = await admin_product_service.export_products_csv(
        db, search=search, category_slug=category_slug, status=status, max_stock=max_stock
    )
    return _csv_response(content, "products")


@router.get("/reports/inventory-value", response_model=InventoryValueResponse)
async def get_inventory_value(
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    return await report_service.get_inventory_value(db)


@router.get("/reports/monthly-profit", response_model=MonthlyProfitResponse)
async def get_monthly_profit(
    months: int = Query(12, ge=1, le=36),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await report_service.get_monthly_profit(db, months)


@router.get("/inventory", response_model=InventoryListResponse)
async def list_inventory(
    search: str | None = Query(None, max_length=100),
    low_stock: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    threshold = await settings_service.low_stock_threshold(db)
    items, total = await admin_product_service.list_inventory(
        db, search=search, low_stock=low_stock, page=page, limit=limit, threshold=threshold
    )
    return {
        "items": items,
        "total": total,
        "page": page,
        "pages": math.ceil(total / limit) if total else 0,
        "low_stock_threshold": threshold,
    }


@router.patch("/inventory/{product_id}", response_model=StockUpdateResult)
async def update_stock(
    product_id: int,
    body: StockUpdate,
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        product = await admin_product_service.set_stock(db, product_id, body.quantity, body.variant_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return admin_product_service.inventory_row(product)


@router.get("/reviews", response_model=AdminReviewListResponse)
async def list_reviews(
    status: ReviewStatus | None = Query(None),
    search: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    items, total, counts = await admin_review_service.list_reviews(
        db, status=status, search=search, page=page, limit=limit
    )
    return {
        "items": [admin_review_service.to_admin_review(r) for r in items],
        "total": total,
        "page": page,
        "pages": math.ceil(total / limit) if total else 0,
        "counts": counts,
    }


REVIEW_ACTION_STATUS = {
    "approve": ReviewStatus.PUBLISHED,
    "reject": ReviewStatus.REJECTED,
    "pending": ReviewStatus.PENDING,
}


@router.post("/reviews/bulk")
async def bulk_update_reviews(
    body: ReviewBulkAction,
    _admin: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    if body.action == "delete":
        count = await admin_review_service.delete_reviews(db, body.ids)
    else:
        count = await admin_review_service.set_status(db, body.ids, REVIEW_ACTION_STATUS[body.action])
    return {"updated": count}


@router.get("/customers/tags")
async def list_customer_tags(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return {"tags": await admin_customer_service.list_tags(db)}


@router.get("/customers/export")
async def export_customers(
    search: str | None = Query(None, max_length=100),
    tag: str | None = Query(None, max_length=40),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    content = await admin_customer_service.export_customers_csv(db, search=search, tag=tag)
    return _csv_response(content, "customers")


def _customer_detail(user: User, orders: list, stats: dict) -> dict:
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "phone": user.phone,
        "is_active": user.is_active,
        "is_admin": user.is_admin,
        "is_staff": user.is_staff,
        "created_at": user.created_at,
        "admin_note": user.admin_note,
        "tags": user.tags or [],
        **stats,
        "addresses": user.addresses,
        "orders": [
            {
                "id": o.id,
                "status": o.status.value,
                "payment_status": o.payment_status.value,
                "payment_method": o.payment_method,
                "total_amount": o.total_amount,
                "item_count": sum(i.quantity for i in o.items),
                "created_at": o.created_at,
            }
            for o in orders
        ],
    }


@router.get("/customers/{user_id}", response_model=CustomerDetail)
async def get_customer(
    user_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    found = await admin_customer_service.get_customer(db, user_id)
    if not found:
        raise HTTPException(status_code=404, detail="Customer not found")
    return _customer_detail(*found)


@router.patch("/customers/{user_id}", response_model=CustomerDetail)
async def update_customer(
    user_id: int,
    body: CustomerUpdate,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        user = await admin_customer_service.update_customer(db, user_id, admin_note=body.admin_note, tags=body.tags)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not user:
        raise HTTPException(status_code=404, detail="Customer not found")
    found = await admin_customer_service.get_customer(db, user_id)
    return _customer_detail(*found)


@router.post("/abandoned-checkouts/{order_id}/remind", response_model=OrderResponse)
async def send_abandoned_reminder(
    order_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        order = await reminder_service.send_order_reminder(db, order_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return await admin_order_service.get_order(db, order_id)


@router.get("/newsletter", response_model=NewsletterListResponse)
async def list_newsletter_subscribers(
    search: str | None = Query(None, max_length=100),
    status: Literal["all", "subscribed", "unsubscribed"] = Query("subscribed"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    items, total, active = await newsletter_service.list_subscribers(
        db, search=search, status=status, page=page, limit=limit
    )
    return {
        "items": items,
        "total": total,
        "page": page,
        "pages": math.ceil(total / limit) if total else 0,
        "active_total": active,
    }


@router.get("/newsletter/export")
async def export_newsletter_subscribers(
    search: str | None = Query(None, max_length=100),
    status: Literal["all", "subscribed", "unsubscribed"] = Query("subscribed"),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return _csv_response(await newsletter_service.export_csv(db, search=search, status=status), "newsletter")


@router.get("/orders/{order_id}/invoice-tax", response_model=InvoiceTax)
async def get_invoice_tax(
    order_id: int,
    _staff: User = Depends(require_staff_or_admin),
    db: AsyncSession = Depends(get_db),
):
    order = await admin_order_service.get_order(db, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    store = await settings_service.get_or_create_settings(db)
    return await tax_service.invoice_tax(db, store, order)
