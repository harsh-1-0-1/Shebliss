import pytest
from httpx import AsyncClient

from app.core.security import create_access_token
from tests.conftest import (
    REGULAR_USER,
    _register_and_make_admin,
    _register_user,
    _seed_address,
    _seed_category,
    _seed_product_and_category,
)

pytestmark = pytest.mark.asyncio


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def test_product_shows_under_additional_categories(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    bridal = await _seed_category(client, admin, "Bridal")
    gifts = await _seed_category(client, admin, "Gift Sets")

    resp = await client.put(
        f"/api/v1/products/{product['id']}",
        json={"additional_category_ids": [bridal["id"], gifts["id"], bridal["id"]]},
        headers=_auth(admin),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["additional_category_ids"] == sorted([bridal["id"], gifts["id"]])

    for slug in (bridal["slug"], gifts["slug"]):
        listed = await client.get("/api/v1/products", params={"category_slug": slug})
        assert [p["id"] for p in listed.json()["items"]] == [product["id"]]

    resp = await client.put(
        f"/api/v1/products/{product['id']}",
        json={"category_id": bridal["id"]},
        headers=_auth(admin),
    )
    assert resp.json()["category_id"] == bridal["id"]
    assert resp.json()["additional_category_ids"] == [gifts["id"]]

    bad = await client.put(
        f"/api/v1/products/{product['id']}",
        json={"additional_category_ids": [99999]},
        headers=_auth(admin),
    )
    assert bad.status_code == 400


async def test_product_tips_round_trip(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)

    resp = await client.put(
        f"/api/v1/products/{product['id']}",
        json={
            "care_tips": ["  Keep away from   water ", ""],
            "styling_tips": ["Pair with a saree"],
            "shipping_info": "  Ships in 2 days ",
            "more_info": "Gold-tone brass",
        },
        headers=_auth(admin),
    )
    assert resp.status_code == 200, resp.text

    public = await client.get(f"/api/v1/products/{product['slug']}")
    assert public.json()["care_tips"] == ["Keep away from water"]
    assert public.json()["styling_tips"] == ["Pair with a saree"]
    assert public.json()["shipping_info"] == "Ships in 2 days"
    assert public.json()["more_info"] == "Gold-tone brass"

    cleared = await client.put(
        f"/api/v1/products/{product['id']}", json={"shipping_info": "  "}, headers=_auth(admin)
    )
    assert cleared.json()["shipping_info"] is None
    assert cleared.json()["more_info"] == "Gold-tone brass"


async def test_deleting_product_cleans_links(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    extra = await _seed_category(client, admin, "Bridal")
    await client.put(
        f"/api/v1/products/{product['id']}",
        json={"additional_category_ids": [extra["id"]]},
        headers=_auth(admin),
    )
    section = await client.post(
        "/api/v1/home-sections/admin",
        json={"title": "Festive picks", "product_ids": [product["id"]]},
        headers=_auth(admin),
    )
    assert section.status_code == 201, section.text

    resp = await client.delete(f"/api/v1/products/{product['id']}", headers=_auth(admin))
    assert resp.status_code == 204

    sections = await client.get("/api/v1/home-sections/admin", headers=_auth(admin))
    assert sections.json()[0]["products"] == []
    delete_cat = await client.delete(f"/api/v1/categories/{extra['id']}", headers=_auth(admin))
    assert delete_cat.status_code in (200, 204), delete_cat.text


async def test_home_sections_crud_and_storefront(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)

    first = await client.post(
        "/api/v1/home-sections/admin",
        json={"title": "  Bridal   edit ", "subtitle": "For the big day", "product_ids": [product["id"]]},
        headers=_auth(admin),
    )
    assert first.status_code == 201, first.text
    assert first.json()["title"] == "Bridal edit"
    second = await client.post(
        "/api/v1/home-sections/admin",
        json={"title": "Empty", "product_ids": []},
        headers=_auth(admin),
    )
    hidden = await client.post(
        "/api/v1/home-sections/admin",
        json={"title": "Hidden", "is_active": False, "product_ids": [product["id"]]},
        headers=_auth(admin),
    )

    public = await client.get("/api/v1/home-sections")
    assert [s["title"] for s in public.json()] == ["Bridal edit"]
    assert public.json()[0]["products"][0]["id"] == product["id"]

    ids = [hidden.json()["id"], second.json()["id"], first.json()["id"]]
    reorder = await client.patch("/api/v1/home-sections/admin/reorder", json={"ids": ids}, headers=_auth(admin))
    assert reorder.status_code == 204
    shown = await client.put(
        f"/api/v1/home-sections/admin/{hidden.json()['id']}", json={"is_active": True}, headers=_auth(admin)
    )
    assert shown.status_code == 200
    public = await client.get("/api/v1/home-sections")
    assert [s["title"] for s in public.json()] == ["Hidden", "Bridal edit"]

    stale = await client.patch("/api/v1/home-sections/admin/reorder", json={"ids": ids[:2]}, headers=_auth(admin))
    assert stale.status_code == 409

    unknown = await client.put(
        f"/api/v1/home-sections/admin/{first.json()['id']}", json={"product_ids": [999]}, headers=_auth(admin)
    )
    assert unknown.status_code == 400

    removed = await client.delete(f"/api/v1/home-sections/admin/{first.json()['id']}", headers=_auth(admin))
    assert removed.status_code == 204

    user = await _register_user(client)
    forbidden = await client.get("/api/v1/home-sections/admin", headers=_auth(user))
    assert forbidden.status_code == 403


async def test_change_password(client: AsyncClient):
    token = await _register_user(client)

    wrong = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "nope-nope", "new_password": "BrandNew123!"},
        headers=_auth(token),
    )
    assert wrong.status_code == 400

    ok = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": REGULAR_USER["password"], "new_password": "BrandNew123!"},
        headers=_auth(token),
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["access_token"]

    old = await client.post(
        "/api/v1/auth/login", json={"email": REGULAR_USER["email"], "password": REGULAR_USER["password"]}
    )
    assert old.status_code == 401
    new = await client.post("/api/v1/auth/login", json={"email": REGULAR_USER["email"], "password": "BrandNew123!"})
    assert new.status_code == 200


async def test_passwordless_account_can_set_password(client: AsyncClient):
    guest = await client.post(
        "/api/v1/auth/guest", json={"email": "guest@example.com", "full_name": "Guest Buyer"}
    )
    user_id = (await client.get("/api/v1/auth/me", headers=_auth(guest.json()["access_token"]))).json()["id"]
    token = create_access_token(user_id)
    me = await client.get("/api/v1/auth/me", headers=_auth(token))
    assert me.json()["has_password"] is False

    resp = await client.post(
        "/api/v1/auth/change-password", json={"new_password": "FirstPass123!"}, headers=_auth(token)
    )
    assert resp.status_code == 200, resp.text
    login = await client.post("/api/v1/auth/login", json={"email": "guest@example.com", "password": "FirstPass123!"})
    assert login.status_code == 200


async def test_guest_checkout_cannot_set_password(client: AsyncClient):
    guest = await client.post(
        "/api/v1/auth/guest", json={"email": "guest@example.com", "full_name": "Guest Buyer"}
    )
    assert guest.json()["refresh_token"] == ""
    resp = await client.post(
        "/api/v1/auth/change-password",
        json={"new_password": "FirstPass123!"},
        headers=_auth(guest.json()["access_token"]),
    )
    assert resp.status_code == 403
    login = await client.post("/api/v1/auth/login", json={"email": "guest@example.com", "password": "FirstPass123!"})
    assert login.status_code == 401


async def test_guest_checkout_with_existing_email_does_not_open_account(client: AsyncClient):
    owner = await _register_user(client)
    old_address = await _seed_address(client, owner)

    guest = await client.post(
        "/api/v1/auth/guest",
        json={"email": REGULAR_USER["email"].upper(), "full_name": "Someone Else", "phone": "9000000000"},
    )
    assert guest.status_code == 200, guest.text
    token = guest.json()["access_token"]

    me = (await client.get("/api/v1/auth/me", headers=_auth(token))).json()
    assert me["is_guest"] is True
    assert me["full_name"] == ""
    assert (await client.get("/api/v1/addresses", headers=_auth(token))).json() == []
    assert (await client.get("/api/v1/orders", headers=_auth(token))).json()["total"] == 0
    assert (await client.delete(f"/api/v1/addresses/{old_address['id']}", headers=_auth(token))).status_code == 403
    assert (await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": None, "new_password": "Hijack123!"},
        headers=_auth(token),
    )).status_code == 403

    reused = await client.post(
        "/api/v1/orders/direct-checkout",
        json={"address_id": old_address["id"], "items": [], "payment_method": "cod"},
        headers=_auth(token),
    )
    assert reused.status_code in (400, 422)

    new_address = await _seed_address(client, token)
    listed = (await client.get("/api/v1/addresses", headers=_auth(token))).json()
    assert [a["id"] for a in listed] == [new_address["id"]]
    assert listed[0]["is_default"] is False

    owner_me = (await client.get("/api/v1/auth/me", headers=_auth(owner))).json()
    assert owner_me["full_name"] == REGULAR_USER["full_name"]
    assert owner_me["phone"] is None
