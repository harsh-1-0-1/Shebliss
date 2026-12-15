import pytest
from httpx import AsyncClient
from sqlalchemy import select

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


async def _place_cod_order(client: AsyncClient, admin: str, stock: int = 10, quantity: int = 2) -> tuple[int, dict, str]:
    product = await _seed_product_and_category(client, admin, stock=stock)
    token = await _register_user(client)
    address = await _seed_address(client, token)
    cart = await client.post(
        "/api/v1/cart/items",
        json={"product_id": product["id"], "quantity": quantity},
        headers=_auth(token),
    )
    assert cart.status_code == 201, cart.text
    resp = await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": cart.json()["id"], "payment_method": "cod"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["order_id"], product, token


async def _product_stock(product_id: int) -> int:
    from app.db.models import Product

    async with test_session_factory() as db:
        return (await db.execute(select(Product.stock_qty).where(Product.id == product_id))).scalar_one()


async def test_admin_product_list_includes_hidden_and_restore(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)

    hide = await client.delete(f"/api/v1/products/{product['id']}", headers=_auth(admin))
    assert hide.status_code == 204

    public = await client.get("/api/v1/products")
    assert all(p["id"] != product["id"] for p in public.json()["items"])

    hidden = await client.get("/api/v1/products/admin", params={"status": "inactive"}, headers=_auth(admin))
    assert hidden.status_code == 200
    assert [p["id"] for p in hidden.json()["items"]] == [product["id"]]

    active = await client.get("/api/v1/products/admin", params={"status": "active"}, headers=_auth(admin))
    assert active.json()["items"] == []

    restore = await client.patch(
        f"/api/v1/products/{product['id']}/active", json={"is_active": True}, headers=_auth(admin)
    )
    assert restore.status_code == 200
    assert restore.json()["is_active"] is True


async def test_admin_product_list_low_stock_filter(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=3)
    low = await client.get("/api/v1/products/admin", params={"max_stock": 5}, headers=_auth(admin))
    assert [p["id"] for p in low.json()["items"]] == [product["id"]]
    none = await client.get("/api/v1/products/admin", params={"max_stock": 2}, headers=_auth(admin))
    assert none.json()["items"] == []


async def test_admin_product_list_requires_admin(client: AsyncClient):
    token = await _register_user(client)
    resp = await client.get("/api/v1/products/admin", headers=_auth(token))
    assert resp.status_code == 403


async def test_cancel_restores_stock_and_blocks_reopen(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, product, _ = await _place_cod_order(client, admin, stock=10, quantity=2)
    assert await _product_stock(product["id"]) == 8

    cancel = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "cancelled"}, headers=_auth(admin)
    )
    assert cancel.status_code == 200, cancel.text
    assert await _product_stock(product["id"]) == 10

    again = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "cancelled"}, headers=_auth(admin)
    )
    assert again.status_code == 200
    assert await _product_stock(product["id"]) == 10

    reopen = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "shipped"}, headers=_auth(admin)
    )
    assert reopen.status_code == 400


async def test_status_change_sends_customer_email(client: AsyncClient, monkeypatch):
    sent: list[tuple[int, str]] = []

    async def fake_send(db, order_id, status):
        sent.append((order_id, status))

    monkeypatch.setattr("app.services.email_service.send_order_status_email", fake_send)
    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin)

    resp = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "shipped"}, headers=_auth(admin)
    )
    assert resp.status_code == 200
    same = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "shipped"}, headers=_auth(admin)
    )
    assert same.status_code == 200
    assert sent == [(order_id, "shipped")]


async def test_new_order_creates_notifications_and_counts(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, product, _ = await _place_cod_order(client, admin, stock=6, quantity=2)

    notes = await client.get("/api/v1/admin/notifications", headers=_auth(admin))
    assert notes.status_code == 200
    body = notes.json()
    kinds = [n["kind"] for n in body["items"]]
    assert "order" in kinds and "low_stock" in kinds
    assert body["unread"] == 2

    counts = (await client.get("/api/v1/admin/counts", headers=_auth(admin))).json()
    assert counts["orders_to_fulfil"] == 1
    assert counts["cod_to_collect"] == 1
    assert counts["low_stock_products"] == 1

    read = await client.post("/api/v1/admin/notifications/read", json={}, headers=_auth(admin))
    assert read.status_code == 204
    after = (await client.get("/api/v1/admin/notifications", headers=_auth(admin))).json()
    assert after["unread"] == 0

    detail = await client.get(f"/api/v1/admin/orders/{order_id}", headers=_auth(admin))
    assert detail.status_code == 200
    assert detail.json()["id"] == order_id


async def test_admin_search(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, product, _ = await _place_cod_order(client, admin)

    by_product = (await client.get("/api/v1/admin/search", params={"q": "widget"}, headers=_auth(admin))).json()
    assert [p["id"] for p in by_product["products"]] == [product["id"]]

    by_order = (await client.get("/api/v1/admin/search", params={"q": f"#{order_id}"}, headers=_auth(admin))).json()
    assert order_id in [o["id"] for o in by_order["orders"]]

    by_customer = (await client.get("/api/v1/admin/search", params={"q": "user@test"}, headers=_auth(admin))).json()
    assert any(c["email"] == "user@test.com" for c in by_customer["customers"])
    assert order_id in [o["id"] for o in by_customer["orders"]]

    user_token = await client.post(
        "/api/v1/auth/login", json={"email": "user@test.com", "password": "User1234!"}
    )
    forbidden = await client.get(
        "/api/v1/admin/search", params={"q": "x"}, headers=_auth(user_token.json()["access_token"])
    )
    assert forbidden.status_code == 403
