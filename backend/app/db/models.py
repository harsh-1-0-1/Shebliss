import enum
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    event,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.services.delivery_area_service import DEFAULT_BLOCKED_STATES


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str | None] = mapped_column(String(255), nullable=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    is_staff: Mapped[bool] = mapped_column(Boolean, default=False)
    google_id: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    tags: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    addresses: Mapped[list["Address"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    orders: Mapped[list["Order"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    cart: Mapped["Cart | None"] = relationship(back_populates="user", uselist=False)
    reviews: Mapped[list["ProductReview"]] = relationship(back_populates="user", cascade="all, delete-orphan")


product_categories = Table(
    "product_categories",
    Base.metadata,
    Column("product_id", Integer, ForeignKey("products.id", ondelete="CASCADE"), primary_key=True),
    Column("category_id", Integer, ForeignKey("categories.id", ondelete="CASCADE"), primary_key=True),
    Index("ix_product_categories_category_id", "category_id"),
)


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    parent_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("categories.id"), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    hsn_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    gst_rate: Mapped[float | None] = mapped_column(Float, nullable=True)

    parent: Mapped["Category | None"] = relationship(
        back_populates="children", remote_side="Category.id"
    )
    children: Mapped[list["Category"]] = relationship(back_populates="parent")
    products: Mapped[list["Product"]] = relationship(back_populates="category")


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    price: Mapped[float] = mapped_column(Float, nullable=False)
    original_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    stock_qty: Mapped[int] = mapped_column(Integer, default=0)
    category_id: Mapped[int] = mapped_column(Integer, ForeignKey("categories.id"), nullable=False)
    images: Mapped[list | None] = mapped_column(JSON, default=list)
    tags: Mapped[list | None] = mapped_column(JSON, default=list)
    badge: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    variants: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    faqs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    care_tips: Mapped[list | None] = mapped_column(JSON, nullable=True)
    styling_tips: Mapped[list | None] = mapped_column(JSON, nullable=True)
    shipping_info: Mapped[str | None] = mapped_column(Text, nullable=True)
    more_info: Mapped[str | None] = mapped_column(Text, nullable=True)

    category: Mapped["Category"] = relationship(back_populates="products")
    additional_categories: Mapped[list["Category"]] = relationship(
        secondary=product_categories, lazy="selectin", order_by="Category.id"
    )
    reviews: Mapped[list["ProductReview"]] = relationship(back_populates="product", cascade="all, delete-orphan")

    @property
    def additional_category_ids(self) -> list[int]:
        return [c.id for c in self.additional_categories]


class HomeSection(Base):
    __tablename__ = "home_sections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true(), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    items: Mapped[list["HomeSectionProduct"]] = relationship(
        back_populates="section",
        cascade="all, delete-orphan",
        order_by="HomeSectionProduct.position",
        lazy="selectin",
    )


class HomeSectionProduct(Base):
    __tablename__ = "home_section_products"

    section_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("home_sections.id", ondelete="CASCADE"), primary_key=True
    )
    product_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("products.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    section: Mapped["HomeSection"] = relationship(back_populates="items")


class ReviewStatus(str, enum.Enum):
    PUBLISHED = "published"
    PENDING = "pending"
    REJECTED = "rejected"


class ProductReview(Base):
    __tablename__ = "product_reviews"
    __table_args__ = (
        UniqueConstraint("product_id", "user_id", name="uq_product_reviews_product_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int] = mapped_column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    guest_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str | None] = mapped_column(String(140), nullable=True)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[ReviewStatus] = mapped_column(Enum(ReviewStatus), default=ReviewStatus.PUBLISHED, index=True)
    is_verified_purchase: Mapped[bool] = mapped_column(Boolean, default=False)
    helpful_count: Mapped[int] = mapped_column(Integer, default=0)
    reported_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    product: Mapped["Product"] = relationship(back_populates="reviews")
    user: Mapped["User | None"] = relationship(back_populates="reviews")


class Testimonial(Base):
    __tablename__ = "testimonials"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    quote: Mapped[str] = mapped_column(Text, nullable=False)
    item_purchased: Mapped[str | None] = mapped_column(String(255), nullable=True)
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=True)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Cart(Base):
    __tablename__ = "carts"
    __table_args__ = (
        # Partial unique indexes matching migration a2b3c4d5e6f7.
        # One active cart per user and one per guest session.
        Index("ix_carts_user_id_unique", "user_id", unique=True,
              postgresql_where="user_id IS NOT NULL"),
        Index("ix_carts_session_id_unique", "session_id", unique=True,
              postgresql_where="session_id IS NOT NULL"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    session_id: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=True)
    reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User | None"] = relationship(back_populates="cart")
    items: Mapped[list["CartItem"]] = relationship(back_populates="cart", cascade="all, delete-orphan")


class CartItem(Base):
    __tablename__ = "cart_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    cart_id: Mapped[int] = mapped_column(Integer, ForeignKey("carts.id"), nullable=False)
    product_id: Mapped[int] = mapped_column(Integer, ForeignKey("products.id"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    selected_options: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    cart: Mapped["Cart"] = relationship(back_populates="items")
    product: Mapped["Product"] = relationship()


class OrderStatus(str, enum.Enum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    SHIPPED = "shipped"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"


class PaymentStatus(str, enum.Enum):
    PENDING = "pending"
    PAID = "paid"
    FAILED = "failed"
    REFUNDED = "refunded"
    PARTIALLY_REFUNDED = "partially_refunded"


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)
    status: Mapped[OrderStatus] = mapped_column(Enum(OrderStatus), default=OrderStatus.PENDING)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False)
    payment_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    razorpay_order_id: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    payment_method: Mapped[str] = mapped_column(String(30), nullable=False, default="razorpay")
    payment_status: Mapped[PaymentStatus] = mapped_column(
        Enum(PaymentStatus), default=PaymentStatus.PENDING
    )
    partial_refund_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    address_id: Mapped[int] = mapped_column(Integer, ForeignKey("addresses.id"), nullable=False)
    coupon_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    discount_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    discount_lines: Mapped[list | None] = mapped_column(JSON, nullable=True)
    shipping_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    payment_discount_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    advance_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    advance_paid_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    checkout_details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    courier: Mapped[str | None] = mapped_column(String(100), nullable=True)
    tracking_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    tracking_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    shipped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    user: Mapped["User"] = relationship(back_populates="orders")
    address: Mapped["Address"] = relationship()
    items: Mapped[list["OrderItem"]] = relationship(back_populates="order", cascade="all, delete-orphan")
    refunds: Mapped[list["Refund"]] = relationship(back_populates="order", cascade="all, delete-orphan")
    events: Mapped[list["OrderEvent"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="OrderEvent.created_at"
    )


class OrderEvent(Base):
    __tablename__ = "order_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(Integer, ForeignKey("orders.id"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    actor: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    order: Mapped["Order"] = relationship(back_populates="events")


class OrderItem(Base):
    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(Integer, ForeignKey("orders.id"), nullable=False)
    product_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True
    )
    product_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    product_slug: Mapped[str | None] = mapped_column(String(255), nullable=True)
    category_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)
    unit_cost: Mapped[float | None] = mapped_column(Float, nullable=True)
    selected_options: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    resolved_image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)

    order: Mapped["Order"] = relationship(back_populates="items")
    product: Mapped["Product | None"] = relationship()

    @property
    def display_name(self) -> str:
        if self.product_name:
            return self.product_name
        if self.product is not None:
            return self.product.name
        return f"Product #{self.product_id}" if self.product_id else "Deleted product"


class Refund(Base):
    """Tracks each individual refund event from Razorpay (supports partial refunds)."""
    __tablename__ = "refunds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(Integer, ForeignKey("orders.id"), nullable=False)
    razorpay_refund_id: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)  # in rupees
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    order: Mapped["Order"] = relationship(back_populates="refunds")


class Address(Base):
    __tablename__ = "addresses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    line1: Mapped[str] = mapped_column(String(500), nullable=False)
    line2: Mapped[str | None] = mapped_column(String(500), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    pincode: Mapped[str] = mapped_column(String(10), nullable=False)
    landmark: Mapped[str | None] = mapped_column(String(255), nullable=True)
    alt_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    address_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)

    user: Mapped["User"] = relationship(back_populates="addresses")


class BlogCategory(str, enum.Enum):
    NEWS = "NEWS"
    GUIDES = "GUIDES"
    TIPS = "TIPS"
    STORIES = "STORIES"


class BlogPost(Base):
    __tablename__ = "blog_posts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    excerpt: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    cover_image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    category: Mapped[BlogCategory] = mapped_column(Enum(BlogCategory), nullable=False)
    author_name: Mapped[str] = mapped_column(String(255), nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Banner(Base):
    __tablename__ = "banners"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cta_text: Mapped[str | None] = mapped_column(String(50), nullable=True)
    cta_link: Mapped[str | None] = mapped_column(String(255), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    image_public_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    image_url_mobile: Mapped[str | None] = mapped_column(String(512), nullable=True)
    badge_text: Mapped[str | None] = mapped_column(String(100), nullable=True)
    bg_color: Mapped[str] = mapped_column(String(20), default="#F5F0E8")
    text_color: Mapped[str] = mapped_column(String(20), default="#1B4332")
    position: Mapped[int] = mapped_column(Integer, default=0)
    placement: Mapped[str] = mapped_column(String(20), default="hero")
    target_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    products_tag: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    valid_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), onupdate=_utcnow, nullable=True
    )


class WebhookEvent(Base):
    __tablename__ = "webhook_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    razorpay_event_id: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


# Event listeners for Product model
@event.listens_for(Product, "before_insert")
@event.listens_for(Product, "before_update")
def sync_stock_qty(mapper, connection, target):
    """Derive stock_qty from variants.stock before every write.

    This ensures stock_qty is always the sum of variant stocks, even if
    the client sends an incorrect value or the DB is edited directly via ORM.

    Only applies when variants are present and have a stock dict.
    For non-variant products, the client-sent stock_qty is used as-is.
    """
    if target.variants and "stock" in target.variants:
        target.stock_qty = sum(int(v or 0) for v in target.variants["stock"].values())


class DamageClaimStatus(str, enum.Enum):
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    REPLACEMENT_SHIPPED = "replacement_shipped"
    REFUND_ISSUED = "refund_issued"
    CLOSED = "closed"


class DamageClaim(Base):
    __tablename__ = "damage_claims"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # Human-readable ticket ID generated after insert: STORE-DR-000001
    ticket_id: Mapped[str] = mapped_column(String(20), unique=True, index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    order_id: Mapped[int] = mapped_column(Integer, ForeignKey("orders.id"), nullable=False, index=True)
    # Nullable: one claim covers the whole order in v1; reserved for per-item in v2
    order_item_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("order_items.id"), nullable=True)
    issue_type: Mapped[str] = mapped_column(String(50), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    # JSON array of S3 / local storage keys
    photo_keys: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[DamageClaimStatus] = mapped_column(
        # Persist the enum *values* (lowercase), matching the damageclaimstatus
        # enum type created in the e3f4a5b6c7d8 migration.
        Enum(DamageClaimStatus, values_callable=lambda e: [m.value for m in e]),
        default=DamageClaimStatus.SUBMITTED,
        index=True,
    )
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    user: Mapped["User"] = relationship("User")
    order: Mapped["Order"] = relationship("Order")
    order_item: Mapped["OrderItem | None"] = relationship("OrderItem")


class InquiryStatus(str, enum.Enum):
    NEW = "new"
    UNDER_REVIEW = "review"
    QUOTED = "quoted"
    APPROVED = "approved"
    CANCELLED = "cancelled"


class CorporateInquiry(Base):
    __tablename__ = "corporate_inquiries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    customisation: Mapped[str | None] = mapped_column(Text, nullable=True)
    qty_requested: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[InquiryStatus] = mapped_column(
        Enum(InquiryStatus, values_callable=lambda e: [m.value for m in e]),
        default=InquiryStatus.NEW,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)


class CouponType(str, enum.Enum):
    PERCENT = "percent"
    FIXED = "fixed"


class Coupon(Base):
    __tablename__ = "coupons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str | None] = mapped_column(String(50), unique=True, index=True, nullable=True)
    title: Mapped[str | None] = mapped_column(String(120), nullable=True)
    method: Mapped[str] = mapped_column(String(20), nullable=False, default="code")
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="amount")
    scope: Mapped[str] = mapped_column(String(20), nullable=False, default="order")
    scope_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)
    once_per_customer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    combinable: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    buy_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    get_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    discount_type: Mapped[CouponType] = mapped_column(
        Enum(CouponType, values_callable=lambda e: [m.value for m in e]),
        nullable=False,
    )
    value: Mapped[float] = mapped_column(Float, nullable=False)
    min_order_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    max_discount_amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    usage_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    times_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    valid_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class CouponRedemption(Base):
    __tablename__ = "coupon_redemptions"
    __table_args__ = (Index("ix_coupon_redemptions_coupon_user", "coupon_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    coupon_id: Mapped[int] = mapped_column(Integer, ForeignKey("coupons.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    order_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("orders.id", ondelete="SET NULL"), nullable=True)
    amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class NewsletterSubscriber(Base):
    __tablename__ = "newsletter_subscribers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    source: Mapped[str | None] = mapped_column(String(50), nullable=True)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    subscribed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    unsubscribed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


DEFAULT_RETURN_POLICY = (
    "Please record a clear, uncut opening (unboxing) video when you open your parcel. "
    "For any return, replacement or damage claim, share this video with Shebliss Fashion on WhatsApp "
    "or by email within 48 hours of delivery. Requests without an opening video, or sent after "
    "48 hours, cannot be accepted."
)


class StoreSettings(Base):
    """Single-row table that holds all mutable store configuration.

    The row is always created with id=1 on first access (upsert).
    """
    __tablename__ = "store_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)

    # Store info
    store_name: Mapped[str] = mapped_column(String(255), nullable=False, default="Shebliss Fashion")
    support_email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    support_phone: Mapped[str] = mapped_column(String(50), nullable=False, default="")
    warehouse_address: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # Payments
    cod_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    cod_advance_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    cod_advance_type: Mapped[str] = mapped_column(String(10), nullable=False, default="percent")
    cod_advance_value: Mapped[float] = mapped_column(Float, nullable=False, default=10.0)
    cod_advance_threshold: Mapped[float] = mapped_column(Float, nullable=False, default=500.0)
    cod_advance_above_amount: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    cod_advance_discount_percent: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    prepaid_discount_percent: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

    # Shipping
    free_shipping_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=999)
    flat_shipping_rate: Mapped[int] = mapped_column(Integer, nullable=False, default=75)

    # Notifications
    notify_new_order: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_low_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    low_stock_email_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    low_stock_whatsapp_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    low_stock_alert_email: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    low_stock_alert_whatsapp: Mapped[str] = mapped_column(String(50), nullable=False, default="")
    abandoned_cart_reminders_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    abandoned_cart_delay_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=4)

    gstin: Mapped[str] = mapped_column(String(15), nullable=False, default="")
    business_legal_name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    business_address: Mapped[str] = mapped_column(Text, nullable=False, default="")
    business_state: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    prices_include_gst: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_gst_rate: Mapped[float] = mapped_column(Float, nullable=False, default=18.0)

    ga4_measurement_id: Mapped[str] = mapped_column(String(30), nullable=False, default="")
    gtm_container_id: Mapped[str] = mapped_column(String(30), nullable=False, default="")
    meta_pixel_id: Mapped[str] = mapped_column(String(30), nullable=False, default="")
    search_console_verification: Mapped[str] = mapped_column(String(100), nullable=False, default="")

    blocked_states: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: list(DEFAULT_BLOCKED_STATES))
    return_policy_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    return_policy_text: Mapped[str] = mapped_column(Text, nullable=False, default=DEFAULT_RETURN_POLICY)

    # SEO
    meta_title: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    meta_description: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # Branding
    primary_color: Mapped[str] = mapped_column(String(20), nullable=False, default="#0e4d3a")
    accent_color: Mapped[str] = mapped_column(String(20), nullable=False, default="#1a7a5e")

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class Story(Base):
    __tablename__ = "stories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    video: Mapped[str] = mapped_column(String(500), nullable=False)       # storage key
    thumbnail: Mapped[str | None] = mapped_column(String(500), nullable=True)     # poster frame, optional
    caption: Mapped[str | None] = mapped_column(String(255), nullable=True)        # e.g. small label overlay, optional
    linked_product_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("products.id"), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_placeholder: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    linked_product: Mapped["Product | None"] = relationship("Product")


class AdminNotification(Base):
    __tablename__ = "admin_notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str | None] = mapped_column(String(500), nullable=True)
    link: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class Page(Base):
    __tablename__ = "pages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    seo_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    seo_description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)


class MenuItem(Base):
    __tablename__ = "menu_items"
    __table_args__ = (Index("ix_menu_items_menu_parent", "menu", "parent_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    menu: Mapped[str] = mapped_column(String(20), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    link_type: Mapped[str] = mapped_column(String(20), nullable=False)
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    parent_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("menu_items.id", ondelete="CASCADE"), nullable=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    key: Mapped[str] = mapped_column(String(512), unique=True, index=True, nullable=False)
    filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
