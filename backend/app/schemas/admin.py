from datetime import date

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
    id: int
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
