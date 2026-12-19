from pydantic import BaseModel, Field, field_serializer


class CategoryCreate(BaseModel):
    name: str
    parent_id: int | None = None
    is_active: bool = True
    image_url: str | None = None
    sort_order: int = 0
    hsn_code: str | None = Field(None, pattern=r"^[0-9]{4,8}$")
    gst_rate: float | None = Field(None, ge=0, le=28)


class CategoryUpdate(BaseModel):
    name: str | None = None
    parent_id: int | None = None
    image_url: str | None = None
    is_active: bool | None = None
    sort_order: int | None = None
    hsn_code: str | None = Field(None, pattern=r"^[0-9]{4,8}$")
    gst_rate: float | None = Field(None, ge=0, le=28)


class CategoryResponse(BaseModel):
    id: int
    name: str
    slug: str
    parent_id: int | None
    image_url: str | None
    is_active: bool
    sort_order: int
    hsn_code: str | None = None
    gst_rate: float | None = None

    model_config = {"from_attributes": True}

    @field_serializer("image_url")
    def serialize_image_url(self, val: str | None) -> str | None:
        from app.utils.image_upload import resolve_image_url
        return resolve_image_url(val)



class CategoryTree(CategoryResponse):
    children: list["CategoryTree"] = []
