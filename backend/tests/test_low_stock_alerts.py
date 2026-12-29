from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from app.services import stock_alert_service
from tests.conftest import (
    _register_and_make_admin,
    _register_user,
    _seed_address,
    _seed_product_and_category,
)


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _product(stock_qty: int, variants: dict | None = None, pid: int = 1):
    return SimpleNamespace(id=pid, name="Kundan Jhumka", stock_qty=stock_qty, variants=variants or {}, is_active=True)


def _order(product, quantity: int, option_ids: list[str] | None = None):
    opts = {"option_ids": option_ids, "snapshot": []} if option_ids else None
    return SimpleNamespace(id=7, items=[SimpleNamespace(product=product, quantity=quantity, selected_options=opts)])


def test_alerts_only_when_stock_crosses_threshold():
    assert [lv.qty for lv in stock_alert_service.crossed_levels(_order(_product(5), 2), 5)] == [5]
    assert stock_alert_service.crossed_levels(_order(_product(4), 1), 5) == []
    assert [lv.qty for lv in stock_alert_service.crossed_levels(_order(_product(0), 1), 5)] == [0]
    assert stock_alert_service.crossed_levels(_order(_product(9), 1), 5) == []


def test_default_limit_zero_alerts_only_when_sold_out():
    assert stock_alert_service.crossed_levels(_order(_product(2), 1), 0) == []
    assert [lv.qty for lv in stock_alert_service.crossed_levels(_order(_product(0), 2), 0)] == [0]


def test_alerts_on_colour_and_size_options():
    variants = {
        "variant_groups": [
            {"label": "Colour", "options": [{"id": "red", "name": "Red", "stock": 4}, {"id": "blue", "name": "Blue", "stock": 20}]},
            {"label": "Size", "options": [{"id": "s26", "name": "2.6", "stock": 9}, {"id": "s28", "name": "2.8", "stock": 13}]},
        ]
    }
    levels = stock_alert_service.crossed_levels(_order(_product(22, variants), 2, ["red", "s26"]), 5)
    assert [(lv.variant, lv.qty) for lv in levels] == [("Colour: Red", 4)]




@pytest.mark.asyncio
async def test_low_stock_settings_validate_and_status(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    bad = await client.patch("/api/v1/settings", json={"low_stock_alert_email": "not-an-email"}, headers=_auth(admin))
    assert bad.status_code == 422

    ok = await client.patch(
        "/api/v1/settings",
        json={
            "low_stock_threshold": 3,
            "low_stock_alert_email": "owner@example.com; stock@example.com",
            "low_stock_alert_whatsapp": "98765 43210",
        },
        headers=_auth(admin),
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["low_stock_alert_email"] == "owner@example.com, stock@example.com"
    assert ok.json()["low_stock_alert_whatsapp"] == "919876543210"

    status = (await client.get("/api/v1/settings/low-stock-alerts/status", headers=_auth(admin))).json()
    assert status["threshold"] == 3
    assert status["email_recipients"] == ["owner@example.com", "stock@example.com"]
    assert status["email_ready"] is False
    assert status["whatsapp_recipient"] == "919876543210"

    test = await client.post("/api/v1/settings/low-stock-alerts/test", headers=_auth(admin))
    assert test.status_code == 200
    assert test.json()["email"].startswith("skipped")
    assert test.json()["whatsapp"].startswith("skipped")


@pytest.mark.asyncio
async def test_order_sends_low_stock_email_and_whatsapp(client: AsyncClient, monkeypatch):
    sent: dict = {}

    async def fake_email(recipients, heading, rows):
        sent["email"] = (recipients, rows)

    async def fake_whatsapp(recipient, summary, reference):
        sent["whatsapp"] = (recipient, summary, reference)

    monkeypatch.setattr(stock_alert_service.email_service, "smtp_configured", lambda: True)
    monkeypatch.setattr(stock_alert_service.email_service, "send_low_stock_email", fake_email)
    monkeypatch.setattr(stock_alert_service.whatsapp_service, "credentials_configured", lambda: True)
    monkeypatch.setattr(stock_alert_service.whatsapp_service, "send_low_stock_whatsapp", fake_whatsapp)

    admin = await _register_and_make_admin(client)
    await client.patch(
        "/api/v1/settings",
        json={"low_stock_alert_email": "owner@example.com", "low_stock_alert_whatsapp": "919876543210"},
        headers=_auth(admin),
    )
    product = await _seed_product_and_category(client, admin, stock=3)
    token = await _register_user(client)
    address = await _seed_address(client, token)
    cart = await client.post(
        "/api/v1/cart/items", json={"product_id": product["id"], "quantity": 3}, headers=_auth(token)
    )
    resp = await client.post(
        "/api/v1/orders/checkout",
        json={
            "address_id": address["id"],
            "cart_id": cart.json()["id"],
            "payment_method": "cod",
            "accepted_return_policy": True,
        },
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    assert sent["email"][0] == ["owner@example.com"]
    assert sent["email"][1][0][2] == 0
    assert sent["whatsapp"][0] == "919876543210"
    assert "out of stock" in sent["whatsapp"][1]
