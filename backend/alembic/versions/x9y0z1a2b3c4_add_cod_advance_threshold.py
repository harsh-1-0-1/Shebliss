"""add_cod_advance_threshold

Revision ID: x9y0z1a2b3c4
Revises: w8x9y0z1a2b3
Create Date: 2026-12-28 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "x9y0z1a2b3c4"
down_revision: Union[str, Sequence[str], None] = "w8x9y0z1a2b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_threshold", sa.Float(), nullable=False, server_default="500"),
    )
    op.add_column(
        "store_settings",
        sa.Column("cod_advance_above_amount", sa.Float(), nullable=False, server_default="100"),
    )


def downgrade() -> None:
    op.drop_column("store_settings", "cod_advance_above_amount")
    op.drop_column("store_settings", "cod_advance_threshold")
