from datetime import datetime

from pydantic import BaseModel, Field

GSTIN_PATTERN = r"^$|^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"
GA4_PATTERN = r"^$|^G-[A-Z0-9]{4,20}$"
GTM_PATTERN = r"^$|^GTM-[A-Z0-9]{4,12}$"
PIXEL_PATTERN = r"^$|^[0-9]{5,20}$"
SEARCH_CONSOLE_PATTERN = r"^$|^[A-Za-z0-9_-]{10,100}$"


class StoreSettingsOut(BaseModel):
    id: int
    store_name: str
    support_email: str
    support_phone: str
    warehouse_address: str
    cod_enabled: bool
    free_shipping_threshold: int
    flat_shipping_rate: int
    notify_new_order: bool
    notify_low_stock: bool
    abandoned_cart_reminders_enabled: bool = False
    abandoned_cart_delay_hours: int = 4
    gstin: str = ""
    business_legal_name: str = ""
    business_address: str = ""
    business_state: str = ""
    prices_include_gst: bool = True
    default_gst_rate: float = 18.0
    ga4_measurement_id: str = ""
    gtm_container_id: str = ""
    meta_pixel_id: str = ""
    search_console_verification: str = ""
    meta_title: str
    meta_description: str
    primary_color: str
    accent_color: str
    updated_at: datetime

    model_config = {"from_attributes": True}


class StoreSettingsUpdate(BaseModel):
    store_name: str | None = Field(None, max_length=255)
    support_email: str | None = Field(None, max_length=255)
    support_phone: str | None = Field(None, max_length=50)
    warehouse_address: str | None = None
    cod_enabled: bool | None = None
    free_shipping_threshold: int | None = Field(None, ge=0)
    flat_shipping_rate: int | None = Field(None, ge=0)
    notify_new_order: bool | None = None
    notify_low_stock: bool | None = None
    abandoned_cart_reminders_enabled: bool | None = None
    abandoned_cart_delay_hours: int | None = Field(None, ge=1, le=168)
    gstin: str | None = Field(None, pattern=GSTIN_PATTERN)
    business_legal_name: str | None = Field(None, max_length=255)
    business_address: str | None = Field(None, max_length=2000)
    business_state: str | None = Field(None, max_length=100)
    prices_include_gst: bool | None = None
    default_gst_rate: float | None = Field(None, ge=0, le=28)
    ga4_measurement_id: str | None = Field(None, pattern=GA4_PATTERN)
    gtm_container_id: str | None = Field(None, pattern=GTM_PATTERN)
    meta_pixel_id: str | None = Field(None, pattern=PIXEL_PATTERN)
    search_console_verification: str | None = Field(None, pattern=SEARCH_CONSOLE_PATTERN)
    meta_title: str | None = Field(None, max_length=255)
    meta_description: str | None = None
    primary_color: str | None = Field(None, max_length=20)
    accent_color: str | None = Field(None, max_length=20)


class PublicIntegrations(BaseModel):
    ga4_measurement_id: str = ""
    gtm_container_id: str = ""
    meta_pixel_id: str = ""
    search_console_verification: str = ""

    model_config = {"from_attributes": True}
