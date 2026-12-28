from collections import defaultdict
from dataclasses import dataclass

from loguru import logger
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.db.models import Order, OrderItem, Product, StoreSettings
from app.services import email_service, settings_service, whatsapp_service
from app.utils.variant_pricing import build_combo_key


@dataclass
class StockLevel:
    product_id: int
    product_name: str
    variant: str
    qty: int


def _option_ids(item: OrderItem) -> list[str]:
    opts = item.selected_options
    if isinstance(opts, dict) and isinstance(opts.get("option_ids"), list):
        return [str(o) for o in opts["option_ids"]]
    return []


def _option_labels(product: Product) -> dict[str, str]:
    return {
        str(option.get("id")): str(option.get("name") or option.get("id"))
        for group in (product.variants or {}).get("variant_groups", []) or []
        for option in group.get("options", []) or []
    }


def _uses_stock_map(product: Product) -> bool:
    variants = product.variants or {}
    return isinstance(variants.get("stock_map"), dict) and bool(variants.get("variant_groups"))


def _tracked_options(product: Product) -> list[tuple[str, str, int]]:
    if _uses_stock_map(product):
        names = _option_labels(product)
        return [
            (key, " / ".join(names.get(part, part) for part in key.split("__")), int(qty or 0))
            for key, qty in product.variants["stock_map"].items()
        ]
    rows: list[tuple[str, str, int]] = []
    for group in (product.variants or {}).get("variant_groups", []) or []:
        group_name = group.get("label") or group.get("name") or "Option"
        for option in group.get("options", []) or []:
            if option.get("id") is None or "stock" not in option:
                continue
            label = f"{group_name}: {option.get('name') or option.get('id')}"
            rows.append((str(option["id"]), label, int(option.get("stock") or 0)))
    return rows


def _ordered_keys(product: Product, item: OrderItem) -> list[str]:
    option_ids = _option_ids(item)
    if _uses_stock_map(product):
        key = build_combo_key(product.variants["variant_groups"], option_ids)
        return [key] if key else []
    return option_ids


def low_levels(product: Product, threshold: int) -> list[StockLevel]:
    levels: list[StockLevel] = []
    if product.stock_qty <= threshold:
        levels.append(StockLevel(product.id, product.name, "", product.stock_qty))
    for _, label, qty in _tracked_options(product):
        if qty <= threshold:
            levels.append(StockLevel(product.id, product.name, label, qty))
    return levels


def _crossed(after: int, ordered: int, threshold: int) -> bool:
    before = after + ordered
    return (before > threshold >= after) or (before > 0 >= after)


def crossed_levels(order: Order, threshold: int) -> list[StockLevel]:
    ordered_product: dict[int, int] = defaultdict(int)
    ordered_option: dict[tuple[int, str], int] = defaultdict(int)
    products: dict[int, Product] = {}
    for item in order.items:
        product = item.product
        if not product or not product.is_active:
            continue
        products[product.id] = product
        ordered_product[product.id] += item.quantity
        for key in _ordered_keys(product, item):
            ordered_option[(product.id, key)] += item.quantity

    levels: list[StockLevel] = []
    for product_id, product in products.items():
        if _crossed(product.stock_qty, ordered_product[product_id], threshold):
            levels.append(StockLevel(product.id, product.name, "", product.stock_qty))
        for key, label, qty in _tracked_options(product):
            ordered = ordered_option.get((product_id, key), 0)
            if ordered and _crossed(qty, ordered, threshold):
                levels.append(StockLevel(product.id, product.name, label, qty))
    return levels


def email_recipients(row: StoreSettings) -> list[str]:
    raw = row.low_stock_alert_email.strip() or settings.ADMIN_ORDER_EMAIL.strip()
    return [e.strip() for e in raw.replace(";", ",").split(",") if e.strip()]


def whatsapp_recipient(row: StoreSettings) -> str:
    return whatsapp_service.normalize_phone_number(
        row.low_stock_alert_whatsapp.strip() or settings.WHATSAPP_ADMIN_RECIPIENT
    )


def _email_problem(row: StoreSettings) -> str:
    if not email_service.smtp_configured():
        return "Email isn't set up on the server yet (SMTP). Alerts will start once it is."
    if not email_recipients(row):
        return "Add an email address to send alerts to."
    return ""


def _whatsapp_problem(row: StoreSettings) -> str:
    if not whatsapp_service.credentials_configured():
        return "WhatsApp Business API isn't set up on the server yet."
    if not settings.WHATSAPP_LOW_STOCK_TEMPLATE_NAME.strip():
        return "No WhatsApp template name is set on the server."
    if not whatsapp_recipient(row):
        return "Add a WhatsApp number to send alerts to."
    return ""


async def status(db: AsyncSession) -> dict:
    row = await settings_service.get_or_create_settings(db)
    email_problem = _email_problem(row)
    whatsapp_problem = _whatsapp_problem(row)
    return {
        "threshold": row.low_stock_threshold,
        "enabled": row.notify_low_stock,
        "email_ready": not email_problem,
        "email_recipients": email_recipients(row),
        "email_note": email_problem,
        "whatsapp_ready": not whatsapp_problem,
        "whatsapp_recipient": whatsapp_recipient(row),
        "whatsapp_template": settings.WHATSAPP_LOW_STOCK_TEMPLATE_NAME,
        "whatsapp_note": whatsapp_problem,
    }


def _summary(levels: list[StockLevel]) -> str:
    parts = []
    for level in levels[:8]:
        name = f"{level.product_name} ({level.variant})" if level.variant else level.product_name
        parts.append(f"{name}: {'out of stock' if level.qty <= 0 else f'{level.qty} left'}")
    if len(levels) > 8:
        parts.append(f"+{len(levels) - 8} more")
    return "; ".join(parts)


async def _deliver(row: StoreSettings, levels: list[StockLevel], heading: str, reference: str) -> dict:
    result = {"email": "off", "whatsapp": "off"}
    if row.low_stock_email_enabled:
        problem = _email_problem(row)
        if problem:
            result["email"] = f"skipped: {problem}"
        else:
            try:
                await email_service.send_low_stock_email(
                    email_recipients(row), heading, [(lv.product_name, lv.variant, lv.qty) for lv in levels]
                )
                result["email"] = "sent"
            except Exception as exc:
                logger.error("Low stock email failed ({}): {}", reference, exc)
                result["email"] = f"failed: {exc}"
    if row.low_stock_whatsapp_enabled:
        problem = _whatsapp_problem(row)
        if problem:
            result["whatsapp"] = f"skipped: {problem}"
        else:
            try:
                await whatsapp_service.send_low_stock_whatsapp(whatsapp_recipient(row), _summary(levels), reference)
                result["whatsapp"] = "sent"
            except Exception as exc:
                logger.error("Low stock WhatsApp failed ({}): {}", reference, exc)
                result["whatsapp"] = f"failed: {exc}"
    return result


async def send_for_order(db: AsyncSession, order_id: int) -> None:
    row = await settings_service.get_or_create_settings(db)
    if not row.notify_low_stock or not (row.low_stock_email_enabled or row.low_stock_whatsapp_enabled):
        return
    order = (
        await db.execute(
            select(Order)
            .where(Order.id == order_id)
            .options(selectinload(Order.items).selectinload(OrderItem.product))
        )
    ).scalar_one_or_none()
    if not order:
        return
    levels = crossed_levels(order, row.low_stock_threshold)
    if not levels:
        return
    result = await _deliver(row, levels, f"These items ran low after order #{order.id}:", f"Order #{order.id}")
    logger.info("Low stock alert for order {}: {}", order.id, result)


async def send_test(db: AsyncSession) -> dict:
    row = await settings_service.get_or_create_settings(db)
    threshold = row.low_stock_threshold
    products = (
        await db.execute(
            select(Product)
            .where(Product.is_active == True)  # noqa: E712
            .order_by(Product.stock_qty, Product.name)
            .limit(200)
        )
    ).scalars().all()
    levels = [lv for p in products for lv in low_levels(p, threshold)][:20]
    if not levels:
        levels = [StockLevel(0, "Sample product", "", threshold)]
    result = await _deliver(
        row,
        levels,
        f"Test alert. Items currently at or below {threshold} in stock:",
        "Test alert",
    )
    if not row.low_stock_email_enabled:
        result["email"] = "off: email alerts are turned off"
    if not row.low_stock_whatsapp_enabled:
        result["whatsapp"] = "off: WhatsApp alerts are turned off"
    return result
