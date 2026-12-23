"""order_item_snapshot_and_archive

Revision ID: o9p0q1r2s3t4
Revises: n8o9p0q1r2s3
Create Date: 2026-12-23 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "o9p0q1r2s3t4"
down_revision: Union[str, Sequence[str], None] = "n8o9p0q1r2s3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _product_fk_names() -> list[str]:
    inspector = sa.inspect(op.get_bind())
    return [
        fk["name"]
        for fk in inspector.get_foreign_keys("order_items")
        if fk.get("referred_table") == "products" and fk.get("name")
    ]


def upgrade() -> None:
    op.add_column("order_items", sa.Column("product_name", sa.String(length=255), nullable=True))
    op.add_column("order_items", sa.Column("product_slug", sa.String(length=255), nullable=True))
    op.add_column("order_items", sa.Column("category_id", sa.Integer(), nullable=True))
    op.add_column("orders", sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_orders_archived_at", "orders", ["archived_at"])

    op.execute(
        """
        UPDATE order_items AS oi
        SET product_name = p.name,
            product_slug = p.slug,
            category_id = p.category_id,
            resolved_image_url = COALESCE(oi.resolved_image_url, (p.images::jsonb ->> 0))
        FROM products AS p
        WHERE oi.product_id = p.id
        """
    )

    for name in _product_fk_names():
        op.drop_constraint(name, "order_items", type_="foreignkey")
    op.alter_column("order_items", "product_id", existing_type=sa.Integer(), nullable=True)
    op.create_foreign_key(
        "order_items_product_id_fkey", "order_items", "products", ["product_id"], ["id"], ondelete="SET NULL"
    )


def downgrade() -> None:
    for name in _product_fk_names():
        op.drop_constraint(name, "order_items", type_="foreignkey")
    op.create_foreign_key("order_items_product_id_fkey", "order_items", "products", ["product_id"], ["id"])
    op.drop_index("ix_orders_archived_at", table_name="orders")
    op.drop_column("orders", "archived_at")
    op.drop_column("order_items", "category_id")
    op.drop_column("order_items", "product_slug")
    op.drop_column("order_items", "product_name")
