from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import StoreSettings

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
