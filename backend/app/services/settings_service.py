from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import OrderEvent, StoreSettings

SETTINGS_ID = 1
LOW_STOCK_THRESHOLD = 5


async def get_or_create_settings(db: AsyncSession) -> StoreSettings:
    row = await db.get(StoreSettings, SETTINGS_ID)
    if row is None:
        row = StoreSettings(id=SETTINGS_ID)
        db.add(row)
        await db.flush()
        await db.refresh(row)
    return row


async def low_stock_threshold(db: AsyncSession) -> int:
    row = await get_or_create_settings(db)
    return row.low_stock_threshold if row.low_stock_threshold is not None else LOW_STOCK_THRESHOLD


async def ensure_return_policy_accepted(db: AsyncSession, accepted: bool) -> bool:
    row = await get_or_create_settings(db)
    required = row.return_policy_enabled and bool(row.return_policy_text.strip())
    if required and not accepted:
        raise ValueError("Please read and accept the return policy to place your order")
    return required


def record_return_policy_acceptance(db: AsyncSession, order_id: int) -> None:
    db.add(OrderEvent(
        order_id=order_id,
        kind="return_policy_accepted",
        message="Customer accepted the return policy at checkout",
    ))
