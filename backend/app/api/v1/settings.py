from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_admin
from app.db.session import get_db
from app.schemas.settings import (
    LowStockAlertStatus,
    LowStockAlertTestResult,
    PublicDeliveryAreas,
    PublicIntegrations,
    PublicPaymentOptions,
    PublicReturnPolicy,
    StoreSettingsOut,
    StoreSettingsUpdate,
)
from app.services import settings_service, stock_alert_service

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=StoreSettingsOut)
async def get_settings(
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_admin),
):
    return await settings_service.get_or_create_settings(db)


@router.patch("", response_model=StoreSettingsOut)
async def update_settings(
    body: StoreSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_admin),
):
    row = await settings_service.get_or_create_settings(db)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(row, field, value)
    await db.flush()
    await db.refresh(row)
    return row


@router.get("/low-stock-alerts/status", response_model=LowStockAlertStatus)
async def low_stock_alert_status(
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_admin),
):
    return await stock_alert_service.status(db)


@router.post("/low-stock-alerts/test", response_model=LowStockAlertTestResult)
async def send_test_low_stock_alert(
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_admin),
):
    return await stock_alert_service.send_test(db)


@router.get("/public/integrations", response_model=PublicIntegrations)
async def get_public_integrations(db: AsyncSession = Depends(get_db)):
    return await settings_service.get_or_create_settings(db)


@router.get("/public/return-policy", response_model=PublicReturnPolicy)
async def get_public_return_policy(db: AsyncSession = Depends(get_db)):
    row = await settings_service.get_or_create_settings(db)
    return PublicReturnPolicy(
        enabled=row.return_policy_enabled and bool(row.return_policy_text.strip()),
        text=row.return_policy_text,
        support_email=row.support_email,
        support_phone=row.support_phone,
    )


@router.get("/public/payment-options", response_model=PublicPaymentOptions)
async def get_public_payment_options(db: AsyncSession = Depends(get_db)):
    row = await settings_service.get_or_create_settings(db)
    return PublicPaymentOptions(
        cod_enabled=row.cod_enabled,
        cod_advance_enabled=row.cod_enabled and row.cod_advance_enabled,
        cod_advance_type=row.cod_advance_type,
        cod_advance_value=row.cod_advance_value,
        cod_advance_threshold=row.cod_advance_threshold,
        cod_advance_above_amount=row.cod_advance_above_amount,
        cod_advance_discount_percent=row.cod_advance_discount_percent,
        prepaid_discount_percent=row.prepaid_discount_percent,
    )


@router.get("/public/delivery-areas", response_model=PublicDeliveryAreas)
async def get_public_delivery_areas(db: AsyncSession = Depends(get_db)):
    row = await settings_service.get_or_create_settings(db)
    return PublicDeliveryAreas(blocked_states=row.blocked_states or [])
