import httpx
from loguru import logger

from app.utils.redis import cache_get, cache_set

_LOOKUP_URL = "https://api.postalpincode.in/pincode/{pincode}"
_CACHE_TTL = 30 * 24 * 3600


async def lookup(pincode: str) -> dict:
    key = f"pincode:{pincode}"
    cached = await cache_get(key)
    if cached is not None:
        return cached
    try:
        async with httpx.AsyncClient(timeout=6) as client:
            resp = await client.get(_LOOKUP_URL.format(pincode=pincode))
            resp.raise_for_status()
            payload = resp.json()
    except Exception as exc:
        logger.warning("PIN code lookup failed for {}: {}", pincode, exc)
        return {"pincode": pincode, "checked": False, "found": False}

    entry = payload[0] if isinstance(payload, list) and payload else {}
    offices = entry.get("PostOffice") or []
    if entry.get("Status") != "Success" or not offices:
        result = {"pincode": pincode, "found": False}
        await cache_set(key, result, ttl=24 * 3600)
        return result

    first = offices[0]
    district = first.get("District") or None
    result = {
        "pincode": pincode,
        "found": True,
        "city": district,
        "state": first.get("State") or None,
        "district": district,
        "areas": sorted({o.get("Name") for o in offices if o.get("Name")})[:30],
    }
    await cache_set(key, result, ttl=_CACHE_TTL)
    return result
