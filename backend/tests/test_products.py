import pytest
from httpx import AsyncClient

from tests.conftest import _seed_category, test_session_factory

PROD_URL = "/api/v1/products"


async def _bulk_seed(client: AsyncClient, admin_token: str, count: int = 5):
    """Seed a category + N products directly in the DB for speed."""
    cat = await _seed_category(client, admin_token, "Test Products")
    cat_id = cat["id"]

    async with test_session_factory() as db:
        from app.db.models import Product
        for i in range(1, count + 1):
            db.add(Product(
                name=f"Product {i}",
                slug=f"product-{i}",
                description=f"A lovely product number {i}",
                price=100.0 + i * 50,
                original_price=200.0 + i * 50,
                stock_qty=10,
                category_id=cat_id,
                images=[f"https://example.com/img{i}.jpg"],
                tags=["featured", "new"] if i % 2 == 0 else ["popular"],
                is_active=True,
            ))
        await db.commit()
    return cat


# ---- Public list with filtering ----------------------------------------

@pytest.mark.asyncio
async def test_list_products_empty(client: AsyncClient):
    resp = await client.get(PROD_URL)
    assert resp.status_code == 200
    assert resp.headers["cache-control"] == "no-cache"
    data = resp.json()
    assert data["items"] == []
    assert data["total"] == 0


@pytest.mark.asyncio
async def test_list_products_pagination(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=5)
    resp = await client.get(PROD_URL, params={"page": 1, "limit": 2})
    data = resp.json()
    assert len(data["items"]) == 2
    assert data["total"] == 5
    assert data["pages"] == 3
    assert data["limit"] == 2


@pytest.mark.asyncio
async def test_list_filter_by_category(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=3)
    resp = await client.get(PROD_URL, params={"category_slug": "test-products"})
    data = resp.json()
    assert data["total"] == 3

    resp2 = await client.get(PROD_URL, params={"category_slug": "nonexistent"})
    assert resp2.json()["total"] == 0


@pytest.mark.asyncio
async def test_list_search(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=5)
    resp = await client.get(PROD_URL, params={"search": "product 3"})
    data = resp.json()
    assert data["total"] == 1
    assert "Product 3" in data["items"][0]["name"]


@pytest.mark.asyncio
async def test_list_price_range(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=5)
    resp = await client.get(PROD_URL, params={"min_price": 200, "max_price": 300})
    data = resp.json()
    for item in data["items"]:
        assert 200 <= item["price"] <= 300


@pytest.mark.asyncio
async def test_list_filter_by_tags(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=5)
    resp = await client.get(PROD_URL, params={"tags": "featured"})
    data = resp.json()
    assert data["total"] == 2
    assert all("featured" in item["tags"] for item in data["items"])


@pytest.mark.asyncio
async def test_list_sort_price_asc(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=5)
    resp = await client.get(PROD_URL, params={"sort_by": "price_asc"})
    prices = [p["price"] for p in resp.json()["items"]]
    assert prices == sorted(prices)


# ---- Single product ----------------------------------------------------

@pytest.mark.asyncio
async def test_get_product_by_slug(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=1)
    resp = await client.get(f"{PROD_URL}/product-1")
    assert resp.status_code == 200
    assert resp.headers["cache-control"] == "no-cache"
    assert resp.json()["slug"] == "product-1"


@pytest.mark.asyncio
async def test_get_product_not_found(client: AsyncClient):
    resp = await client.get(f"{PROD_URL}/no-such-item")
    assert resp.status_code == 404


# ---- Cache hit ---------------------------------------------------------

@pytest.mark.asyncio
async def test_product_list_cache_hit(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=2)
    r1 = await client.get(PROD_URL)
    r2 = await client.get(PROD_URL)
    assert r1.json() == r2.json()


# ---- Admin-only enforcement -------------------------------------------

@pytest.mark.asyncio
async def test_create_product_requires_admin(client: AsyncClient):
    resp = await client.post(PROD_URL, data={"name": "x", "price": "100", "category_id": "1"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_update_product_requires_admin(client: AsyncClient):
    resp = await client.put(f"{PROD_URL}/1", json={"name": "new"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_delete_product_requires_admin(client: AsyncClient):
    resp = await client.delete(f"{PROD_URL}/1")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_variant_image_upload_requires_admin(client: AsyncClient):
    resp = await client.post(
        f"{PROD_URL}/variant-image",
        files={"image": ("item.png", b"fake-image", "image/png")},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_variant_image_upload_rejects_unsupported_file(
    client: AsyncClient, admin_token: str,
):
    resp = await client.post(
        f"{PROD_URL}/variant-image",
        files={"image": ("pot.svg", b"<svg></svg>", "image/svg+xml")},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert resp.status_code == 400
    assert "JPG, PNG, or WEBP" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_create_product_uses_shared_image_storage(
    client: AsyncClient, admin_token: str, monkeypatch,
):
    category = await _seed_category(client, admin_token, "Upload Test Jewellery")
    uploaded_filenames: list[str] = []

    async def fake_upload_image_file(image, folder: str, entity_id=None):
        uploaded_filenames.append(image.filename)
        assert folder == "products"
        assert entity_id is not None
        return f"store/products/{entity_id}/{image.filename}"

    monkeypatch.setattr(
        "app.api.v1.products.upload_image_file", fake_upload_image_file,
    )
    resp = await client.post(
        PROD_URL,
        data={
            "name": "Uploaded Earring",
            "price": "499",
            "category_id": str(category["id"]),
        },
        files={"images": ("earring.webp", b"fake-image", "image/webp")},
        headers={"Authorization": f"Bearer {admin_token}"},
    )

    assert resp.status_code == 201, resp.text
    assert uploaded_filenames == ["earring.webp"]
    assert resp.json()["images"] == [
        f"http://localhost:8000/static/store/products/{resp.json()['id']}/earring.webp"
    ]


@pytest.mark.asyncio
async def test_create_product_keeps_submitted_image_urls(
    client: AsyncClient, admin_token: str,
):
    category = await _seed_category(client, admin_token, "URL Test Jewellery")
    resp = await client.post(
        PROD_URL,
        data={
            "name": "Linked Earring",
            "price": "299",
            "category_id": str(category["id"]),
            "image_urls": '["https://example.com/earring.jpg"]',
        },
        headers={"Authorization": f"Bearer {admin_token}"},
    )

    assert resp.status_code == 201, resp.text
    assert resp.json()["images"] == ["https://example.com/earring.jpg"]


# ---- Soft delete -------------------------------------------------------

@pytest.mark.asyncio
async def test_soft_delete(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=1)
    # Get product id
    resp = await client.get(f"{PROD_URL}/product-1")
    pid = resp.json()["id"]

    del_resp = await client.delete(
        f"{PROD_URL}/{pid}",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert del_resp.status_code == 204

    # Should no longer appear in public list
    list_resp = await client.get(PROD_URL)
    assert list_resp.json()["total"] == 0

    # Slug lookup should 404
    slug_resp = await client.get(f"{PROD_URL}/product-1")
    assert slug_resp.status_code == 404


# ---- Update & Image Upload --------------------------------------------

@pytest.mark.asyncio
async def test_upload_product_image_success(client: AsyncClient, admin_token: str):
    resp = await client.post(
        f"{PROD_URL}/upload-image",
        files={"image": ("earring.png", b"fake-image", "image/png")},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert resp.status_code == 200, resp.text
    assert "url" in resp.json()
    assert "store/products/" in resp.json()["url"]



@pytest.mark.asyncio
async def test_update_product_success(client: AsyncClient, admin_token: str):
    await _bulk_seed(client, admin_token, count=1)
    
    # Get product
    resp = await client.get(f"{PROD_URL}/product-1")
    product = resp.json()
    pid = product["id"]

    # Update product
    update_resp = await client.put(
        f"{PROD_URL}/{pid}",
        json={
            "name": "Updated Product 1",
            "stock_qty": 99,
            "images": ["https://example.com/new-image.jpg"]
        },
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert update_resp.status_code == 200, update_resp.text
    data = update_resp.json()
    assert data["name"] == "Updated Product 1"
    assert data["stock_qty"] == 99
    assert data["images"] == ["https://example.com/new-image.jpg"]


@pytest.mark.asyncio
async def test_update_product_null_variants_does_not_wipe(client: AsyncClient, admin_token: str):
    """PUT with variants=null must leave existing variants untouched.

    Regression test for the race condition where an admin edits only the
    price before variant state finishes loading. The frontend omits `variants`
    from the payload when it wasn't built, but a null value (old behaviour or
    direct API call) must also be a no-op — not a wipe.
    """
    cat = await _seed_category(client, admin_token, "Variants Test")
    variants_payload = {
        "colors": [{"name": "Green", "hex": "#2D6A4F", "slug": "green", "image_url": ""}],
        "pot_types": [{"name": "Type 1", "slug": "type-1", "price_modifier": 45, "image_url": ""}],
        "sizes": [{"name": "Small", "slug": "small", "price_modifier": 0, "description": ""}],
        "default_image": "",
        "image_map": {"green__type-1__small": ["store/products/1/abc.jpg"]},
        "stock": {"green__type-1__small": 10},
    }
    async with test_session_factory() as db:
        from app.db.models import Product
        p = Product(
            name="Variant Earring",
            slug="variant-earring",
            description="desc",
            price=50.0,
            stock_qty=10,
            category_id=cat["id"],
            images=[],
            is_active=True,
            variants=variants_payload,
        )
        db.add(p)
        await db.commit()
        await db.refresh(p)
        pid = p.id

    # Price-only update — variants explicitly null (mirrors old frontend behaviour)
    resp = await client.put(
        f"{PROD_URL}/{pid}",
        json={"price": 99.0, "variants": None},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    # Price changed
    assert data["price"] == 99.0

    # Variants must be completely intact — not wiped (not even partially).
    v = data["variants"]
    assert v is not None

    # Structural data preserved
    assert len(v["colors"]) == 1
    assert v["colors"][0]["name"] == "Green"
    assert len(v["pot_types"]) == 1
    assert v["pot_types"][0]["name"] == "Type 1"
    assert len(v["sizes"]) == 1
    assert v["sizes"][0]["name"] == "Small"

    # Stock preserved
    assert v["stock"] == {"green__type-1__small": 10}

    # image_map preserved — response resolves relative keys to full URLs,
    # so assert on key presence and URL suffix rather than exact raw key
    assert list(v["image_map"].keys()) == ["green__type-1__small"]
    assert v["image_map"]["green__type-1__small"][0].endswith("store/products/1/abc.jpg")


@pytest.mark.asyncio
async def test_cost_price_is_admin_only(client: AsyncClient, admin_token: str):
    cat = await _seed_category(client, admin_token, "Cost Test")
    auth = {"Authorization": f"Bearer {admin_token}"}
    variants = {
        "variant_groups": [{
            "id": "vg_size",
            "label": "Size",
            "options": [
                {"id": "opt_s", "name": "S", "price": 500, "cost": 200},
                {"id": "opt_m", "name": "M", "price": 600},
            ],
        }],
        "stock_map": {"opt_s": 2, "opt_m": 3},
    }
    async with test_session_factory() as db:
        from app.db.models import Product
        p = Product(
            name="Cost Earring", slug="cost-earring", price=500.0, original_price=900.0,
            stock_qty=5, category_id=cat["id"], images=[], is_active=True,
        )
        db.add(p)
        await db.commit()
        await db.refresh(p)
        pid = p.id

    resp = await client.put(f"{PROD_URL}/{pid}", json={"cost_price": 250, "variants": variants}, headers=auth)
    assert resp.status_code == 200, resp.text
    assert resp.json()["cost_price"] == 250
    assert resp.json()["variants"]["variant_groups"][0]["options"][0]["cost"] == 200

    raw = (await client.get(f"{PROD_URL}/admin/{pid}/raw", headers=auth)).json()
    assert raw["cost_price"] == 250

    public = (await client.get(f"{PROD_URL}/cost-earring")).json()
    assert "cost_price" not in public
    assert all("cost" not in o for o in public["variants"]["variant_groups"][0]["options"])
    assert public["original_price"] == 900

    listing = (await client.get(PROD_URL)).json()["items"][0]
    assert "cost_price" not in listing

    negative = await client.put(f"{PROD_URL}/{pid}", json={"cost_price": -1}, headers=auth)
    assert negative.status_code == 422

    cleared = await client.put(f"{PROD_URL}/{pid}", json={"cost_price": None}, headers=auth)
    assert cleared.json()["cost_price"] is None
