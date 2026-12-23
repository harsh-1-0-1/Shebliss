from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Category, Order, StoreSettings


def _category_tax(categories: dict[int, Category], category_id: int | None, default_rate: float) -> tuple[str | None, float]:
    hsn, rate, seen = None, None, set()
    current = categories.get(category_id) if category_id else None
    while current and current.id not in seen:
        seen.add(current.id)
        hsn = hsn or current.hsn_code
        if rate is None and current.gst_rate is not None:
            rate = current.gst_rate
        current = categories.get(current.parent_id) if current.parent_id else None
    return hsn, float(default_rate if rate is None else rate)


def _same_state(store: StoreSettings, order: Order) -> bool:
    seller = (store.business_state or "").strip().lower()
    buyer = (order.address.state if order.address else "").strip().lower()
    return bool(seller) and seller == buyer


def _split(amount: float, rate: float, inclusive: bool) -> tuple[float, float]:
    if inclusive:
        taxable = amount / (1 + rate / 100)
        return round(taxable, 2), round(amount - taxable, 2)
    return round(amount, 2), round(amount * rate / 100, 2)


async def invoice_tax(db: AsyncSession, store: StoreSettings, order: Order) -> dict:
    categories = {c.id: c for c in (await db.execute(select(Category))).scalars().all()}
    inclusive = store.prices_include_gst
    intra = _same_state(store, order)
    gross = sum(item.unit_price * item.quantity for item in order.items) or 0.0
    discount = float(order.discount_amount or 0)

    lines = []
    for item in order.items:
        category_id = item.category_id if item.category_id is not None else (
            item.product.category_id if item.product else None
        )
        hsn, rate = _category_tax(categories, category_id, store.default_gst_rate)
        amount = item.unit_price * item.quantity
        share = discount * amount / gross if gross else 0.0
        taxable, tax = _split(amount - share, rate, inclusive)
        lines.append({
            "order_item_id": item.id,
            "description": item.display_name,
            "hsn": hsn,
            "quantity": item.quantity,
            "rate": rate,
            "taxable_value": taxable,
            "tax": tax,
            "cgst": round(tax / 2, 2) if intra else 0.0,
            "sgst": round(tax - round(tax / 2, 2), 2) if intra else 0.0,
            "igst": 0.0 if intra else tax,
        })

    total_tax = round(sum(line["tax"] for line in lines), 2)
    return {
        "gstin": store.gstin or None,
        "legal_name": store.business_legal_name or store.store_name,
        "address": store.business_address or store.warehouse_address,
        "state": store.business_state or None,
        "prices_include_gst": inclusive,
        "supply_type": "intra_state" if intra else "inter_state",
        "lines": lines,
        "taxable_value": round(sum(line["taxable_value"] for line in lines), 2),
        "cgst": round(sum(line["cgst"] for line in lines), 2),
        "sgst": round(sum(line["sgst"] for line in lines), 2),
        "igst": round(sum(line["igst"] for line in lines), 2),
        "total_tax": total_tax,
        "tax_collected_in_total": inclusive,
    }
