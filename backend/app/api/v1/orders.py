import math

from fastapi import APIRouter, Depends, HTTPException, Query
from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import CheckoutUser, get_checkout_user
from app.db.session import get_db
from app.schemas.order import CheckoutRequest, CheckoutResponse, DirectCheckoutRequest, OrderListResponse, OrderResponse
from app.services import (
    address_service,
    admin_notification_service,
    delivery_area_service,
    email_service,
    order_service,
    settings_service,
    stock_alert_service,
    whatsapp_service,
)

router = APIRouter(prefix="/orders", tags=["orders"])


async def _send_cod_order_notifications(db: AsyncSession, order_id: int) -> None:
    try:
        await admin_notification_service.notify_new_order(db, order_id)
    except Exception as exc:
        logger.exception("Admin notification failed for order {}: {}", order_id, exc)
    try:
        await whatsapp_service.send_new_order_notification(db, order_id)
    except Exception as exc:
        logger.exception("COD WhatsApp notification failed for order {}: {}", order_id, exc)
    try:
        await email_service.send_order_emails(db, order_id)
    except Exception as exc:
        logger.exception("COD order email failed for order {}: {}", order_id, exc)
    try:
        await stock_alert_service.send_for_order(db, order_id)
    except Exception as exc:
        logger.exception("Low stock alert failed for order {}: {}", order_id, exc)


async def _buyer_details(db: AsyncSession, checkout_user: CheckoutUser, address_id: int) -> tuple[str, str]:
    user = checkout_user.user
    if not checkout_user.is_guest:
        return user.full_name, user.phone or ""
    address = await address_service.get_address(db, address_id, user.id)
    if not address or address.id <= checkout_user.address_floor:
        raise HTTPException(status_code=400, detail="Address not found")
    return address.full_name, address.phone


async def _ensure_deliverable(db: AsyncSession, checkout_user: CheckoutUser, address_id: int) -> None:
    address = await address_service.get_address(db, address_id, checkout_user.user.id)
    if not address:
        raise HTTPException(status_code=400, detail="Address not found")
    store = await settings_service.get_or_create_settings(db)
    region = delivery_area_service.blocked_region(address.state, address.pincode, store.blocked_states)
    if region:
        raise HTTPException(status_code=400, detail=delivery_area_service.not_available_message(region))


@router.post("/checkout", response_model=CheckoutResponse, status_code=201)
async def checkout(
    body: CheckoutRequest,
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    full_name, phone = await _buyer_details(db, checkout_user, body.address_id)
    await _ensure_deliverable(db, checkout_user, body.address_id)
    try:
        policy_required = await settings_service.ensure_return_policy_accepted(db, body.accepted_return_policy)
        order, razorpay_data = await order_service.checkout(
            db,
            user_id=checkout_user.user.id,
            address_id=body.address_id,
            cart_id=body.cart_id,
            email=checkout_user.user.email,
            full_name=full_name,
            phone=phone,
            payment_method=body.payment_method,
            coupon_code=body.coupon_code,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    order_service.apply_checkout_details(order, body.details)
    if policy_required:
        settings_service.record_return_policy_acceptance(db, order.id)
    if body.payment_method == "cod" and order.advance_amount <= 0:
        await db.commit()
        await _send_cod_order_notifications(db, order.id)
    return CheckoutResponse(order_id=order.id, razorpay_order_data=razorpay_data)


@router.post("/direct-checkout", response_model=CheckoutResponse, status_code=201)
async def direct_checkout(
    body: DirectCheckoutRequest,
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    full_name, phone = await _buyer_details(db, checkout_user, body.address_id)
    await _ensure_deliverable(db, checkout_user, body.address_id)
    try:
        policy_required = await settings_service.ensure_return_policy_accepted(db, body.accepted_return_policy)
        order, razorpay_data = await order_service.direct_checkout(
            db,
            user_id=checkout_user.user.id,
            address_id=body.address_id,
            items=body.items,
            email=checkout_user.user.email,
            full_name=full_name,
            phone=phone,
            payment_method=body.payment_method,
            coupon_code=body.coupon_code,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    order_service.apply_checkout_details(order, body.details)
    if policy_required:
        settings_service.record_return_policy_acceptance(db, order.id)
    if body.payment_method == "cod" and order.advance_amount <= 0:
        await db.commit()
        await _send_cod_order_notifications(db, order.id)
    return CheckoutResponse(order_id=order.id, razorpay_order_data=razorpay_data)


@router.get("", response_model=OrderListResponse)
async def list_orders(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    orders, total = await order_service.list_orders(
        db, checkout_user.user.id, page, limit, min_order_id=checkout_user.order_floor,
    )
    pages = math.ceil(total / limit) if total else 0
    return OrderListResponse(
        items=[OrderResponse.model_validate(o) for o in orders],
        total=total, page=page, pages=pages,
    )


@router.get("/{order_id}", response_model=OrderResponse)
async def get_order(
    order_id: int,
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    order = await order_service.get_order(db, order_id, checkout_user.user.id)
    if not order or (checkout_user.is_guest and order.id <= checkout_user.order_floor):
        raise HTTPException(status_code=404, detail="Order not found")
    return OrderResponse.model_validate(order)
