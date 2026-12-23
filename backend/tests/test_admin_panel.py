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

    hide = await client.patch(
        f"/api/v1/products/{product['id']}/active", json={"is_active": False}, headers=_auth(admin)
    )
    assert hide.status_code == 200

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


async def _set_order(order_id: int, **values) -> None:
    from sqlalchemy import update

    from app.db.models import Order

    async with test_session_factory() as db:
        await db.execute(update(Order).where(Order.id == order_id).values(**values))
        await db.commit()


async def test_fulfil_cod_order_records_tracking_and_timeline(client: AsyncClient, monkeypatch):
    sent: list[str] = []

    async def fake_send(db, order_id, status):
        sent.append(status)

    monkeypatch.setattr("app.services.email_service.send_order_status_email", fake_send)
    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin)

    resp = await client.post(
        f"/api/v1/admin/orders/{order_id}/fulfil",
        json={"courier": "Delhivery", "tracking_number": "DL123", "tracking_url": "https://track.example/DL123"},
        headers=_auth(admin),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "shipped"
    assert body["tracking_number"] == "DL123"
    assert body["shipped_at"]
    assert body["events"][-1]["kind"] == "fulfilment"
    assert sent == ["shipped"]

    update = await client.post(
        f"/api/v1/admin/orders/{order_id}/fulfil",
        json={"courier": "Delhivery", "tracking_number": "DL999"},
        headers=_auth(admin),
    )
    assert update.json()["tracking_number"] == "DL999"
    assert sent == ["shipped"]

    paid = await client.post(f"/api/v1/admin/orders/{order_id}/mark-paid", headers=_auth(admin))
    assert paid.status_code == 200
    assert paid.json()["payment_status"] == "paid"

    note = await client.post(
        f"/api/v1/admin/orders/{order_id}/notes", json={"note": "Gift wrap requested"}, headers=_auth(admin)
    )
    events = note.json()["events"]
    assert [e["kind"] for e in events] == ["fulfilment", "fulfilment", "payment", "note"]
    assert events[-1]["actor"] == "Admin User"

    delivered = await client.put(
        f"/api/v1/admin/orders/{order_id}/status", json={"status": "delivered"}, headers=_auth(admin)
    )
    assert delivered.json()["delivered_at"]
    assert sent == ["shipped", "delivered"]


async def test_fulfil_blocks_unpaid_online_order(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin)
    await _set_order(order_id, payment_method="razorpay")
    resp = await client.post(
        f"/api/v1/admin/orders/{order_id}/fulfil",
        json={"courier": "Delhivery", "tracking_number": "X"},
        headers=_auth(admin),
    )
    assert resp.status_code == 400


async def test_refund_calls_razorpay_and_records(client: AsyncClient, monkeypatch):
    from app.db.models import PaymentStatus

    calls: list[tuple[str, int]] = []

    async def fake_refund(payment_id, amount_paise, order_id):
        calls.append((payment_id, amount_paise))
        return {"id": f"rfnd_{len(calls)}", "amount": amount_paise}

    monkeypatch.setattr("app.services.admin_order_service._create_razorpay_refund", fake_refund)
    monkeypatch.setattr("app.core.config.settings.RAZORPAY_KEY_ID", "key")
    monkeypatch.setattr("app.core.config.settings.RAZORPAY_KEY_SECRET", "secret")
    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin, quantity=1)
    await _set_order(order_id, payment_method="razorpay", payment_status=PaymentStatus.PAID, payment_id="pay_1")

    detail = (await client.get(f"/api/v1/admin/orders/{order_id}", headers=_auth(admin))).json()
    total = detail["total_amount"]

    too_much = await client.post(
        f"/api/v1/admin/orders/{order_id}/refund", json={"amount": total + 1}, headers=_auth(admin)
    )
    assert too_much.status_code == 400
    assert calls == []

    partial = await client.post(
        f"/api/v1/admin/orders/{order_id}/refund", json={"amount": 100, "reason": "Late"}, headers=_auth(admin)
    )
    assert partial.status_code == 200, partial.text
    body = partial.json()
    assert body["payment_status"] == "partially_refunded"
    assert body["partial_refund_amount"] == 100
    assert len(body["refunds"]) == 1
    assert body["events"][-1]["kind"] == "refund"
    assert calls == [("pay_1", 10000)]

    rest = await client.post(
        f"/api/v1/admin/orders/{order_id}/refund", json={"amount": round(total - 100, 2)}, headers=_auth(admin)
    )
    assert rest.json()["payment_status"] == "refunded"


async def test_order_filters_export_and_abandoned(client: AsyncClient):
    from datetime import datetime, timedelta, timezone

    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin)

    to_fulfil = await client.get("/api/v1/admin/orders", params={"status": "to_fulfil"}, headers=_auth(admin))
    assert [o["id"] for o in to_fulfil.json()["items"]] == [order_id]

    by_phone = await client.get("/api/v1/admin/orders", params={"search": "Test User"}, headers=_auth(admin))
    assert by_phone.json()["total"] == 1

    online = await client.get("/api/v1/admin/orders", params={"payment_method": "razorpay"}, headers=_auth(admin))
    assert online.json()["total"] == 0

    future = await client.get("/api/v1/admin/orders", params={"date_from": "2099-01-01"}, headers=_auth(admin))
    assert future.json()["total"] == 0

    export = await client.get("/api/v1/admin/orders/export", headers=_auth(admin))
    assert export.status_code == 200
    assert export.headers["content-type"].startswith("text/csv")
    lines = export.text.strip().splitlines()
    assert lines[0].lstrip("﻿").startswith("Order,")
    assert lines[1].startswith(f"{order_id},")

    abandoned = (await client.get("/api/v1/admin/abandoned-checkouts", headers=_auth(admin))).json()
    assert abandoned["total"] == 0
    await _set_order(
        order_id, payment_method="razorpay", created_at=datetime.now(timezone.utc) - timedelta(hours=2)
    )
    abandoned = (await client.get("/api/v1/admin/abandoned-checkouts", headers=_auth(admin))).json()
    assert [o["id"] for o in abandoned["items"]] == [order_id]


async def _add_order(source_id: int, *, days_ago: int, total: float, quantity: int, status=None, paid: bool = True) -> int:
    from datetime import datetime, timedelta, timezone

    from app.db.models import Order, OrderItem, OrderStatus, PaymentStatus

    async with test_session_factory() as db:
        source = (await db.execute(select(Order).where(Order.id == source_id))).scalar_one()
        item = (await db.execute(select(OrderItem).where(OrderItem.order_id == source_id))).scalars().first()
        order = Order(
            user_id=source.user_id,
            address_id=source.address_id,
            status=status or OrderStatus.CONFIRMED,
            total_amount=total,
            subtotal=total,
            discount_amount=0.0,
            payment_method="razorpay",
            payment_status=PaymentStatus.PAID if paid else PaymentStatus.PENDING,
            created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
        )
        db.add(order)
        await db.flush()
        db.add(OrderItem(order_id=order.id, product_id=item.product_id, quantity=quantity, unit_price=total / quantity))
        await db.commit()
        return order.id


async def _mark_paid(order_id: int) -> None:
    from sqlalchemy import update

    from app.db.models import Order, PaymentStatus

    async with test_session_factory() as db:
        await db.execute(update(Order).where(Order.id == order_id).values(payment_status=PaymentStatus.PAID))
        await db.commit()


async def test_dashboard_compares_with_previous_period(client: AsyncClient):
    from app.db.models import OrderStatus

    admin = await _register_and_make_admin(client)
    order_id, product, _ = await _place_cod_order(client, admin, quantity=2)
    await _mark_paid(order_id)
    await _add_order(order_id, days_ago=10, total=299.0, quantity=1)
    await _add_order(order_id, days_ago=0, total=1000.0, quantity=4, status=OrderStatus.CANCELLED, paid=False)
    await _add_order(order_id, days_ago=40, total=5000.0, quantity=5)

    resp = await client.get("/api/v1/admin/dashboard", params={"range": "7d"}, headers=_auth(admin))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    m = data["metrics"]

    assert m["revenue"] == {"value": 673.0, "previous": 299.0, "change_pct": 125.1}
    assert m["orders"] == {"value": 1, "previous": 1, "change_pct": 0.0}
    assert m["items_sold"] == {"value": 2, "previous": 1, "change_pct": 100.0}
    assert m["average_order_value"]["value"] == 673.0
    assert m["new_customers"]["previous"] == 0
    assert m["new_customers"]["change_pct"] is None

    assert len(data["series"]) == 7
    assert data["series"][-1]["date"] == data["date_to"]
    assert data["series"][-1] == {"date": data["date_to"], "revenue": 673.0, "orders": 1}
    assert sum(d["orders"] for d in data["series"]) == 1

    assert [(p["id"], p["quantity"], p["revenue"]) for p in data["top_products"]] == [(product["id"], 2, 598.0)]


async def test_dashboard_custom_range(client: AsyncClient):
    from datetime import date, timedelta

    admin = await _register_and_make_admin(client)
    order_id, _, _ = await _place_cod_order(client, admin)
    await _mark_paid(order_id)
    await _add_order(order_id, days_ago=40, total=500.0, quantity=1)

    today = date.today()
    params = {
        "range": "custom",
        "date_from": str(today - timedelta(days=45)),
        "date_to": str(today - timedelta(days=30)),
    }
    resp = await client.get("/api/v1/admin/dashboard", params=params, headers=_auth(admin))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert len(data["series"]) == 16
    assert data["previous_to"] == str(today - timedelta(days=46))
    assert data["metrics"]["revenue"]["value"] == 500.0
    assert data["metrics"]["revenue"]["change_pct"] is None


@pytest.mark.parametrize(
    "params",
    [
        {"range": "custom"},
        {"range": "custom", "date_from": "2026-02-10", "date_to": "2026-02-01"},
        {"range": "custom", "date_from": "2024-01-01", "date_to": "2026-01-01"},
    ],
)
async def test_dashboard_rejects_bad_custom_range(client: AsyncClient, params: dict):
    admin = await _register_and_make_admin(client)
    resp = await client.get("/api/v1/admin/dashboard", params=params, headers=_auth(admin))
    assert resp.status_code == 400


async def test_dashboard_requires_admin(client: AsyncClient):
    token = await _register_user(client)
    resp = await client.get("/api/v1/admin/dashboard", headers=_auth(token))
    assert resp.status_code == 403


async def test_resolve_dashboard_range_presets():
    from datetime import date

    from app.services.admin_service import resolve_dashboard_range

    today = date(2026, 3, 15)
    assert resolve_dashboard_range("today", today=today) == (today, today)
    assert resolve_dashboard_range("7d", today=today) == (date(2026, 3, 9), today)
    assert resolve_dashboard_range("90d", today=today) == (date(2025, 12, 16), today)


async def _seed_variant_product(category_product_id: int, stock_map: dict) -> int:
    from app.db.models import Product

    async with test_session_factory() as db:
        base = await db.get(Product, category_product_id)
        p = Product(
            name="Variant Plant", slug="variant-plant", price=499.0, stock_qty=sum(stock_map.values()),
            category_id=base.category_id, images=[], tags=[], is_active=True,
            variants={
                "variant_groups": [{"id": "size", "label": "Size", "options": [
                    {"id": "s", "name": "Small", "price": 0}, {"id": "l", "name": "Large", "price": 100},
                ]}],
                "stock_map": stock_map,
            },
        )
        db.add(p)
        await db.commit()
        return p.id


async def test_product_bulk_hide_restore_and_category(client: AsyncClient):
    from app.db.models import Category, Product

    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    async with test_session_factory() as db:
        cat = Category(name="Pots", slug="pots")
        db.add(cat)
        await db.commit()
        cat_id = cat.id

    hide = await client.post(
        "/api/v1/admin/products/bulk", json={"ids": [product["id"], 9999], "action": "hide"}, headers=_auth(admin)
    )
    assert hide.status_code == 200, hide.text
    assert hide.json() == {"updated": [product["id"]], "skipped": [], "not_found": [9999]}

    restore = await client.post(
        "/api/v1/admin/products/bulk", json={"ids": [product["id"]], "action": "restore"}, headers=_auth(admin)
    )
    assert restore.json()["updated"] == [product["id"]]

    move = await client.post(
        "/api/v1/admin/products/bulk",
        json={"ids": [product["id"]], "action": "set_category", "category_id": cat_id},
        headers=_auth(admin),
    )
    assert move.status_code == 200
    async with test_session_factory() as db:
        p = await db.get(Product, product["id"])
        assert p.is_active is True
        assert p.category_id == cat_id

    bad = await client.post(
        "/api/v1/admin/products/bulk",
        json={"ids": [product["id"]], "action": "set_category", "category_id": 9999},
        headers=_auth(admin),
    )
    assert bad.status_code == 400


async def test_product_bulk_stock_adjust_skips_variant_products(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=5)
    variant_id = await _seed_variant_product(product["id"], {"s": 2, "l": 3})

    resp = await client.post(
        "/api/v1/admin/products/bulk",
        json={"ids": [product["id"], variant_id], "action": "adjust_stock", "stock_delta": -8},
        headers=_auth(admin),
    )
    assert resp.status_code == 200
    assert resp.json()["updated"] == [product["id"]]
    assert resp.json()["skipped"] == [variant_id]
    assert await _product_stock(product["id"]) == 0


async def test_product_export_csv(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    resp = await client.get("/api/v1/admin/products/export", params={"status": "active"}, headers=_auth(admin))
    assert resp.status_code == 200
    assert "attachment" in resp.headers["content-disposition"]
    lines = resp.text.lstrip("﻿").strip().splitlines()
    assert lines[0].startswith("ID,Name,Slug,Category")
    assert lines[1].startswith(f"{product['id']},Widget Product,widget-product,Test Products")


async def test_inventory_list_low_stock_and_update(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin, stock=50)
    variant_id = await _seed_variant_product(product["id"], {"s": 1, "l": 40})

    full = await client.get("/api/v1/admin/inventory", headers=_auth(admin))
    assert full.status_code == 200
    rows = {r["id"]: r for r in full.json()["items"]}
    assert rows[variant_id]["variants"] == [
        {"key": "s", "label": "Small", "stock": 1},
        {"key": "l", "label": "Large", "stock": 40},
    ]

    low = await client.get("/api/v1/admin/inventory", params={"low_stock": True}, headers=_auth(admin))
    assert [r["id"] for r in low.json()["items"]] == [variant_id]

    simple = await client.patch(
        f"/api/v1/admin/inventory/{product['id']}", json={"quantity": 7}, headers=_auth(admin)
    )
    assert simple.status_code == 200
    assert simple.json()["stock_qty"] == 7

    variant = await client.patch(
        f"/api/v1/admin/inventory/{variant_id}", json={"quantity": 10, "variant_key": "s"}, headers=_auth(admin)
    )
    assert variant.status_code == 200
    assert variant.json()["stock_qty"] == 50
    assert variant.json()["variants"][0]["stock"] == 10

    no_key = await client.patch(f"/api/v1/admin/inventory/{variant_id}", json={"quantity": 3}, headers=_auth(admin))
    assert no_key.status_code == 400
    bad_key = await client.patch(
        f"/api/v1/admin/inventory/{variant_id}", json={"quantity": 3, "variant_key": "xl"}, headers=_auth(admin)
    )
    assert bad_key.status_code == 400


async def _seed_reviews(product_id: int) -> list[int]:
    from app.db.models import ProductReview, ReviewStatus

    async with test_session_factory() as db:
        reviews = [
            ProductReview(product_id=product_id, guest_name="Asha", rating=5, title="Lovely", status=ReviewStatus.PENDING),
            ProductReview(product_id=product_id, guest_name="Ravi", rating=2, title="Wilted", status=ReviewStatus.PENDING),
            ProductReview(product_id=product_id, guest_name="Meera", rating=4, status=ReviewStatus.PUBLISHED),
        ]
        db.add_all(reviews)
        await db.commit()
        return [r.id for r in reviews]


async def test_review_moderation(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    product = await _seed_product_and_category(client, admin)
    lovely, wilted, published = await _seed_reviews(product["id"])

    pending = await client.get("/api/v1/admin/reviews", params={"status": "pending"}, headers=_auth(admin))
    assert pending.status_code == 200
    data = pending.json()
    assert {r["id"] for r in data["items"]} == {lovely, wilted}
    assert data["counts"] == {"published": 1, "pending": 2, "rejected": 0}
    assert data["items"][0]["product_name"] == "Widget Product"

    counts = await client.get("/api/v1/admin/counts", headers=_auth(admin))
    assert counts.json()["pending_reviews"] == 2

    approve = await client.post(
        "/api/v1/admin/reviews/bulk", json={"ids": [lovely], "action": "approve"}, headers=_auth(admin)
    )
    assert approve.json() == {"updated": 1}
    reject = await client.post(
        "/api/v1/admin/reviews/bulk", json={"ids": [wilted], "action": "reject"}, headers=_auth(admin)
    )
    assert reject.json() == {"updated": 1}

    public = await client.get(f"/api/v1/products/{product['id']}/reviews")
    assert {r["id"] for r in public.json()["items"]} == {lovely, published}

    search = await client.get("/api/v1/admin/reviews", params={"search": "wilt"}, headers=_auth(admin))
    assert [r["id"] for r in search.json()["items"]] == [wilted]

    delete = await client.post(
        "/api/v1/admin/reviews/bulk", json={"ids": [wilted, published], "action": "delete"}, headers=_auth(admin)
    )
    assert delete.json() == {"updated": 2}
    remaining = await client.get("/api/v1/admin/reviews", headers=_auth(admin))
    assert [r["id"] for r in remaining.json()["items"]] == [lovely]


async def test_customer_detail_note_tags_and_export(client: AsyncClient):
    admin = await _register_and_make_admin(client)
    order_id, _, token = await _place_cod_order(client, admin, quantity=2)
    await _mark_paid(order_id)
    me = await client.get("/api/v1/auth/me", headers=_auth(token))
    user_id = me.json()["id"]

    detail = await client.get(f"/api/v1/admin/customers/{user_id}", headers=_auth(admin))
    assert detail.status_code == 200, detail.text
    data = detail.json()
    assert data["orders_count"] == 1
    assert data["total_spent"] == 673.0
    assert data["orders"][0]["id"] == order_id
    assert data["orders"][0]["item_count"] == 2
    assert len(data["addresses"]) == 1
    assert data["tags"] == []

    update = await client.patch(
        f"/api/v1/admin/customers/{user_id}",
        json={"admin_note": "Prefers evening delivery", "tags": ["VIP", " wholesale ", "vip"]},
        headers=_auth(admin),
    )
    assert update.status_code == 200, update.text
    assert update.json()["tags"] == ["vip", "wholesale"]
    assert update.json()["admin_note"] == "Prefers evening delivery"

    bad = await client.patch(f"/api/v1/admin/customers/{user_id}", json={"tags": ["<b>"]}, headers=_auth(admin))
    assert bad.status_code == 400

    tagged = await client.get("/api/v1/admin/users", params={"tag": "vip"}, headers=_auth(admin))
    assert [u["id"] for u in tagged.json()["items"]] == [user_id]
    assert tagged.json()["items"][0]["total_spent"] == 673.0
    none = await client.get("/api/v1/admin/users", params={"tag": "retail"}, headers=_auth(admin))
    assert none.json()["items"] == []

    tags = await client.get("/api/v1/admin/customers/tags", headers=_auth(admin))
    assert tags.json() == {"tags": ["vip", "wholesale"]}

    export = await client.get("/api/v1/admin/customers/export", params={"tag": "vip"}, headers=_auth(admin))
    lines = export.text.lstrip("﻿").strip().splitlines()
    assert lines[0] == "Name,Email,Phone,Orders,Total spent,Created,Tags"
    assert len(lines) == 2
    assert lines[1].endswith('"vip, wholesale"')
    assert ",1,673.0," in lines[1]

    missing = await client.get("/api/v1/admin/customers/99999", headers=_auth(admin))
    assert missing.status_code == 404


async def test_phase4_routes_require_admin(client: AsyncClient):
    token = await _register_user(client)
    for method, url in [
        ("get", "/api/v1/admin/inventory"),
        ("get", "/api/v1/admin/reviews"),
        ("get", "/api/v1/admin/customers/1"),
        ("get", "/api/v1/admin/products/export"),
    ]:
        resp = await getattr(client, method)(url, headers=_auth(token))
        assert resp.status_code == 403, url
