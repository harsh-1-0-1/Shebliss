from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, computed_field, field_serializer

GSTIN_PATTERN = r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"


class CheckoutDetails(BaseModel):
    is_gift: bool = False
    gift_message: str | None = Field(default=None, max_length=300)
    hide_prices: bool = False
    delivery_instructions: str | None = Field(default=None, max_length=300)
    gstin: str | None = Field(default=None, pattern=GSTIN_PATTERN)
    business_name: str | None = Field(default=None, max_length=255)
    whatsapp_updates: bool = True


class CheckoutRequest(BaseModel):
    address_id: int
    cart_id: int
    payment_method: Literal["razorpay", "cod"] = "razorpay"
    coupon_code: str | None = None
    accepted_return_policy: bool = False
    details: CheckoutDetails | None = None


class DirectCheckoutItem(BaseModel):
    product_id: int
    quantity: int
    selected_options: list[str] | dict[str, str] | None = None


class DirectCheckoutRequest(BaseModel):
    address_id: int
    items: list[DirectCheckoutItem]
    payment_method: Literal["razorpay", "cod"] = "razorpay"
    coupon_code: str | None = None
    accepted_return_policy: bool = False
    details: CheckoutDetails | None = None


class RazorpayOrderData(BaseModel):
    key_id: str
    order_id: str | None = None
    amount: int
    currency: str = "INR"
    name: str = "Shebliss Fashion"
    description: str
    prefill: dict[str, str]
    notes: dict[str, str]


class OrderItemResponse(BaseModel):
    id: int
    product_id: int | None = None
    product_slug: str | None = None
    quantity: int
    unit_price: float
    selected_options: dict[str, Any] | list[str] | None = None
    resolved_image_url: str | None = None
    product: Any = Field(default=None, exclude=True)

    model_config = {"from_attributes": True}

    snapshot_name: str | None = Field(default=None, validation_alias="product_name", exclude=True)

    @computed_field
    @property
    def product_name(self) -> str | None:
        if self.snapshot_name:
            return self.snapshot_name
        return self.product.name if getattr(self, "product", None) else None

    @field_serializer("resolved_image_url")
    def serialize_resolved_image_url(self, val: str | None) -> str | None:
        from app.utils.image_upload import resolve_image_url
        return resolve_image_url(val)


class OrderUserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    phone: str | None = None

    model_config = {"from_attributes": True}


class OrderAddressResponse(BaseModel):
    id: int
    full_name: str
    phone: str
    line1: str
    line2: str | None = None
    landmark: str | None = None
    city: str
    state: str
    pincode: str
    alt_phone: str | None = None
    address_type: str | None = None

    model_config = {"from_attributes": True}


class OrderResponse(BaseModel):
    id: int
    user_id: int
    status: str
    total_amount: float
    subtotal: float | None = None
    discount_amount: float = 0
    coupon_code: str | None = None
    payment_id: str | None
    payment_method: str = "razorpay"
    payment_status: str
    address_id: int
    created_at: datetime
    partial_refund_amount: float = 0
    courier: str | None = None
    tracking_number: str | None = None
    tracking_url: str | None = None
    shipped_at: datetime | None = None
    delivered_at: datetime | None = None
    discount_lines: list[dict] | None = None
    shipping_amount: float = 0
    payment_discount_amount: float = 0
    advance_amount: float = 0
    advance_paid_amount: float = 0
    checkout_details: dict[str, Any] | None = None
    reminder_sent_at: datetime | None = None
    archived_at: datetime | None = None
    user: OrderUserResponse | None = None
    address: OrderAddressResponse | None = None
    items: list[OrderItemResponse] = []

    model_config = {"from_attributes": True}


class OrderEventResponse(BaseModel):
    id: int
    kind: str
    message: str
    actor: str | None = None
    created_at: datetime | None = None

    model_config = {"from_attributes": True}


class RefundResponse(BaseModel):
    id: int
    razorpay_refund_id: str
    amount: float
    created_at: datetime | None = None

    model_config = {"from_attributes": True}


class AdminOrderItemResponse(OrderItemResponse):
    snapshot_cost: float | None = Field(default=None, validation_alias="unit_cost", exclude=True)

    @computed_field
    @property
    def unit_cost(self) -> float | None:
        if self.snapshot_cost is not None:
            return self.snapshot_cost
        product = getattr(self, "product", None)
        if product is None:
            return None
        from app.utils.variant_pricing import option_ids_from_selection, unit_cost_for
        return unit_cost_for(product, option_ids_from_selection(self.selected_options))


class AdminOrderSummaryResponse(OrderResponse):
    items: list[AdminOrderItemResponse] = []

    @computed_field
    @property
    def cost_total(self) -> float | None:
        costs = [i.unit_cost * i.quantity for i in self.items if i.unit_cost is not None]
        return round(sum(costs), 2) if costs else None

    @computed_field
    @property
    def items_missing_cost(self) -> int:
        return sum(i.quantity for i in self.items if i.unit_cost is None)


class AdminOrderResponse(AdminOrderSummaryResponse):
    events: list[OrderEventResponse] = []
    refunds: list[RefundResponse] = []


class OrderStatusUpdate(BaseModel):
    status: str = Field(min_length=1, max_length=30)


class OrderFulfilRequest(BaseModel):
    courier: str = Field(min_length=1, max_length=100)
    tracking_number: str = Field(min_length=1, max_length=100)
    tracking_url: str | None = Field(default=None, max_length=500)


class OrderRefundRequest(BaseModel):
    amount: float = Field(gt=0)
    reason: str | None = Field(default=None, max_length=300)


class OrderNoteRequest(BaseModel):
    note: str = Field(min_length=1, max_length=2000)


class CheckoutResponse(BaseModel):
    order_id: int
    razorpay_order_data: RazorpayOrderData | None = None


class OrderListResponse(BaseModel):
    items: list[OrderResponse]
    total: int
    page: int
    pages: int
