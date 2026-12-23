from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_optional_checkout_user, require_admin
from app.db.models import Coupon, User
from app.db.session import get_db
from app.schemas.coupon import (
    CouponBase,
    CouponCreate,
    CouponOut,
    CouponUpdate,
    CouponValidateRequest,
    CouponValidateResponse,
    DiscountQuoteRequest,
    DiscountQuoteResponse,
)
from app.services import coupon_service, shipping_service

public_router = APIRouter(prefix="/coupons", tags=["coupons"])
admin_router = APIRouter(prefix="/admin/coupons", tags=["admin-coupons"])


def _out(coupon: Coupon) -> CouponOut:
    out = CouponOut.model_validate(coupon)
    out.status = coupon_service.coupon_status(coupon)
    return out


def _validation_detail(exc: ValidationError) -> str:
    return "; ".join(e["msg"].removeprefix("Value error, ") for e in exc.errors())


@public_router.post("/validate", response_model=CouponValidateResponse)
async def validate_coupon(
    body: CouponValidateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint: check a coupon code against a cart subtotal (no redemption)."""
    try:
        _, discount = await coupon_service.validate_coupon(db, body.code, body.subtotal)
    except ValueError as exc:
        return CouponValidateResponse(valid=False, code=body.code, discount=0, message=str(exc))
    return CouponValidateResponse(
        valid=True, code=body.code.upper(), discount=discount, message="Coupon applied"
    )


@public_router.post("/quote", response_model=DiscountQuoteResponse)
async def quote(
    body: DiscountQuoteRequest,
    user: User | None = Depends(get_optional_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    lines = await coupon_service.lines_from_items(db, body.items)
    user_id = user.id if user else None
    code_error = None
    try:
        outcome = await coupon_service.evaluate(db, lines, coupon_code=body.coupon_code, user_id=user_id)
    except ValueError as exc:
        code_error = str(exc)
        outcome = await coupon_service.evaluate(db, lines, user_id=user_id)
    discount_total = outcome.discount_total
    discounted = round(max(outcome.subtotal - discount_total, 0.0), 2)
    shipping, threshold = await shipping_service.shipping_for(db, discounted, outcome.free_shipping)
    return DiscountQuoteResponse(
        subtotal=outcome.subtotal,
        discounts=coupon_service.outcome_lines(outcome),
        discount_total=discount_total,
        free_shipping=outcome.free_shipping,
        shipping=shipping,
        free_shipping_threshold=threshold,
        total=round(discounted + shipping, 2),
        code_applied=any(not d.automatic for d in outcome.applied),
        code_error=code_error,
        message=outcome.message,
    )


@admin_router.get("", response_model=list[CouponOut])
async def admin_list_coupons(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return [_out(c) for c in await coupon_service.list_coupons(db)]


@admin_router.post("", response_model=CouponOut, status_code=201)
async def admin_create_coupon(
    body: CouponCreate,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        return _out(await coupon_service.create_coupon(db, body.model_dump()))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not create coupon: {exc}")


@admin_router.put("/{coupon_id}", response_model=CouponOut)
async def admin_update_coupon(
    coupon_id: int,
    body: CouponUpdate,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.get(Coupon, coupon_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Coupon not found")
    current = {name: getattr(existing, name) for name in CouponBase.model_fields}
    current["discount_type"] = existing.discount_type.value
    try:
        merged = CouponBase.model_validate({**current, **body.model_dump(exclude_unset=True)})
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=_validation_detail(exc)) from exc
    coupon = await coupon_service.update_coupon(db, coupon_id, merged.model_dump())
    return _out(coupon)


@admin_router.delete("/{coupon_id}")
async def admin_delete_coupon(
    coupon_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    deleted = await coupon_service.delete_coupon(db, coupon_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Coupon not found")
    return {"ok": True}


@admin_router.patch("/{coupon_id}/toggle", response_model=CouponOut)
async def admin_toggle_coupon(
    coupon_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    coupon = await coupon_service.toggle_coupon(db, coupon_id)
    if not coupon:
        raise HTTPException(status_code=404, detail="Coupon not found")
    return _out(coupon)
