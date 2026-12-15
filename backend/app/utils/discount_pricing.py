from dataclasses import dataclass, field

from app.db.models import Coupon, CouponType


@dataclass(frozen=True)
class PriceLine:
    product_id: int
    category_id: int | None
    unit_price: float
    quantity: int


@dataclass
class AppliedDiscount:
    coupon_id: int
    label: str
    code: str | None
    amount: float
    free_shipping: bool
    combinable: bool
    automatic: bool


@dataclass
class DiscountOutcome:
    subtotal: float
    applied: list[AppliedDiscount] = field(default_factory=list)
    message: str | None = None

    @property
    def discount_total(self) -> float:
        return round(min(sum(d.amount for d in self.applied), self.subtotal), 2)

    @property
    def free_shipping(self) -> bool:
        return any(d.free_shipping for d in self.applied)

    @property
    def label(self) -> str | None:
        if not self.applied:
            return None
        return " + ".join(d.code or d.label for d in self.applied)[:50]


def subtotal_of(lines: list[PriceLine]) -> float:
    return round(sum(line.unit_price * line.quantity for line in lines), 2)


def eligible_lines(coupon: Coupon, lines: list[PriceLine], category_ids: set[int]) -> list[PriceLine]:
    if coupon.scope == "products":
        ids = set(coupon.scope_ids or [])
        return [line for line in lines if line.product_id in ids]
    if coupon.scope == "categories":
        return [line for line in lines if line.category_id in category_ids]
    return list(lines)


def _cap(coupon: Coupon, amount: float, base: float) -> float:
    if coupon.max_discount_amount is not None:
        amount = min(amount, float(coupon.max_discount_amount))
    return round(max(0.0, min(amount, base)), 2)


def _buy_x_get_y(coupon: Coupon, lines: list[PriceLine]) -> float:
    buy = int(coupon.buy_quantity or 0)
    get = int(coupon.get_quantity or 0)
    if buy < 1 or get < 1:
        return 0.0
    units = sorted((line.unit_price for line in lines for _ in range(line.quantity)), reverse=True)
    sets = len(units) // (buy + get)
    if not sets:
        return 0.0
    discounted = units[len(units) - sets * get:]
    percent = min(float(coupon.value or 100), 100.0)
    return sum(discounted) * percent / 100.0


def compute_discount(
    coupon: Coupon, lines: list[PriceLine], category_ids: set[int] | None = None,
) -> tuple[float, bool] | None:
    matched = eligible_lines(coupon, lines, category_ids or set())
    if not matched:
        return None
    base = subtotal_of(matched)
    if coupon.kind == "free_shipping":
        return 0.0, True
    if coupon.kind == "bxgy":
        amount = _cap(coupon, _buy_x_get_y(coupon, matched), base)
        return (amount, False) if amount > 0 else None
    if coupon.discount_type == CouponType.PERCENT:
        amount = base * float(coupon.value) / 100.0
    else:
        amount = float(coupon.value)
    amount = _cap(coupon, amount, base)
    return (amount, False) if amount > 0 else None


def _rank(option: list[AppliedDiscount]) -> tuple[float, bool, bool]:
    return (
        round(sum(d.amount for d in option), 2),
        any(d.free_shipping for d in option),
        any(not d.automatic for d in option),
    )


def choose_discounts(code: AppliedDiscount | None, automatic: list[AppliedDiscount]) -> list[AppliedDiscount]:
    best_auto = max(automatic, key=lambda d: _rank([d]), default=None)
    options: list[list[AppliedDiscount]] = []
    if code:
        options.append([code])
    if best_auto:
        options.append([best_auto])
    if code and code.combinable:
        stackable = [d for d in automatic if d.combinable]
        if stackable:
            options.append([max(stackable, key=lambda d: _rank([d])), code])
    if not options:
        return []
    return max(options, key=_rank)
