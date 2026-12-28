import math
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import StoreSettings
from app.services import settings_service


@dataclass
class PaymentTerms:
    payment_discount: float
    total: float
    advance: float


def compute_payment_terms(
    store: StoreSettings, payment_method: str, discounted_subtotal: float, shipping: float,
) -> PaymentTerms:
    advance_required = payment_method == "cod" and store.cod_advance_enabled
    if payment_method == "cod":
        if not store.cod_enabled:
            raise ValueError("Cash on delivery is not available right now")
        percent = store.cod_advance_discount_percent if advance_required else 0.0
    else:
        percent = store.prepaid_discount_percent
    percent = min(max(float(percent or 0), 0.0), 100.0)
    payment_discount = round(discounted_subtotal * percent / 100, 2)
    total = round(max(discounted_subtotal - payment_discount, 0.0) + shipping, 2)

    advance = 0.0
    if advance_required and total > 0:
        threshold = max(float(store.cod_advance_threshold or 0), 0.0)
        if threshold > 0 and total > threshold:
            raw = max(float(store.cod_advance_above_amount or 0), 0.0)
        else:
            value = max(float(store.cod_advance_value or 0), 0.0)
            raw = value if store.cod_advance_type == "fixed" else total * value / 100
        advance = min(float(math.ceil(round(raw, 2))), total) if raw > 0 else 0.0
    return PaymentTerms(payment_discount=payment_discount, total=total, advance=advance)


async def payment_terms(
    db: AsyncSession, payment_method: str, discounted_subtotal: float, shipping: float,
) -> PaymentTerms:
    store = await settings_service.get_or_create_settings(db)
    return compute_payment_terms(store, payment_method, discounted_subtotal, shipping)


def online_amount_due(order) -> float:
    return order.advance_amount if order.payment_method == "cod" else order.total_amount


def refundable_online(order) -> float:
    return order.advance_paid_amount if order.payment_method == "cod" else order.total_amount
