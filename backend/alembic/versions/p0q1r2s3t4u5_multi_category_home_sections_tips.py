"""multi_category_home_sections_tips

Revision ID: p0q1r2s3t4u5
Revises: o9p0q1r2s3t4
Create Date: 2026-12-23 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "p0q1r2s3t4u5"
down_revision: Union[str, Sequence[str], None] = "o9p0q1r2s3t4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "product_categories",
        sa.Column("product_id", sa.Integer(), nullable=False),
        sa.Column("category_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("product_id", "category_id"),
    )
    op.create_index("ix_product_categories_category_id", "product_categories", ["category_id"])

    op.create_table(
        "home_sections",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("subtitle", sa.String(length=255), nullable=True),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_home_sections_id", "home_sections", ["id"])

    op.create_table(
        "home_section_products",
        sa.Column("section_id", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.ForeignKeyConstraint(["section_id"], ["home_sections.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("section_id", "product_id"),
    )
    op.create_index("ix_home_section_products_product_id", "home_section_products", ["product_id"])

    op.add_column("products", sa.Column("care_tips", sa.JSON(), nullable=True))
    op.add_column("products", sa.Column("styling_tips", sa.JSON(), nullable=True))
    op.add_column("products", sa.Column("shipping_info", sa.Text(), nullable=True))
    op.add_column("products", sa.Column("more_info", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "more_info")
    op.drop_column("products", "shipping_info")
    op.drop_column("products", "styling_tips")
    op.drop_column("products", "care_tips")
    op.drop_index("ix_home_section_products_product_id", table_name="home_section_products")
    op.drop_table("home_section_products")
    op.drop_index("ix_home_sections_id", table_name="home_sections")
    op.drop_table("home_sections")
    op.drop_index("ix_product_categories_category_id", table_name="product_categories")
    op.drop_table("product_categories")
