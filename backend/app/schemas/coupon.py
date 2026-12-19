from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, model_validator

DiscountMethod = Literal["code", "automatic"]
DiscountKind = Literal["amount", "free_shipping", "bxgy"]
DiscountScope = Literal["order", "categories", "products"]


class CouponBase(BaseModel):
    code: Optional[str] = Field(None, min_length=2, max_length=50)
    title: Optional[str] = Field(None, max_length=120)
    method: DiscountMethod = "code"
    kind: DiscountKind = "amount"
    discount_type: Literal["percent", "fixed"] = "percent"
    value: float = Field(0, ge=0)
    scope: DiscountScope = "order"
    scope_ids: Optional[list[int]] = Field(None, max_length=500)
    min_order_amount: float = Field(0, ge=0)
    max_discount_amount: Optional[float] = Field(None, gt=0)
    usage_limit: Optional[int] = Field(None, ge=1)
    once_per_customer: bool = False
    combinable: bool = False
    buy_quantity: Optional[int] = Field(None, ge=1, le=100)
    get_quantity: Optional[int] = Field(None, ge=1, le=100)
    is_active: bool = True
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None

    @model_validator(mode="after")
    def _check_rules(self):
        if self.method == "code" and not (self.code and self.code.strip()):
            raise ValueError("A discount code is required")
        if self.method == "automatic" and not (self.title and self.title.strip()):
            raise ValueError("Automatic discounts need a title customers will see")
        if self.kind == "amount":
            if self.value <= 0:
                raise ValueError("Discount value must be greater than 0")
            if self.discount_type == "percent" and self.value > 100:
                raise ValueError("Percentage discount cannot exceed 100%")
        if self.kind == "bxgy":
            if not self.buy_quantity or not self.get_quantity:
                raise ValueError("Buy X get Y needs both quantities")
            if not 0 < self.value <= 100:
                raise ValueError("Buy X get Y discount must be between 1 and 100 percent")
            self.discount_type = "percent"
        if self.kind == "free_shipping":
            self.value = 0
        if self.scope != "order" and not self.scope_ids:
            raise ValueError("Pick at least one product or collection for this discount")
        if self.valid_from and self.valid_until and self.valid_from > self.valid_until:
            raise ValueError("valid_from must be before valid_until")
        return self


class CouponCreate(CouponBase):
    pass


class CouponUpdate(BaseModel):
    code: Optional[str] = Field(None, min_length=2, max_length=50)
    title: Optional[str] = Field(None, max_length=120)
    method: Optional[DiscountMethod] = None
    kind: Optional[DiscountKind] = None
    discount_type: Optional[Literal["percent", "fixed"]] = None
    value: Optional[float] = Field(None, ge=0)
    scope: Optional[DiscountScope] = None
    scope_ids: Optional[list[int]] = Field(None, max_length=500)
    min_order_amount: Optional[float] = Field(None, ge=0)
    max_discount_amount: Optional[float] = Field(None, gt=0)
    usage_limit: Optional[int] = Field(None, ge=1)
    once_per_customer: Optional[bool] = None
    combinable: Optional[bool] = None
    buy_quantity: Optional[int] = Field(None, ge=1, le=100)
    get_quantity: Optional[int] = Field(None, ge=1, le=100)
    is_active: Optional[bool] = None
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None


class CouponOut(BaseModel):
    id: int
    code: Optional[str] = None
    title: Optional[str] = None
    method: str
    kind: str
    discount_type: str
    value: float
    scope: str
    scope_ids: Optional[list[int]] = None
    min_order_amount: float
    max_discount_amount: Optional[float] = None
    usage_limit: Optional[int] = None
    times_used: int
    once_per_customer: bool
    combinable: bool
    buy_quantity: Optional[int] = None
    get_quantity: Optional[int] = None
    is_active: bool
    status: str = "active"
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class CouponValidateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    subtotal: float = Field(..., ge=0)


class CouponValidateResponse(BaseModel):
    valid: bool
    code: Optional[str] = None
    discount: float = 0
    message: str = ""


class QuoteItem(BaseModel):
    product_id: int
    quantity: int = Field(..., ge=1, le=1000)
    selected_options: Optional[Any] = None


class DiscountQuoteRequest(BaseModel):
    items: list[QuoteItem] = Field(..., max_length=200)
    coupon_code: Optional[str] = Field(None, max_length=50)


class DiscountLine(BaseModel):
    coupon_id: int
    label: str
    code: Optional[str] = None
    amount: float
    free_shipping: bool
    automatic: bool


class DiscountQuoteResponse(BaseModel):
    subtotal: float
    discounts: list[DiscountLine]
    discount_total: float
    free_shipping: bool
    shipping: float = 0
    free_shipping_threshold: int = 0
    total: float
    code_applied: bool = False
    code_error: Optional[str] = None
    message: Optional[str] = None
