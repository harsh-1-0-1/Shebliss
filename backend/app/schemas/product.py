import uuid
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field, field_serializer, field_validator


class VariantOption(BaseModel):
    """A single option within a variant group (e.g., '4 Inch' at ₹1499)."""
    id: str = Field(default_factory=lambda: f"opt_{uuid.uuid4().hex[:8]}")
    name: str = Field(min_length=1)
    price: float = Field(ge=0)
    cost: Optional[float] = Field(default=None, ge=0)
    stock: int = Field(ge=0, default=0)
    images: Optional[List[str]] = None  # relative keys, resolved to URLs in serializer
    color_hex: Optional[str] = None     # hex colour for colour-type variant swatches (e.g. "#ff0000")

    model_config = {"extra": "allow"}   # preserve any future fields without stripping them

    @field_validator("name")
    @classmethod
    def name_must_not_be_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Option name cannot be empty")
        return v.strip()


class VariantGroup(BaseModel):
    """A variant type (e.g., 'Select Size' with options '4 Inch', '5 Inch')."""
    id: str = Field(default_factory=lambda: f"vg_{uuid.uuid4().hex[:8]}")
    label: str = Field(min_length=1)
    required: bool = True
    # When true, the storefront renders EVERY defined option in this group regardless
    # of per-combination stock (e.g. always show Small/Medium/Large); colour groups
    # without this flag keep hiding out-of-stock options. Independent of `required`.
    always_show_options: bool = False
    options: List[VariantOption] = Field(min_length=1)

    model_config = {"extra": "allow"}

    @field_validator("label")
    @classmethod
    def label_must_not_be_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Group label cannot be empty")
        return v.strip()

    @field_validator("options")
    @classmethod
    def validate_options(cls, v: List[VariantOption]) -> List[VariantOption]:
        if not v:
            raise ValueError("Each variant group must have at least one option")
        # Check for duplicate option IDs
        option_ids = [opt.id for opt in v]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("Duplicate option IDs within variant group")
        return v


class ProductVariantsNew(BaseModel):
    """New flexible variant structure - replaces old colors/pot_types/sizes."""
    variant_groups: List[VariantGroup] = []
    default_image: Optional[str] = None  # relative key, resolved to URL in serializer
    # Combo image map: keyed by "optId1__optId2__..." joining one optId per group in order.
    # Values are lists of relative image keys, resolved to URLs in the serializer.
    image_map: Optional[dict] = None
    # Per-combination stock map (dense): keyed by the same "optId1__optId2__..." combo
    # key, one row for EVERY cartesian combination (including 0). This is the source of
    # truth for availability/reservation on variant_groups products; options[].stock is
    # retained only as the migration source.
    stock_map: Optional[dict] = None

    model_config = {"extra": "allow"}


class FAQItem(BaseModel):
    """A single FAQ entry."""
    question: str
    answer: str


MAX_TIPS = 12
MAX_TIP_LENGTH = 300


def normalize_tips(tips: list[str] | None) -> list[str] | None:
    if tips is None:
        return None
    cleaned = [" ".join(t.split()) for t in tips if t and t.strip()]
    if len(cleaned) > MAX_TIPS:
        raise ValueError(f"Add at most {MAX_TIPS} tips")
    if any(len(t) > MAX_TIP_LENGTH for t in cleaned):
        raise ValueError(f"Each tip must be {MAX_TIP_LENGTH} characters or fewer")
    return cleaned


MAX_INFO_LENGTH = 3000


def normalize_info(text: str | None) -> str | None:
    if text is None:
        return None
    cleaned = text.strip()
    if len(cleaned) > MAX_INFO_LENGTH:
        raise ValueError(f"Keep this text to {MAX_INFO_LENGTH} characters or fewer")
    return cleaned


class ProductCreate(BaseModel):
    name: str
    description: str | None = None
    price: float = Field(gt=0)
    original_price: float | None = None
    cost_price: float | None = Field(default=None, ge=0)
    stock_qty: int = 0
    category_id: int
    additional_category_ids: list[int] = []
    tags: list[str] = []
    badge: str | None = None
    is_active: bool = True
    variants: dict | None = None
    faqs: Optional[List[FAQItem]] = None
    care_tips: list[str] | None = None
    styling_tips: list[str] | None = None
    shipping_info: str | None = None
    more_info: str | None = None

    @field_validator("care_tips", "styling_tips")
    @classmethod
    def validate_tips(cls, v: list[str] | None) -> list[str] | None:
        return normalize_tips(v)

    @field_validator("shipping_info", "more_info")
    @classmethod
    def validate_info(cls, v: str | None) -> str | None:
        return normalize_info(v)

    @field_validator("variants")
    @classmethod
    def validate_variants_structure(cls, v: dict | None) -> dict | None:
        return validate_variant_structure(v)


class ProductUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    price: float | None = Field(default=None, gt=0)
    original_price: float | None = None
    cost_price: float | None = Field(default=None, ge=0)
    stock_qty: int | None = None
    category_id: int | None = None
    additional_category_ids: list[int] | None = None
    images: list[str] | None = None
    tags: list[str] | None = None
    badge: str | None = None
    is_active: bool | None = None
    # null  → field omitted from update (existing variants are preserved).
    # {}    → explicitly clear all variant data.
    # {...} → replace variants with the provided structure.
    variants: dict | None = None
    faqs: Optional[List[FAQItem]] = None
    care_tips: list[str] | None = None
    styling_tips: list[str] | None = None
    shipping_info: str | None = None
    more_info: str | None = None

    @field_validator("care_tips", "styling_tips")
    @classmethod
    def validate_tips(cls, v: list[str] | None) -> list[str] | None:
        return normalize_tips(v)

    @field_validator("shipping_info", "more_info")
    @classmethod
    def validate_info(cls, v: str | None) -> str | None:
        return normalize_info(v)

    @field_validator("variants")
    @classmethod
    def validate_variants_structure(cls, v: dict | None) -> dict | None:
        return validate_variant_structure(v)


class ProductActiveUpdate(BaseModel):
    is_active: bool


class ProductResponse(BaseModel):
    id: int
    name: str
    slug: str
    description: str | None
    price: float
    original_price: float | None
    stock_qty: int
    category_id: int
    additional_category_ids: list[int] = []
    images: list[str]
    tags: list[str]
    badge: str | None
    is_active: bool
    created_at: datetime
    variants: dict | None = None
    faqs: Optional[List[dict]] = None
    care_tips: list[str] = []
    styling_tips: list[str] = []
    shipping_info: str | None = None
    more_info: str | None = None
    # ⚠️ NOTE on variants field image storage:
    # Despite field names like "image_url", variants store RELATIVE KEYS in the database
    # (e.g. "products/42/abc.webp"), NOT full URLs.
    # The serializer below resolves them to full URLs in API responses.

    model_config = {"from_attributes": True}

    @field_validator("care_tips", "styling_tips", mode="before")
    @classmethod
    def default_tips(cls, v: list[str] | None) -> list[str]:
        return v or []

    @field_serializer("images")
    def serialize_images(self, images: list[str]) -> list[str]:
        from app.utils.image_upload import resolve_image_url
        return [resolve_image_url(img) for img in images] if images else []

    @field_serializer("variants")
    def serialize_variants(self, variants: dict | None) -> dict | None:
        from app.utils.image_upload import resolve_variants_images
        from app.utils.variant_pricing import strip_variant_costs
        return resolve_variants_images(strip_variant_costs(variants))


class AdminProductResponse(ProductResponse):
    cost_price: float | None = None

    @field_serializer("variants")
    def serialize_variants(self, variants: dict | None) -> dict | None:
        from app.utils.image_upload import resolve_variants_images
        return resolve_variants_images(variants)


def validate_variant_structure(variants: dict | None) -> dict | None:
    """Validate and normalize variant structure (both old and new formats).

    Generates IDs for any groups/options that don't have them.
    Returns normalized structure or None.
    """
    if not variants:
        return None

    # Check if it's the new format
    if "variant_groups" in variants:
        try:
            # Validate using Pydantic model
            validated = ProductVariantsNew.model_validate(variants)
            return validated.model_dump()
        except Exception as e:
            raise ValueError(f"Invalid variant groups structure: {str(e)}")

    # Old format - still supported for now but should be migrated
    return variants


class ProductListResponse(BaseModel):
    items: list[ProductResponse]
    total: int
    page: int
    pages: int
    limit: int


class AdminProductListResponse(BaseModel):
    items: list[AdminProductResponse]
    total: int
    page: int
    pages: int
    limit: int
