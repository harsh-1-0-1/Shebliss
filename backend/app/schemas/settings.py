import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.services.delivery_area_service import INDIAN_STATES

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
    cod_advance_enabled: bool = False
    cod_advance_type: str = "percent"
    cod_advance_value: float = 10.0
    cod_advance_threshold: float = 500.0
    cod_advance_above_amount: float = 100.0
    cod_advance_discount_percent: float = 0.0
    prepaid_discount_percent: float = 0.0
    free_shipping_threshold: int
    flat_shipping_rate: int
    notify_new_order: bool
    notify_low_stock: bool
    low_stock_threshold: int = 0
    low_stock_email_enabled: bool = True
    low_stock_whatsapp_enabled: bool = True
    low_stock_alert_email: str = ""
    low_stock_alert_whatsapp: str = ""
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
    return_policy_enabled: bool = True
    return_policy_text: str = ""
    blocked_states: list[str] = []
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
    cod_advance_enabled: bool | None = None
    cod_advance_type: Literal["percent", "fixed"] | None = None
    cod_advance_value: float | None = Field(None, ge=0, le=100000)
    cod_advance_threshold: float | None = Field(None, ge=0, le=1000000)
    cod_advance_above_amount: float | None = Field(None, ge=0, le=100000)
    cod_advance_discount_percent: float | None = Field(None, ge=0, le=50)
    prepaid_discount_percent: float | None = Field(None, ge=0, le=50)
    free_shipping_threshold: int | None = Field(None, ge=0)
    flat_shipping_rate: int | None = Field(None, ge=0)
    notify_new_order: bool | None = None
    notify_low_stock: bool | None = None
    low_stock_threshold: int | None = Field(None, ge=0, le=1000)
    low_stock_email_enabled: bool | None = None
    low_stock_whatsapp_enabled: bool | None = None
    low_stock_alert_email: str | None = Field(None, max_length=500)
    low_stock_alert_whatsapp: str | None = Field(None, max_length=50)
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
    return_policy_enabled: bool | None = None
    return_policy_text: str | None = Field(None, max_length=10000)
    blocked_states: list[str] | None = Field(None, max_length=40)

    @field_validator("low_stock_alert_email")
    @classmethod
    def _alert_emails(cls, value: str | None) -> str | None:
        if value is None:
            return None
        emails = [e.strip() for e in value.replace(";", ",").split(",") if e.strip()]
        for email in emails:
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                raise ValueError(f"Not a valid email: {email}")
        return ", ".join(emails)

    @field_validator("low_stock_alert_whatsapp")
    @classmethod
    def _alert_whatsapp(cls, value: str | None) -> str | None:
        if value is None:
            return None
        digits = re.sub(r"\D", "", value)
        if not digits:
            return ""
        if len(digits) == 10:
            digits = "91" + digits
        if not 11 <= len(digits) <= 15:
            raise ValueError("Enter the WhatsApp number with country code, e.g. 919876543210")
        return digits

    @field_validator("blocked_states")
    @classmethod
    def _known_states(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        unknown = [s for s in value if s not in INDIAN_STATES]
        if unknown:
            raise ValueError(f"Unknown state: {unknown[0]}")
        return [s for s in INDIAN_STATES if s in set(value)]
    meta_title: str | None = Field(None, max_length=255)
    meta_description: str | None = None
    primary_color: str | None = Field(None, max_length=20)
    accent_color: str | None = Field(None, max_length=20)


class LowStockAlertStatus(BaseModel):
    threshold: int
    enabled: bool
    email_ready: bool
    email_recipients: list[str]
    email_note: str
    whatsapp_ready: bool
    whatsapp_recipient: str
    whatsapp_template: str
    whatsapp_note: str


class LowStockAlertTestResult(BaseModel):
    email: str
    whatsapp: str


class PublicIntegrations(BaseModel):
    ga4_measurement_id: str = ""
    gtm_container_id: str = ""
    meta_pixel_id: str = ""
    search_console_verification: str = ""

    model_config = {"from_attributes": True}


class PublicReturnPolicy(BaseModel):
    enabled: bool
    text: str
    support_email: str = ""
    support_phone: str = ""


class PublicPaymentOptions(BaseModel):
    cod_enabled: bool
    cod_advance_enabled: bool
    cod_advance_type: str
    cod_advance_value: float
    cod_advance_threshold: float
    cod_advance_above_amount: float
    cod_advance_discount_percent: float
    prepaid_discount_percent: float


class PublicDeliveryAreas(BaseModel):
    blocked_states: list[str]
