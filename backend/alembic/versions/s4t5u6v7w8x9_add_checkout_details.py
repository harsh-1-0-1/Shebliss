"""add_checkout_details

Revision ID: s4t5u6v7w8x9
Revises: r2s3t4u5v6w7
Create Date: 2026-12-28 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "s4t5u6v7w8x9"
down_revision: Union[str, Sequence[str], None] = "r2s3t4u5v6w7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("addresses", sa.Column("landmark", sa.String(length=255), nullable=True))
    op.add_column("addresses", sa.Column("alt_phone", sa.String(length=20), nullable=True))
    op.add_column("addresses", sa.Column("address_type", sa.String(length=20), nullable=True))
    op.add_column("orders", sa.Column("checkout_details", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "checkout_details")
    op.drop_column("addresses", "address_type")
    op.drop_column("addresses", "alt_phone")
    op.drop_column("addresses", "landmark")
