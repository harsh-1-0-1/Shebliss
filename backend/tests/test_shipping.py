from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from app.db.models import StoreSettings
from app.services import settings_service
from tests.conftest import (
    _register_and_make_admin,
    _register_user,
    _seed_address,
    _seed_product_and_category,
    test_session_factory,
)

pytestmark = pytest.mark.asyncio


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _checkout(client: AsyncClient, token: str, product_id: int, quantity: int, code: str | None = None) -> dict:
    address = await _seed_address(client, token)
    cart = await client.post("/api/v1/cart/items", json={"product_id": product_id, "quantity": quantity}, headers=_auth(token))
    resp = await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": cart.json()["id"], "payment_method": "cod", "coupon_code": code},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    return (await client.get(f"/api/v1/orders/{resp.json()['order_id']}", headers=_auth(token))).json()


async def test_below_threshold_charges_flat_rate(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=20)
    token = await _register_user(client)
    order = await _checkout(client, token, product["id"], 3)
    assert order["subtotal"] == 897.0
    assert order["shipping_amount"] == 75.0
    assert order["total_amount"] == 972.0


async def test_at_or_above_threshold_ships_free(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=20)
    token = await _register_user(client)
    order = await _checkout(client, token, product["id"], 4)
    assert order["subtotal"] == 1196.0
    assert order["shipping_amount"] == 0
    assert order["total_amount"] == 1196.0


async def test_threshold_uses_subtotal_after_discounts(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=20)
    await client.post(
        "/api/v1/admin/coupons",
        json={"code": "TWENTY", "discount_type": "percent", "value": 20},
        headers=_auth(admin),
    )
    token = await _register_user(client)
    order = await _checkout(client, token, product["id"], 4, "TWENTY")
    assert order["discount_amount"] == 239.2
    assert order["shipping_amount"] == 75.0
    assert order["total_amount"] == 1031.8


async def test_free_shipping_discount_zeroes_charge(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=20)
    await client.post(
        "/api/v1/admin/coupons",
        json={"code": "SHIPFREE", "kind": "free_shipping"},
        headers=_auth(admin),
    )
    token = await _register_user(client)
    quote = (await client.post(
        "/api/v1/coupons/quote",
        json={"items": [{"product_id": product["id"], "quantity": 1}], "coupon_code": "SHIPFREE"},
    )).json()
    assert quote["free_shipping"] is True
    assert quote["shipping"] == 0
    assert quote["total"] == 299.0

    order = await _checkout(client, token, product["id"], 1, "SHIPFREE")
    assert order["shipping_amount"] == 0
    assert order["total_amount"] == 299.0


async def test_quote_follows_settings(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    async with test_session_factory() as db:
        await settings_service.get_or_create_settings(db)
        await db.execute(update(StoreSettings).values(free_shipping_threshold=500, flat_shipping_rate=40))
        await db.commit()
    items = [{"product_id": product["id"], "quantity": 1}]
    below = (await client.post("/api/v1/coupons/quote", json={"items": items})).json()
    assert (below["shipping"], below["free_shipping_threshold"], below["total"]) == (40.0, 500, 339.0)
    items[0]["quantity"] = 2
    above = (await client.post("/api/v1/coupons/quote", json={"items": items})).json()
    assert (above["shipping"], above["total"]) == (0, 598.0)


async def test_razorpay_amount_includes_shipping(client: AsyncClient, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "RAZORPAY_KEY_ID", "rzp_test_key")
    monkeypatch.setattr(settings, "RAZORPAY_KEY_SECRET", "secret")
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    token = await _register_user(client)
    address = await _seed_address(client, token)
    cart = await client.post("/api/v1/cart/items", json={"product_id": product["id"], "quantity": 1}, headers=_auth(token))

    response = MagicMock(status_code=200)
    response.raise_for_status = MagicMock()
    response.json.return_value = {"id": "order_rzp_ship", "amount": 37400, "currency": "INR"}
    mock_client = AsyncMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(return_value=response)
    with patch("httpx.AsyncClient", return_value=mock_client):
        resp = await client.post(
            "/api/v1/orders/checkout",
            json={"address_id": address["id"], "cart_id": cart.json()["id"]},
            headers=_auth(token),
        )
    assert resp.status_code == 201, resp.text
    sent = mock_client.post.call_args.kwargs["json"]
    assert sent["amount"] == 37400
