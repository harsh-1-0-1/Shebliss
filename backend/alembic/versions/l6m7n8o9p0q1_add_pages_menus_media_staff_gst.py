"""add_pages_menus_media_staff_gst

Revision ID: l6m7n8o9p0q1
Revises: k5l6m7n8o9p0
Create Date: 2026-12-15 00:00:00.000000

"""
from datetime import datetime, timezone
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "l6m7n8o9p0q1"
down_revision: Union[str, Sequence[str], None] = "k5l6m7n8o9p0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY_PAGES = [
    ("Refund Policy", "refund-policy"),
    ("Privacy Policy", "privacy-policy"),
    ("Terms of Service", "terms-of-service"),
    ("Shipping Policy", "shipping-policy"),
]


def upgrade() -> None:
    op.add_column("users", sa.Column("is_staff", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("categories", sa.Column("hsn_code", sa.String(length=10), nullable=True))
    op.add_column("categories", sa.Column("gst_rate", sa.Float(), nullable=True))

    for name, column in [
        ("gstin", sa.String(length=15)),
        ("business_legal_name", sa.String(length=255)),
        ("business_address", sa.Text()),
        ("business_state", sa.String(length=100)),
        ("ga4_measurement_id", sa.String(length=30)),
        ("gtm_container_id", sa.String(length=30)),
        ("meta_pixel_id", sa.String(length=30)),
        ("search_console_verification", sa.String(length=100)),
    ]:
        op.add_column("store_settings", sa.Column(name, column, nullable=False, server_default=""))
    op.add_column(
        "store_settings", sa.Column("prices_include_gst", sa.Boolean(), nullable=False, server_default=sa.true())
    )
    op.add_column(
        "store_settings", sa.Column("default_gst_rate", sa.Float(), nullable=False, server_default="18")
    )

    pages = op.create_table(
        "pages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("slug", sa.String(length=255), nullable=False),
        sa.Column("body", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_published", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("seo_title", sa.String(length=255), nullable=True),
        sa.Column("seo_description", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pages_id", "pages", ["id"])
    op.create_index("ix_pages_slug", "pages", ["slug"], unique=True)

    op.create_table(
        "menu_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("menu", sa.String(length=20), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("link_type", sa.String(length=20), nullable=False),
        sa.Column("target_id", sa.Integer(), nullable=True),
        sa.Column("url", sa.String(length=500), nullable=True),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["parent_id"], ["menu_items.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_menu_items_id", "menu_items", ["id"])
    op.create_index("ix_menu_items_menu_parent", "menu_items", ["menu", "parent_id"])

    op.create_table(
        "media_assets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=512), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=True),
        sa.Column("content_type", sa.String(length=100), nullable=True),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_media_assets_id", "media_assets", ["id"])
    op.create_index("ix_media_assets_key", "media_assets", ["key"], unique=True)

    now = datetime.now(timezone.utc)
    op.bulk_insert(
        pages,
        [
            {
                "title": title,
                "slug": slug,
                "body": f"Replace this text with your {title.lower()}, then publish the page.",
                "is_published": False,
                "created_at": now,
                "updated_at": now,
            }
            for title, slug in POLICY_PAGES
        ],
    )


def downgrade() -> None:
    op.drop_index("ix_media_assets_key", table_name="media_assets")
    op.drop_index("ix_media_assets_id", table_name="media_assets")
    op.drop_table("media_assets")
    op.drop_index("ix_menu_items_menu_parent", table_name="menu_items")
    op.drop_index("ix_menu_items_id", table_name="menu_items")
    op.drop_table("menu_items")
    op.drop_index("ix_pages_slug", table_name="pages")
    op.drop_index("ix_pages_id", table_name="pages")
    op.drop_table("pages")

    for name in [
        "default_gst_rate",
        "prices_include_gst",
        "search_console_verification",
        "meta_pixel_id",
        "gtm_container_id",
        "ga4_measurement_id",
        "business_state",
        "business_address",
        "business_legal_name",
        "gstin",
    ]:
        op.drop_column("store_settings", name)
    op.drop_column("categories", "gst_rate")
    op.drop_column("categories", "hsn_code")
    op.drop_column("users", "is_staff")
