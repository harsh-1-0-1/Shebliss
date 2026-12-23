from pydantic import BaseModel, Field, field_validator

from app.schemas.product import ProductResponse

MAX_SECTION_PRODUCTS = 24


def _clean_title(value: str) -> str:
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ValueError("Section title is required")
    return cleaned


def _clean_product_ids(value: list[int]) -> list[int]:
    unique = list(dict.fromkeys(value))
    if len(unique) > MAX_SECTION_PRODUCTS:
        raise ValueError(f"A section can hold at most {MAX_SECTION_PRODUCTS} products")
    return unique


class HomeSectionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=255)
    is_active: bool = True
    product_ids: list[int] = []

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        return _clean_title(v)

    @field_validator("product_ids")
    @classmethod
    def validate_product_ids(cls, v: list[int]) -> list[int]:
        return _clean_product_ids(v)


class HomeSectionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None
    product_ids: list[int] | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        return None if v is None else _clean_title(v)

    @field_validator("product_ids")
    @classmethod
    def validate_product_ids(cls, v: list[int] | None) -> list[int] | None:
        return None if v is None else _clean_product_ids(v)


class HomeSectionReorder(BaseModel):
    ids: list[int] = Field(min_length=1)


class HomeSectionProductBrief(BaseModel):
    id: int
    name: str
    slug: str
    price: float
    image: str | None
    is_active: bool


class HomeSectionAdminResponse(BaseModel):
    id: int
    title: str
    subtitle: str | None
    sort_order: int
    is_active: bool
    products: list[HomeSectionProductBrief]


class HomeSectionPublicResponse(BaseModel):
    id: int
    title: str
    subtitle: str | None
    products: list[ProductResponse]
