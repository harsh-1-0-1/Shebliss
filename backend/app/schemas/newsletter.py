from datetime import datetime

from pydantic import BaseModel, EmailStr, Field


class NewsletterSubscribeRequest(BaseModel):
    email: EmailStr
    source: str | None = Field(None, max_length=50)


class NewsletterSubscriberOut(BaseModel):
    id: int
    email: str
    source: str | None
    subscribed_at: datetime | None
    unsubscribed_at: datetime | None

    model_config = {"from_attributes": True}


class NewsletterListResponse(BaseModel):
    items: list[NewsletterSubscriberOut]
    total: int
    page: int
    pages: int
    active_total: int
