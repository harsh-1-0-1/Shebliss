import pytest
from httpx import AsyncClient
from sqlalchemy import update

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


def _png() -> bytes:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (4, 4), (20, 120, 60)).save(buf, format="PNG")
    return buf.getvalue()


async def _make_staff(client: AsyncClient, admin: str) -> str:
    token = await _register_user(client)
    me = (await client.get("/api/v1/auth/me", headers=_auth(token))).json()
    resp = await client.patch(f"/api/v1/admin/users/{me['id']}", json={"is_staff": True}, headers=_auth(admin))
    assert resp.status_code == 200, resp.text
    assert resp.json()["is_staff"] is True
    return token


async def _cod_order(client: AsyncClient, admin: str) -> tuple[int, dict]:
    product = await _seed_product_and_category(client, admin)
    token = await _register_user(client)
    address = await _seed_address(client, token)
    cart = await client.post("/api/v1/cart/items", json={"product_id": product["id"], "quantity": 2}, headers=_auth(token))
    resp = await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": cart.json()["id"], "payment_method": "cod"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["order_id"], product


async def test_staff_allowed_and_denied_routes(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, product = await _cod_order(client, admin)
    staff = await _make_staff(client, admin)
    me = (await client.get("/api/v1/auth/me", headers=_auth(staff))).json()
    assert me["is_staff"] is True and me["is_admin"] is False

    allowed = [
        ("get", "/api/v1/admin/counts", None),
        ("get", "/api/v1/admin/orders", None),
        ("get", f"/api/v1/admin/orders/{order_id}", None),
        ("get", f"/api/v1/admin/orders/{order_id}/invoice-tax", None),
        ("post", f"/api/v1/admin/orders/{order_id}/notes", {"note": "Packed with care"}),
        ("put", f"/api/v1/admin/orders/{order_id}/status", {"status": "confirmed"}),
        ("get", "/api/v1/admin/inventory", None),
        ("patch", f"/api/v1/admin/inventory/{product['id']}", {"quantity": 9}),
        ("get", "/api/v1/admin/reviews", None),
        ("get", "/api/v1/products/admin", None),
        ("get", "/api/v1/admin/content/pages", None),
        ("get", "/api/v1/admin/content/menus/header", None),
        ("get", "/api/v1/admin/content/media", None),
    ]
    for method, url, body in allowed:
        kwargs = {"headers": _auth(staff)}
        if body is not None:
            kwargs["json"] = body
        resp = await getattr(client, method)(url, **kwargs)
        assert resp.status_code in (200, 201), (url, resp.status_code, resp.text)

    denied = [
        ("get", "/api/v1/admin/dashboard", None),
        ("get", "/api/v1/admin/stats", None),
        ("get", "/api/v1/settings", None),
        ("get", "/api/v1/admin/coupons", None),
        ("get", "/api/v1/admin/users", None),
        ("get", "/api/v1/admin/customers/1", None),
        ("get", "/api/v1/admin/orders/export", None),
        ("get", "/api/v1/admin/products/export", None),
        ("get", "/api/v1/admin/newsletter", None),
        ("get", "/api/v1/admin/abandoned-checkouts", None),
        ("post", f"/api/v1/admin/orders/{order_id}/refund", {"amount": 10}),
        ("post", f"/api/v1/admin/orders/{order_id}/mark-paid", None),
        ("put", f"/api/v1/admin/orders/{order_id}/status", {"status": "cancelled"}),
        ("patch", "/api/v1/admin/users/1", {"is_admin": True}),
    ]
    for method, url, body in denied:
        kwargs = {"headers": _auth(staff)}
        if body is not None:
            kwargs["json"] = body
        resp = await getattr(client, method)(url, **kwargs)
        assert resp.status_code == 403, (url, resp.status_code, resp.text)

    search = await client.get("/api/v1/admin/search", params={"q": "a"}, headers=_auth(staff))
    assert search.status_code == 200
    assert search.json()["customers"] == []


async def test_regular_customer_cannot_use_staff_routes(client: AsyncClient):
    token = await _register_user(client)
    for url in ["/api/v1/admin/orders", "/api/v1/admin/content/pages", "/api/v1/products/admin"]:
        assert (await client.get(url, headers=_auth(token))).status_code == 403


async def test_pages_crud_and_public_visibility(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    create = await client.post(
        "/api/v1/admin/content/pages",
        json={"title": "About Us!", "body": "# Hello\n\nWe grow plants.", "seo_title": "About Shebliss"},
        headers=_auth(admin),
    )
    assert create.status_code == 201, create.text
    page = create.json()
    assert page["slug"] == "about-us"

    assert (await client.get("/api/v1/pages/about-us")).status_code == 404
    publish = await client.patch(
        f"/api/v1/admin/content/pages/{page['id']}", json={"is_published": True}, headers=_auth(admin)
    )
    assert publish.json()["is_published"] is True
    public = await client.get("/api/v1/pages/about-us")
    assert public.status_code == 200
    assert public.json()["seo_title"] == "About Shebliss"

    dup = await client.post("/api/v1/admin/content/pages", json={"title": "About us"}, headers=_auth(admin))
    assert dup.status_code == 400

    assert (await client.delete(f"/api/v1/admin/content/pages/{page['id']}", headers=_auth(admin))).status_code == 204
    assert (await client.get("/api/v1/pages/about-us")).status_code == 404


async def test_policy_pages_listed_only_when_published(client: AsyncClient):
    from app.db.models import Page

    async with test_session_factory() as db:
        db.add_all([
            Page(title="Refund Policy", slug="refund-policy", body="x", is_published=True),
            Page(title="Privacy Policy", slug="privacy-policy", body="x", is_published=False),
            Page(title="Careers", slug="careers", body="x", is_published=True),
        ])
        await db.commit()
    resp = await client.get("/api/v1/pages/policies")
    assert resp.json() == [{"title": "Refund Policy", "slug": "refund-policy"}]


async def test_menus_resolve_links_and_hide_dead_targets(client: AsyncClient):
    from app.db.models import Page, Product

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    async with test_session_factory() as db:
        live = Page(title="Story", slug="our-story", body="x", is_published=True)
        draft = Page(title="Draft", slug="draft", body="x", is_published=False)
        db.add_all([live, draft])
        await db.commit()
        live_id, draft_id = live.id, draft.id
        category_id = (await db.get(Product, product["id"])).category_id

    assert (await client.get("/api/v1/menus/header")).json() == []

    items = [
        {
            "label": "Plants",
            "link_type": "category",
            "target_id": category_id,
            "children": [
                {"label": "Widget", "link_type": "product", "target_id": product["id"]},
                {"label": "Hidden", "link_type": "page", "target_id": draft_id},
            ],
        },
        {"label": "Our story", "link_type": "page", "target_id": live_id},
        {"label": "Instagram", "link_type": "url", "url": "https://instagram.com/shebliss"},
    ]
    saved = await client.put("/api/v1/admin/content/menus/header", json={"items": items}, headers=_auth(admin))
    assert saved.status_code == 200, saved.text
    assert [i["label"] for i in saved.json()] == ["Plants", "Our story", "Instagram"]

    public = (await client.get("/api/v1/menus/header")).json()
    assert public[0]["href"] == "/category/test-products"
    assert public[0]["children"] == [{"label": "Widget", "href": "/products/widget-product", "children": []}]
    assert public[1]["href"] == "/pages/our-story"
    assert public[2]["href"] == "https://instagram.com/shebliss"

    bad_url = [{"label": "Bad", "link_type": "url", "url": "javascript:alert(1)"}]
    resp = await client.put("/api/v1/admin/content/menus/footer", json={"items": bad_url}, headers=_auth(admin))
    assert resp.status_code == 400
    nested = [{"label": "A", "link_type": "url", "url": "/a", "children": [
        {"label": "B", "link_type": "url", "url": "/b", "children": [{"label": "C", "link_type": "url", "url": "/c"}]}
    ]}]
    assert (await client.put("/api/v1/admin/content/menus/footer", json={"items": nested}, headers=_auth(admin))).status_code in (400, 422)
    assert (await client.get("/api/v1/menus/sidebar")).status_code == 404


async def test_media_library_lists_usage_and_guards_delete(client: AsyncClient, monkeypatch):
    from app.db.models import Page
    from app.services import media_service

    deleted: list[str] = []

    async def fake_upload(file, folder, entity_id=None):
        return f"store/{folder}/x/{file.filename}.webp"

    async def fake_delete(key):
        deleted.append(key)

    monkeypatch.setattr(media_service, "upload_image_file", fake_upload)
    monkeypatch.setattr(media_service, "delete_image_file", fake_delete)

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    from app.db.models import Product

    async with test_session_factory() as db:
        await db.execute(update(Product).where(Product.id == product["id"]).values(images=["store/products/1/a.webp"]))
        await db.commit()

    up1 = await client.post(
        "/api/v1/admin/content/media", files={"image": ("hero", _png(), "image/png")}, headers=_auth(admin)
    )
    up2 = await client.post(
        "/api/v1/admin/content/media", files={"image": ("spare", _png(), "image/png")}, headers=_auth(admin)
    )
    assert up1.status_code == 201, up1.text
    bad = await client.post(
        "/api/v1/admin/content/media", files={"image": ("doc", b"%PDF", "application/pdf")}, headers=_auth(admin)
    )
    assert bad.status_code == 400

    hero_key = up1.json()["key"]
    async with test_session_factory() as db:
        db.add(Page(title="Landing", slug="landing", body=f"![hero](/static/{hero_key})", is_published=True))
        await db.commit()

    listing = (await client.get("/api/v1/admin/content/media", headers=_auth(admin))).json()
    by_key = {m["key"]: m for m in listing["items"]}
    assert by_key["store/products/1/a.webp"]["used_by"] == ["Product: Widget Product"]
    assert by_key["store/products/1/a.webp"]["can_delete"] is False
    assert by_key[hero_key]["used_by"] == ["Page: Landing"]
    assert by_key[up2.json()["key"]]["can_delete"] is True

    unused = (await client.get("/api/v1/admin/content/media", params={"unused": True}, headers=_auth(admin))).json()
    assert [m["key"] for m in unused["items"]] == [up2.json()["key"]]

    in_use = await client.delete("/api/v1/admin/content/media", params={"key": hero_key}, headers=_auth(admin))
    assert in_use.status_code == 409
    not_library = await client.delete(
        "/api/v1/admin/content/media", params={"key": "store/products/1/a.webp"}, headers=_auth(admin)
    )
    assert not_library.status_code == 404
    ok = await client.delete("/api/v1/admin/content/media", params={"key": up2.json()["key"]}, headers=_auth(admin))
    assert ok.status_code == 204
    assert deleted == [up2.json()["key"]]


async def test_invoice_tax_breakup_inclusive_and_interstate(client: AsyncClient):
    from app.db.models import Category, StoreSettings
    from app.services import settings_service

    admin = await _register_and_make_admin(client)
    order_id, product = await _cod_order(client, admin)
    async with test_session_factory() as db:
        await settings_service.get_or_create_settings(db)
        await db.execute(update(StoreSettings).values(
            gstin="23ABCDE1234F1Z5", business_state="Madhya Pradesh", prices_include_gst=True, default_gst_rate=18.0,
        ))
        await db.execute(update(Category).values(hsn_code="0602", gst_rate=5.0))
        await db.commit()

    tax = (await client.get(f"/api/v1/admin/orders/{order_id}/invoice-tax", headers=_auth(admin))).json()
    assert tax["gstin"] == "23ABCDE1234F1Z5"
    line = tax["lines"][0]
    assert line["hsn"] == "0602" and line["rate"] == 5.0
    assert line["taxable_value"] == 569.52
    assert line["tax"] == 28.48
    assert tax["taxable_value"] + tax["total_tax"] == 598.0
    assert tax["supply_type"] == "inter_state"
    assert tax["igst"] == 28.48 and tax["cgst"] == 0

    async with test_session_factory() as db:
        await db.execute(update(Category).values(gst_rate=None, hsn_code=None))
        await db.execute(update(StoreSettings).values(business_state="Maharashtra"))
        await db.commit()
    tax = (await client.get(f"/api/v1/admin/orders/{order_id}/invoice-tax", headers=_auth(admin))).json()
    assert tax["lines"][0]["rate"] == 18.0
    assert tax["supply_type"] == "intra_state"
    assert tax["cgst"] + tax["sgst"] == tax["total_tax"]


async def test_settings_validate_gst_and_integrations(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    ok = await client.patch(
        "/api/v1/settings",
        json={"gstin": "23ABCDE1234F1Z5", "ga4_measurement_id": "G-ABC123XYZ", "gtm_container_id": "GTM-ABCD12",
              "meta_pixel_id": "123456789012345", "search_console_verification": "abcDEF_123-xyz"},
        headers=_auth(admin),
    )
    assert ok.status_code == 200, ok.text
    for field, bad in [
        ("gstin", "NOTAGSTIN"),
        ("ga4_measurement_id", "UA-1234"),
        ("gtm_container_id", "GTM-<script>"),
        ("meta_pixel_id", "12ab"),
        ("search_console_verification", "x\"><script>"),
    ]:
        resp = await client.patch("/api/v1/settings", json={field: bad}, headers=_auth(admin))
        assert resp.status_code == 422, field

    public = (await client.get("/api/v1/settings/public/integrations")).json()
    assert public == {
        "ga4_measurement_id": "G-ABC123XYZ",
        "gtm_container_id": "GTM-ABCD12",
        "meta_pixel_id": "123456789012345",
        "search_console_verification": "abcDEF_123-xyz",
    }


async def test_category_accepts_hsn_and_rate(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    from app.db.models import Product

    async with test_session_factory() as db:
        category_id = (await db.get(Product, product["id"])).category_id
    resp = await client.put(
        f"/api/v1/categories/{category_id}", json={"hsn_code": "0602", "gst_rate": 5}, headers=_auth(admin)
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["hsn_code"] == "0602"
    bad = await client.put(f"/api/v1/categories/{category_id}", json={"hsn_code": "12"}, headers=_auth(admin))
    assert bad.status_code == 422
