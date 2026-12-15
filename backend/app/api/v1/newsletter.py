import html

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.session import get_db
from app.schemas.newsletter import NewsletterSubscribeRequest
from app.services import newsletter_service

router = APIRouter(prefix="/newsletter", tags=["newsletter"])


@router.post("/subscribe")
@limiter.limit("10/hour")
async def subscribe(
    request: Request,
    body: NewsletterSubscribeRequest,
    db: AsyncSession = Depends(get_db),
):
    await newsletter_service.subscribe(db, body.email, body.source or "footer")
    return {"ok": True, "message": "Thanks for subscribing!"}


@router.get("/unsubscribe", response_class=HTMLResponse)
async def unsubscribe(
    token: str = Query(..., min_length=10, max_length=64),
    db: AsyncSession = Depends(get_db),
):
    subscriber = await newsletter_service.unsubscribe(db, token)
    message = (
        f"{html.escape(subscriber.email)} has been unsubscribed. You won't receive our newsletter any more."
        if subscriber
        else "This unsubscribe link is not valid."
    )
    home = html.escape(settings.SITE_URL or "/")
    return HTMLResponse(
        f"""<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Unsubscribe</title></head>
<body style="font-family:Arial,sans-serif;background:#f6f7f4;color:#111827;margin:0;padding:48px 16px;">
<div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;">
<h1 style="font-size:20px;margin:0 0 12px;">{html.escape(settings.APP_NAME)}</h1>
<p style="line-height:1.6;">{message}</p>
<p><a href="{home}" style="color:#1B4332;font-weight:bold;">Back to the store</a></p>
</div></body></html>""",
        status_code=200 if subscriber else 404,
    )
