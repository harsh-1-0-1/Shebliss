from sqlalchemy.ext.asyncio import AsyncSession

from app.services import settings_service


async def shipping_for(db: AsyncSession, discounted_subtotal: float, free_shipping: bool = False) -> tuple[float, int]:
    store = await settings_service.get_or_create_settings(db)
    threshold = int(store.free_shipping_threshold or 0)
    if free_shipping or discounted_subtotal <= 0 or discounted_subtotal >= threshold:
        return 0.0, threshold
    return float(store.flat_shipping_rate or 0), threshold
