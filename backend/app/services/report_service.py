from collections import defaultdict
from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Order, OrderItem, OrderStatus, PaymentStatus, Product
from app.services.admin_order_service import IST
from app.utils.variant_pricing import option_ids_from_selection, unit_cost_for, unit_price_for

MISSING_COST_LIST_LIMIT = 50


def _first_combo(product: Product) -> list[str]:
    groups = (product.variants or {}).get("variant_groups") or []
    return [str(g["options"][0]["id"]) for g in groups if g.get("options")]


def _stock_lines(product: Product) -> list[tuple[list[str], int]]:
    stock_map = (product.variants or {}).get("stock_map")
    if isinstance(stock_map, dict) and (product.variants or {}).get("variant_groups"):
        return [(key.split("__"), int(qty or 0)) for key, qty in stock_map.items()]
    return [([], int(product.stock_qty or 0))]


async def get_inventory_value(db: AsyncSession) -> dict:
    products = (await db.execute(select(Product).order_by(Product.name))).scalars().all()
    totals = {
        "units": 0,
        "products_in_stock": 0,
        "cost_value": 0.0,
        "retail_value": 0.0,
        "costed_retail_value": 0.0,
        "missing_cost_units": 0,
        "missing_cost_retail_value": 0.0,
        "hidden_units": 0,
    }
    missing: list[dict] = []
    catalog = {"price": 0.0, "cost": 0.0, "costed_price": 0.0, "missing": 0, "hidden": 0}
    for product in products:
        first = _first_combo(product)
        price = unit_price_for(product, first)
        cost = unit_cost_for(product, first)
        catalog["price"] += price
        if not product.is_active:
            catalog["hidden"] += 1
        if cost is None:
            catalog["missing"] += 1
        else:
            catalog["cost"] += cost
            catalog["costed_price"] += price
        units = 0
        missing_units = 0
        for option_ids, qty in _stock_lines(product):
            if qty <= 0:
                continue
            units += qty
            retail = unit_price_for(product, option_ids) * qty
            totals["retail_value"] += retail
            cost = unit_cost_for(product, option_ids)
            if cost is None:
                missing_units += qty
                totals["missing_cost_retail_value"] += retail
            else:
                totals["cost_value"] += cost * qty
                totals["costed_retail_value"] += retail
        if units <= 0:
            continue
        totals["units"] += units
        totals["products_in_stock"] += 1
        if not product.is_active:
            totals["hidden_units"] += units
        if missing_units:
            totals["missing_cost_units"] += missing_units
            missing.append({"id": product.id, "name": product.name, "units": missing_units})

    missing.sort(key=lambda m: m["units"], reverse=True)
    cost_value = round(totals["cost_value"], 2)
    costed_retail = round(totals["costed_retail_value"], 2)
    return {
        "units": totals["units"],
        "products_in_stock": totals["products_in_stock"],
        "hidden_units": totals["hidden_units"],
        "cost_value": cost_value,
        "retail_value": round(totals["retail_value"], 2),
        "potential_profit": round(costed_retail - cost_value, 2),
        "missing_cost_products": len(missing),
        "missing_cost_units": totals["missing_cost_units"],
        "missing_cost_retail_value": round(totals["missing_cost_retail_value"], 2),
        "missing_cost_items": missing[:MISSING_COST_LIST_LIMIT],
        "product_count": len(products),
        "hidden_products": catalog["hidden"],
        "catalog_price_total": round(catalog["price"], 2),
        "catalog_cost_total": round(catalog["cost"], 2),
        "catalog_costed_price_total": round(catalog["costed_price"], 2),
        "catalog_missing_cost": catalog["missing"],
    }


def _month_start(year: int, month: int) -> datetime:
    return datetime(year, month, 1, tzinfo=IST)


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _month_key(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    local = value.astimezone(IST)
    return f"{local.year:04d}-{local.month:02d}"


def counts_as_sale(order: Order) -> bool:
    if order.status == OrderStatus.CANCELLED or order.payment_status == PaymentStatus.FAILED:
        return False
    if order.status != OrderStatus.PENDING or order.payment_status == PaymentStatus.PAID:
        return True
    if order.payment_method != "cod":
        return False
    return not ((order.advance_amount or 0) > 0 and (order.advance_paid_amount or 0) < (order.advance_amount or 0))


def _empty_month(key: str) -> dict:
    return {
        "month": key,
        "orders": 0,
        "items": 0,
        "order_total": 0.0,
        "shipping": 0.0,
        "refunds": 0.0,
        "net_sales": 0.0,
        "cost_of_goods": 0.0,
        "profit": 0.0,
        "margin_pct": None,
        "costed_sales": 0.0,
        "items_missing_cost": 0,
        "refunded_orders": 0,
    }


def _finish(row: dict) -> dict:
    for key in ("order_total", "shipping", "refunds", "net_sales", "cost_of_goods", "costed_sales"):
        row[key] = round(row[key], 2)
    row["profit"] = round(row["costed_sales"] - row["cost_of_goods"], 2)
    row["margin_pct"] = round(row["profit"] / row["costed_sales"] * 100, 1) if row["costed_sales"] > 0 else None
    return row


async def get_monthly_profit(db: AsyncSession, months: int = 12, today: date | None = None) -> dict:
    today = today or datetime.now(IST).date()
    first_year, first_month = _shift_month(today.year, today.month, -(months - 1))
    start = _month_start(first_year, first_month)
    keys = [f"{y:04d}-{m:02d}" for y, m in (_shift_month(first_year, first_month, i) for i in range(months))]
    rows = {key: _empty_month(key) for key in keys}

    orders = (await db.execute(select(Order).where(Order.created_at >= start))).scalars().all()
    sales = {o.id: o for o in orders if counts_as_sale(o)}
    month_of = {oid: _month_key(o.created_at) for oid, o in sales.items()}

    items_by_order: dict[int, list[OrderItem]] = defaultdict(list)
    if sales:
        items = (await db.execute(
            select(OrderItem).join(Order, OrderItem.order_id == Order.id).where(Order.created_at >= start)
        )).scalars().all()
        for item in items:
            if item.order_id in sales:
                items_by_order[item.order_id].append(item)

    fallback_ids = {
        i.product_id for its in items_by_order.values() for i in its if i.unit_cost is None and i.product_id
    }
    products = {}
    if fallback_ids:
        products = {
            p.id: p for p in (await db.execute(select(Product).where(Product.id.in_(fallback_ids)))).scalars().all()
        }

    for oid, order in sales.items():
        row = rows.get(month_of[oid])
        if row is None:
            continue
        total = float(order.total_amount or 0)
        refunded = min(float(order.partial_refund_amount or 0), total)
        if total > 0 and refunded >= total - 0.01:
            row["refunded_orders"] += 1
            continue
        shipping = float(order.shipping_amount or 0)
        product_sales = max(total - shipping, 0.0)
        net = max(product_sales - refunded, 0.0)
        line_total = sum(float(i.unit_price or 0) * i.quantity for i in items_by_order[oid])

        row["orders"] += 1
        row["order_total"] += total
        row["shipping"] += shipping
        row["refunds"] += refunded
        row["net_sales"] += net

        for item in items_by_order[oid]:
            row["items"] += item.quantity
            cost = item.unit_cost
            if cost is None and item.product_id in products:
                cost = unit_cost_for(products[item.product_id], option_ids_from_selection(item.selected_options))
            if cost is None:
                row["items_missing_cost"] += item.quantity
                continue
            share = (float(item.unit_price or 0) * item.quantity / line_total) if line_total > 0 else 0.0
            row["costed_sales"] += net * share
            row["cost_of_goods"] += cost * item.quantity

    result = [_finish(rows[key]) for key in keys]
    totals = _empty_month("total")
    for row in result:
        for key in ("orders", "items", "order_total", "shipping", "refunds", "net_sales", "cost_of_goods",
                    "costed_sales", "items_missing_cost", "refunded_orders"):
            totals[key] += row[key]
    return {"months": list(reversed(result)), "totals": _finish(totals)}
