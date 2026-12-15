from pydantic import BaseModel, Field


class NotificationReadRequest(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=200)
