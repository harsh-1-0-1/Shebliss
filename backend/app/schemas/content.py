from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class PageBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    slug: str | None = Field(None, max_length=255)
    body: str = Field("", max_length=200000)
    is_published: bool = False
    seo_title: str | None = Field(None, max_length=255)
    seo_description: str | None = Field(None, max_length=500)


class PageUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=255)
    slug: str | None = Field(None, max_length=255)
    body: str | None = Field(None, max_length=200000)
    is_published: bool | None = None
    seo_title: str | None = Field(None, max_length=255)
    seo_description: str | None = Field(None, max_length=500)


class PageOut(BaseModel):
    id: int
    title: str
    slug: str
    body: str
    is_published: bool
    seo_title: str | None
    seo_description: str | None
    created_at: datetime | None
    updated_at: datetime | None

    model_config = {"from_attributes": True}


class PageLink(BaseModel):
    title: str
    slug: str

    model_config = {"from_attributes": True}


LinkType = Literal["category", "page", "product", "url"]


class MenuChildIn(BaseModel):
    label: str = Field(..., min_length=1, max_length=120)
    link_type: LinkType
    target_id: int | None = None
    url: str | None = Field(None, max_length=500)

    model_config = {"extra": "forbid"}


class MenuItemIn(MenuChildIn):
    children: list[MenuChildIn] = Field(default_factory=list, max_length=50)


class MenuReplace(BaseModel):
    items: list[MenuItemIn] = Field(..., max_length=50)


class MenuItemAdmin(BaseModel):
    id: int
    label: str
    link_type: str
    target_id: int | None
    url: str | None
    children: list["MenuItemAdmin"] = []


class MenuLink(BaseModel):
    label: str
    href: str
    children: list["MenuLink"] = []


class MediaItem(BaseModel):
    key: str
    url: str | None
    filename: str | None
    used_by: list[str]
    uploaded_in_library: bool
    can_delete: bool
    created_at: datetime | None


class MediaListResponse(BaseModel):
    items: list[MediaItem]
    total: int
    page: int
    pages: int


class InvoiceTaxLine(BaseModel):
    order_item_id: int
    description: str
    hsn: str | None
    quantity: int
    rate: float
    taxable_value: float
    tax: float
    cgst: float
    sgst: float
    igst: float


class InvoiceTax(BaseModel):
    gstin: str | None
    legal_name: str
    address: str
    state: str | None
    prices_include_gst: bool
    supply_type: Literal["intra_state", "inter_state"]
    lines: list[InvoiceTaxLine]
    taxable_value: float
    cgst: float
    sgst: float
    igst: float
    total_tax: float
    tax_collected_in_total: bool
