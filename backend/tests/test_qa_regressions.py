import io

import pytest
from httpx import AsyncClient
from PIL import Image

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


async def _variant_product(base_product_id: int, option_price: float) -> dict:
    from app.db.models import Product

    async with test_session_factory() as db:
        base = await db.get(Product, base_product_id)
        p = Product(
            name="Kundan Set", slug=f"kundan-set-{int(option_price)}", price=1499.0, stock_qty=5,
            category_id=base.category_id, images=[], tags=[], is_active=True,
            variants={
                "variant_groups": [{"id": "colour", "label": "Colour", "required": False, "options": [
                    {"id": "colour-1", "name": "Green", "price": option_price},
                ]}],
                "stock_map": {"colour-1": 5},
            },
        )
        db.add(p)
        await db.commit()
        return {"id": p.id, "slug": p.slug}


async def test_variant_product_added_with_option_id_list(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    base = await _seed_product_and_category(client, admin)
    product = await _variant_product(base["id"], 1499.0)
    token = await _register_user(client)

    resp = await client.post(
        "/api/v1/cart/items",
        json={"product_id": product["id"], "quantity": 2, "selected_options": ["colour-1"]},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    item = resp.json()["items"][0]
    assert item["selected_options"] == ["colour-1"]
    assert item["unit_price"] == 1499.0
    assert item["line_total"] == 2998.0

    address = await _seed_address(client, token)
    checkout = await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": resp.json()["id"], "payment_method": "cod"},
        headers=_auth(token),
    )
    assert checkout.status_code == 201, checkout.text
    order = (await client.get(f"/api/v1/orders/{checkout.json()['order_id']}", headers=_auth(token))).json()
    assert order["subtotal"] == 2998.0


async def test_zero_priced_item_cannot_be_bought(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    base = await _seed_product_and_category(client, admin)
    product = await _variant_product(base["id"], 0.0)
    token = await _register_user(client)

    resp = await client.post(
        "/api/v1/cart/items",
        json={"product_id": product["id"], "quantity": 1, "selected_options": ["colour-1"]},
        headers=_auth(token),
    )
    assert resp.status_code == 400
    assert "no price" in resp.json()["detail"]

    address = await _seed_address(client, token)
    direct = await client.post(
        "/api/v1/orders/direct-checkout",
        json={"address_id": address["id"], "payment_method": "cod",
              "items": [{"product_id": product["id"], "quantity": 1, "selected_options": ["colour-1"]}]},
        headers=_auth(token),
    )
    assert direct.status_code == 400, direct.text


async def test_product_page_stock_refreshes_after_checkout(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=10)
    first = await client.get(f"/api/v1/products/{product['slug']}")
    assert first.json()["stock_qty"] == 10

    token = await _register_user(client)
    address = await _seed_address(client, token)
    cart = await client.post("/api/v1/cart/items", json={"product_id": product["id"], "quantity": 3}, headers=_auth(token))
    resp = await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": cart.json()["id"], "payment_method": "cod"},
        headers=_auth(token),
    )
    assert resp.status_code == 201
    after = await client.get(f"/api/v1/products/{product['slug']}")
    assert after.json()["stock_qty"] == 7

    cancel = await client.put(
        f"/api/v1/admin/orders/{resp.json()['order_id']}/status", json={"status": "cancelled"}, headers=_auth(admin)
    )
    assert cancel.status_code == 200
    restored = await client.get(f"/api/v1/products/{product['slug']}")
    assert restored.json()["stock_qty"] == 10


async def test_unreadable_media_upload_is_rejected(client: AsyncClient, monkeypatch):
    from app.services import media_service

    async def fake_upload(file, folder, entity_id=None):
        return f"store/{folder}/x/{file.filename}.webp"

    monkeypatch.setattr(media_service, "upload_image_file", fake_upload)
    admin = await _register_and_make_admin(client)
    broken = await client.post(
        "/api/v1/admin/content/media", files={"image": ("broken.png", b"\x89PNG\r\n\x1a\nnot really", "image/png")},
        headers=_auth(admin),
    )
    assert broken.status_code == 400
    buf = io.BytesIO()
    Image.new("RGB", (3, 3)).save(buf, format="PNG")
    ok = await client.post(
        "/api/v1/admin/content/media", files={"image": ("ok.png", buf.getvalue(), "image/png")}, headers=_auth(admin)
    )
    assert ok.status_code == 201, ok.text


async def test_process_image_upload_handles_truncated_file():
    from app.utils.image_processing import process_image_upload

    assert process_image_upload(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRbroken") is None
