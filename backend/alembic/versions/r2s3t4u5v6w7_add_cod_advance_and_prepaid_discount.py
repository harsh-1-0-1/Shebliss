"""add_cod_advance_and_prepaid_discount

Revision ID: r2s3t4u5v6w7
Revises: q1r2s3t4u5v6
Create Date: 2026-12-28 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "r2s3t4u5v6w7"
down_revision: Union[str, Sequence[str], None] = "q1r2s3t4u5v6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_type", sa.String(length=10), nullable=False, server_default="percent"),
    )
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_value", sa.Float(), nullable=False, server_default="10"),
    )
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_discount_percent", sa.Float(), nullable=False, server_default="0"),
    )
    op.add_column(
        "store_settings",
        sa.Column("prepaid_discount_percent", sa.Float(), nullable=False, server_default="0"),
    )
    op.add_column("orders", sa.Column("payment_discount_amount", sa.Float(), nullable=False, server_default="0"))
    op.add_column("orders", sa.Column("advance_amount", sa.Float(), nullable=False, server_default="0"))
    op.add_column("orders", sa.Column("advance_paid_amount", sa.Float(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("orders", "advance_paid_amount")
    op.drop_column("orders", "advance_amount")
    op.drop_column("orders", "payment_discount_amount")
    op.drop_column("store_settings", "prepaid_discount_percent")
    op.drop_column("store_settings", "cod_advance_discount_percent")
    op.drop_column("store_settings", "cod_advance_value")
    op.drop_column("store_settings", "cod_advance_type")
    op.drop_column("store_settings", "cod_advance_enabled")
