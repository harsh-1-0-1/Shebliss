from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.db.models import Coupon, CouponType
from app.utils.discount_pricing import AppliedDiscount, PriceLine, choose_discounts, compute_discount
from tests.conftest import (
    _register_and_make_admin,
    _register_user,
    _seed_address,
    _seed_category,
    _seed_product_and_category,
    test_session_factory,
)

pytestmark = pytest.mark.asyncio


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _coupon(**kw) -> Coupon:
    base = dict(
        id=1, code="X", method="code", kind="amount", scope="order", scope_ids=None,
        discount_type=CouponType.PERCENT, value=10, max_discount_amount=None,
        buy_quantity=None, get_quantity=None,
    )
    base.update(kw)
    return Coupon(**base)


def _applied(cid: int, amount: float, *, automatic: bool, combinable: bool = False) -> AppliedDiscount:
    return AppliedDiscount(cid, f"d{cid}", None if automatic else f"C{cid}", amount, False, combinable, automatic)


async def test_engine_scopes_caps_and_bxgy():
    lines = [PriceLine(1, 10, 500.0, 1), PriceLine(2, 20, 100.0, 3)]
    assert compute_discount(_coupon(value=10), lines) == (80.0, False)
    assert compute_discount(_coupon(value=10, max_discount_amount=50), lines) == (50.0, False)
    assert compute_discount(_coupon(scope="products", scope_ids=[2], value=50), lines) == (150.0, False)
    assert compute_discount(_coupon(scope="categories", scope_ids=[10]), lines, {10}) == (50.0, False)
    assert compute_discount(_coupon(scope="products", scope_ids=[99]), lines) is None
    assert compute_discount(_coupon(discount_type=CouponType.FIXED, value=2000), lines) == (800.0, False)
    assert compute_discount(_coupon(kind="free_shipping", value=0), lines) == (0.0, True)

    bxgy = _coupon(kind="bxgy", buy_quantity=2, get_quantity=1, value=100)
    assert compute_discount(bxgy, lines) == (100.0, False)
    half = _coupon(kind="bxgy", buy_quantity=1, get_quantity=1, value=50)
    assert compute_discount(half, lines) == (100.0, False)
    assert compute_discount(bxgy, [PriceLine(1, 10, 500.0, 2)]) is None


async def test_engine_best_automatic_and_combining():
    code = _applied(1, 50, automatic=False)
    small, big = _applied(2, 30, automatic=True), _applied(3, 80, automatic=True)
    assert choose_discounts(None, [small, big]) == [big]
    assert choose_discounts(code, [small, big]) == [big]
    assert choose_discounts(code, [small]) == [code]

    stack_code = _applied(4, 50, automatic=False, combinable=True)
    stack_auto = _applied(5, 30, automatic=True, combinable=True)
    assert choose_discounts(stack_code, [stack_auto, _applied(6, 60, automatic=True)]) == [stack_auto, stack_code]
    assert choose_discounts(None, []) == []


async def _create(client: AsyncClient, admin: str, expected: int = 201, **body) -> dict:
    resp = await client.post("/api/v1/admin/coupons", json=body, headers=_auth(admin))
    assert resp.status_code == expected, resp.text
    return resp.json()


async def test_admin_discount_validation_and_status(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    await _create(client, admin, 422, method="automatic", value=10)
    await _create(client, admin, 422, code="SCOPED", value=10, scope="products")
    await _create(client, admin, 422, code="BXGY", kind="bxgy", value=100)
    await _create(client, admin, 422, code="BIG", value=150)

    now = datetime.now(timezone.utc)
    later = await _create(client, admin, code="LATER", value=5, valid_from=(now + timedelta(days=2)).isoformat())
    old = await _create(client, admin, code="OLD", value=5, valid_until=(now - timedelta(days=2)).isoformat())
    ship = await _create(client, admin, method="automatic", title="Free shipping over 500", kind="free_shipping",
                         min_order_amount=500)
    assert later["status"] == "scheduled"
    assert old["status"] == "expired"
    assert ship["code"] is None and ship["value"] == 0 and ship["status"] == "active"

    bad_update = await client.put(f"/api/v1/admin/coupons/{later['id']}", json={"value": 0}, headers=_auth(admin))
    assert bad_update.status_code == 400
    ok_update = await client.put(f"/api/v1/admin/coupons/{later['id']}", json={"valid_from": None}, headers=_auth(admin))
    assert ok_update.status_code == 200
    assert ok_update.json()["status"] == "active"


async def _second_product(base_product_id: int, *, price: float, category_id: int | None = None) -> int:
    from app.db.models import Product

    async with test_session_factory() as db:
        base = await db.get(Product, base_product_id)
        p = Product(
            name=f"Pot {price}", slug=f"pot-{int(price)}", price=price, stock_qty=50,
            category_id=category_id or base.category_id, images=[], tags=[], is_active=True,
        )
        db.add(p)
        await db.commit()
        return p.id


async def test_quote_applies_automatic_and_reports_code_conflicts(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    await _create(client, admin, method="automatic", title="Winter sale", value=20)
    await _create(client, admin, code="TEN", value=10)
    await _create(client, admin, code="STACK", value=10, combinable=True)

    items = [{"product_id": product["id"], "quantity": 2}]
    auto = (await client.post("/api/v1/coupons/quote", json={"items": items})).json()
    assert auto["subtotal"] == 598.0
    assert [(d["label"], d["amount"], d["automatic"]) for d in auto["discounts"]] == [("Winter sale", 119.6, True)]
    assert auto["total"] == 553.4
    assert auto["shipping"] == 75.0

    conflict = (await client.post("/api/v1/coupons/quote", json={"items": items, "coupon_code": "ten"})).json()
    assert [d["label"] for d in conflict["discounts"]] == ["Winter sale"]
    assert conflict["code_applied"] is False
    assert "can't be combined" in conflict["message"]

    bad = (await client.post("/api/v1/coupons/quote", json={"items": items, "coupon_code": "NOPE"})).json()
    assert bad["code_error"] == "Invalid coupon code"
    assert bad["discount_total"] == 119.6

    async with test_session_factory() as db:
        await db.execute(update(Coupon).where(Coupon.title == "Winter sale").values(combinable=True))
        await db.commit()
    stacked = (await client.post("/api/v1/coupons/quote", json={"items": items, "coupon_code": "STACK"})).json()
    assert [d["label"] for d in stacked["discounts"]] == ["Winter sale", "STACK"]
    assert stacked["discount_total"] == 179.4


async def test_category_scope_includes_child_collections(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    parent = await _seed_category(client, admin, "Planters")
    child = await _seed_category(client, admin, "Ceramic", parent_id=parent["id"])
    pot = await _second_product(product["id"], price=200.0, category_id=child["id"])
    await _create(client, admin, code="POTS", value=50, scope="categories", scope_ids=[parent["id"]])

    items = [{"product_id": product["id"], "quantity": 1}, {"product_id": pot, "quantity": 1}]
    quote = (await client.post("/api/v1/coupons/quote", json={"items": items, "coupon_code": "POTS"})).json()
    assert quote["discount_total"] == 100.0

    only_plant = [{"product_id": product["id"], "quantity": 1}]
    miss = (await client.post("/api/v1/coupons/quote", json={"items": only_plant, "coupon_code": "POTS"})).json()
    assert miss["code_error"] == "This coupon doesn't apply to the items in your cart"


async def _checkout(client: AsyncClient, token: str, product_id: int, quantity: int, code: str | None = None):
    address = await _seed_address(client, token)
    cart = await client.post(
        "/api/v1/cart/items", json={"product_id": product_id, "quantity": quantity}, headers=_auth(token)
    )
    assert cart.status_code == 201, cart.text
    return await client.post(
        "/api/v1/orders/checkout",
        json={"address_id": address["id"], "cart_id": cart.json()["id"], "payment_method": "cod", "coupon_code": code},
        headers=_auth(token),
    )


async def test_checkout_records_bxgy_and_once_per_customer(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=20)
    offer = await _create(client, admin, code="B2G1", kind="bxgy", buy_quantity=2, get_quantity=1, value=100,
                          once_per_customer=True, usage_limit=10)
    token = await _register_user(client)

    first = await _checkout(client, token, product["id"], 3, "b2g1")
    assert first.status_code == 201, first.text
    order = (await client.get(f"/api/v1/orders/{first.json()['order_id']}", headers=_auth(token))).json()
    assert order["discount_amount"] == 299.0
    assert order["total_amount"] == 673.0
    assert order["coupon_code"] == "B2G1"
    assert order["discount_lines"][0]["coupon_id"] == offer["id"]

    second = await _checkout(client, token, product["id"], 3, "B2G1")
    assert second.status_code == 400
    assert "already used" in second.json()["detail"]

    listed = (await client.get("/api/v1/admin/coupons", headers=_auth(admin))).json()
    assert next(c for c in listed if c["id"] == offer["id"])["times_used"] == 1


async def test_checkout_applies_automatic_discount_without_code(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    await _create(client, admin, method="automatic", title="Flat 100 off", discount_type="fixed", value=100,
                  min_order_amount=500)
    token = await _register_user(client)
    resp = await _checkout(client, token, product["id"], 2)
    assert resp.status_code == 201, resp.text
    order = (await client.get(f"/api/v1/orders/{resp.json()['order_id']}", headers=_auth(token))).json()
    assert order["discount_amount"] == 100.0
    assert order["total_amount"] == 573.0
    assert order["coupon_code"] == "Flat 100 off"


async def _enable_reminders(delay: int = 2) -> None:
    from app.db.models import StoreSettings
    from app.services import settings_service

    async with test_session_factory() as db:
        await settings_service.get_or_create_settings(db)
        await db.execute(
            update(StoreSettings).values(abandoned_cart_reminders_enabled=True, abandoned_cart_delay_hours=delay)
        )
        await db.commit()


@pytest.fixture
def sent_emails(monkeypatch):
    from app.services import email_service

    sent: list[tuple[str, list]] = []

    async def fake_send(to_email, name, items, link):
        sent.append((to_email, items))
        return True

    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    monkeypatch.setattr(email_service, "send_abandoned_cart_email", fake_send)
    return sent


async def _age_cart(token: str, client: AsyncClient, hours: int) -> int:
    from app.db.models import Cart

    cart_id = (await client.get("/api/v1/cart", headers=_auth(token))).json()["id"]
    async with test_session_factory() as db:
        await db.execute(
            update(Cart).where(Cart.id == cart_id).values(updated_at=datetime.now(timezone.utc) - timedelta(hours=hours))
        )
        await db.commit()
    return cart_id


async def test_cart_reminders_send_once_when_enabled(client: AsyncClient, sent_emails):
    from app.db.models import Cart
    from app.services import reminder_service

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    token = await _register_user(client)
    await client.post("/api/v1/cart/items", json={"product_id": product["id"], "quantity": 2}, headers=_auth(token))
    cart_id = await _age_cart(token, client, 3)

    async with test_session_factory() as db:
        assert await reminder_service.run_reminders(db) == {"carts": 0, "orders": 0}

    await _enable_reminders(delay=2)
    async with test_session_factory() as db:
        assert await reminder_service.run_reminders(db) == {"carts": 1, "orders": 0}
        await db.commit()
    assert sent_emails[0][1] == [("Widget Product", 2)]

    async with test_session_factory() as db:
        assert await reminder_service.run_reminders(db) == {"carts": 0, "orders": 0}
        cart = await db.get(Cart, cart_id)
        assert cart.reminder_sent_at is not None
    assert len(sent_emails) == 1


async def test_fresh_cart_is_not_reminded(client: AsyncClient, sent_emails):
    from app.services import reminder_service

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    token = await _register_user(client)
    await client.post("/api/v1/cart/items", json={"product_id": product["id"], "quantity": 1}, headers=_auth(token))
    await _enable_reminders(delay=2)
    async with test_session_factory() as db:
        assert await reminder_service.run_reminders(db) == {"carts": 0, "orders": 0}
    assert sent_emails == []


async def test_unpaid_order_reminder_and_manual_send(client: AsyncClient, sent_emails):
    from app.db.models import Order, PaymentStatus
    from app.services import reminder_service

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    token = await _register_user(client)
    resp = await _checkout(client, token, product["id"], 1)
    order_id = resp.json()["order_id"]
    async with test_session_factory() as db:
        await db.execute(
            update(Order).where(Order.id == order_id).values(
                payment_method="razorpay",
                payment_status=PaymentStatus.PENDING,
                created_at=datetime.now(timezone.utc) - timedelta(hours=5),
            )
        )
        await db.commit()

    await _enable_reminders(delay=2)
    async with test_session_factory() as db:
        assert await reminder_service.run_reminders(db) == {"carts": 0, "orders": 1}
        await db.commit()

    listed = (await client.get("/api/v1/admin/abandoned-checkouts", headers=_auth(admin))).json()
    assert listed["items"][0]["reminder_sent_at"] is not None

    manual = await client.post(f"/api/v1/admin/abandoned-checkouts/{order_id}/remind", headers=_auth(admin))
    assert manual.status_code == 200, manual.text
    assert len(sent_emails) == 2

    async with test_session_factory() as db:
        await db.execute(update(Order).where(Order.id == order_id).values(payment_status=PaymentStatus.PAID))
        await db.commit()
    paid = await client.post(f"/api/v1/admin/abandoned-checkouts/{order_id}/remind", headers=_auth(admin))
    assert paid.status_code == 400


async def test_reminder_settings_round_trip(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    resp = await client.patch(
        "/api/v1/settings",
        json={"abandoned_cart_reminders_enabled": True, "abandoned_cart_delay_hours": 6},
        headers=_auth(admin),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["abandoned_cart_reminders_enabled"] is True
    assert resp.json()["abandoned_cart_delay_hours"] == 6
    bad = await client.patch("/api/v1/settings", json={"abandoned_cart_delay_hours": 0}, headers=_auth(admin))
    assert bad.status_code == 422


async def test_newsletter_subscribe_unsubscribe_and_admin(client: AsyncClient):
    from app.db.models import NewsletterSubscriber

    first = await client.post("/api/v1/newsletter/subscribe", json={"email": "Fan@Example.com"})
    assert first.status_code == 200, first.text
    again = await client.post("/api/v1/newsletter/subscribe", json={"email": "fan@example.com"})
    assert again.status_code == 200
    invalid = await client.post("/api/v1/newsletter/subscribe", json={"email": "not-an-email"})
    assert invalid.status_code == 422

    async with test_session_factory() as db:
        rows = (await db.execute(select(NewsletterSubscriber))).scalars().all()
        assert [r.email for r in rows] == ["fan@example.com"]
        token = rows[0].token

    unsub = await client.get("/api/v1/newsletter/unsubscribe", params={"token": token})
    assert unsub.status_code == 200
    assert "unsubscribed" in unsub.text
    unknown = await client.get("/api/v1/newsletter/unsubscribe", params={"token": "x" * 20})
    assert unknown.status_code == 404

    admin = await _register_and_make_admin(client)
    active = (await client.get("/api/v1/admin/newsletter", headers=_auth(admin))).json()
    assert active["items"] == [] and active["active_total"] == 0
    everyone = (await client.get("/api/v1/admin/newsletter", params={"status": "all"}, headers=_auth(admin))).json()
    assert everyone["items"][0]["unsubscribed_at"] is not None

    await client.post("/api/v1/newsletter/subscribe", json={"email": "fan@example.com", "source": "checkout"})
    export = await client.get("/api/v1/admin/newsletter/export", headers=_auth(admin))
    lines = export.text.lstrip("﻿").strip().splitlines()
    assert lines[0].startswith("Email,Source,Subscribed")
    assert lines[1].startswith("fan@example.com,checkout,")

    user = await _register_user(client)
    assert (await client.get("/api/v1/admin/newsletter", headers=_auth(user))).status_code == 403
