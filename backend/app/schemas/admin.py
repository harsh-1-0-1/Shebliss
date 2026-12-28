from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class NotificationReadRequest(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=200)


class DashboardMetric(BaseModel):
    value: float
    previous: float
    change_pct: float | None


class DashboardMetrics(BaseModel):
    revenue: DashboardMetric
    orders: DashboardMetric
    average_order_value: DashboardMetric
    items_sold: DashboardMetric
    new_customers: DashboardMetric


class DashboardDay(BaseModel):
    date: date
    revenue: float
    orders: int


class DashboardTopProduct(BaseModel):
    id: int | None
    name: str
    image: str | None
    quantity: int
    revenue: float


class DashboardResponse(BaseModel):
    range: str
    date_from: date
    date_to: date
    previous_from: date
    previous_to: date
    metrics: DashboardMetrics
    series: list[DashboardDay]
    top_products: list[DashboardTopProduct]


class ProductBulkAction(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["hide", "restore", "delete", "set_category", "add_category", "remove_category", "adjust_stock"]
    category_id: int | None = None
    from_category_id: int | None = None
    stock_delta: int | None = Field(default=None, ge=-100000, le=100000)


class ProductIdList(BaseModel):
    ids: list[int]
    total: int


class ProductBulkResult(BaseModel):
    updated: list[int]
    skipped: list[int]
    not_found: list[int]


class InventoryVariant(BaseModel):
    key: str
    label: str
    stock: int


class InventoryItem(BaseModel):
    id: int
    name: str
    slug: str
    category: str | None
    image: str | None
    is_active: bool
    stock_qty: int
    variants: list[InventoryVariant]


class InventoryListResponse(BaseModel):
    items: list[InventoryItem]
    total: int
    page: int
    pages: int
    low_stock_threshold: int


class StockUpdate(BaseModel):
    quantity: int = Field(ge=0, le=1000000)
    variant_key: str | None = Field(default=None, max_length=500)


class StockUpdateResult(BaseModel):
    id: int
    stock_qty: int
    variants: list[InventoryVariant]


class MissingCostItem(BaseModel):
    id: int
    name: str
    units: int


class InventoryValueResponse(BaseModel):
    units: int
    products_in_stock: int
    hidden_units: int
    cost_value: float
    retail_value: float
    potential_profit: float
    missing_cost_products: int
    missing_cost_units: int
    missing_cost_retail_value: float
    missing_cost_items: list[MissingCostItem]
    product_count: int
    hidden_products: int
    catalog_price_total: float
    catalog_cost_total: float
    catalog_costed_price_total: float
    catalog_missing_cost: int


class MonthlyProfitRow(BaseModel):
    month: str
    orders: int
    items: int
    order_total: float
    shipping: float
    refunds: float
    net_sales: float
    cost_of_goods: float
    profit: float
    margin_pct: float | None
    costed_sales: float
    items_missing_cost: int
    refunded_orders: int


class MonthlyProfitResponse(BaseModel):
    months: list[MonthlyProfitRow]
    totals: MonthlyProfitRow


class AdminReview(BaseModel):
    id: int
    product_id: int
    product_name: str
    product_slug: str
    user_id: int | None
    author_name: str
    author_email: str | None
    rating: int
    title: str | None
    body: str | None
    status: str
    is_verified_purchase: bool
    reported_count: int
    created_at: datetime


class AdminReviewListResponse(BaseModel):
    items: list[AdminReview]
    total: int
    page: int
    pages: int
    counts: dict[str, int]


class ReviewBulkAction(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["approve", "reject", "pending", "delete"]


class CustomerUpdate(BaseModel):
    admin_note: str | None = Field(default=None, max_length=5000)
    tags: list[str] | None = Field(default=None, max_length=50)


class CustomerAddress(BaseModel):
    id: int
    full_name: str
    phone: str | None = None
    line1: str | None = None
    line2: str | None = None
    landmark: str | None = None
    city: str | None = None
    state: str | None = None
    pincode: str | None = None
    alt_phone: str | None = None
    address_type: str | None = None
    is_default: bool = False

    model_config = {"from_attributes": True}


class CustomerOrderSummary(BaseModel):
    id: int
    status: str
    payment_status: str
    payment_method: str
    total_amount: float
    item_count: int
    created_at: datetime


class CustomerDetail(BaseModel):
    id: int
    full_name: str
    email: str
    phone: str | None
    is_active: bool
    is_admin: bool
    is_staff: bool = False
    created_at: datetime | None
    admin_note: str | None
    tags: list[str]
    orders_count: int
    total_spent: float
    last_order_at: datetime | None
    addresses: list[CustomerAddress]
    orders: list[CustomerOrderSummary]
