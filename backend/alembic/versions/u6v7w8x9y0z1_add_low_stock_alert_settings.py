"""add_low_stock_alert_settings

Revision ID: u6v7w8x9y0z1
Revises: t5u6v7w8x9y0
Create Date: 2026-12-28 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "u6v7w8x9y0z1"
down_revision: Union[str, Sequence[str], None] = "t5u6v7w8x9y0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("store_settings", sa.Column("low_stock_threshold", sa.Integer(), nullable=False, server_default="5"))
    op.add_column(
        "store_settings",
        sa.Column("low_stock_email_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(
        "store_settings",
        sa.Column("low_stock_whatsapp_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(
        "store_settings",
        sa.Column("low_stock_alert_email", sa.String(length=500), nullable=False, server_default=""),
    )
    op.add_column(
        "store_settings",
        sa.Column("low_stock_alert_whatsapp", sa.String(length=50), nullable=False, server_default=""),
    )


def downgrade() -> None:
    op.drop_column("store_settings", "low_stock_alert_whatsapp")
    op.drop_column("store_settings", "low_stock_alert_email")
    op.drop_column("store_settings", "low_stock_whatsapp_enabled")
    op.drop_column("store_settings", "low_stock_email_enabled")
    op.drop_column("store_settings", "low_stock_threshold")
