"""add_blocked_states_to_settings

Revision ID: t5u6v7w8x9y0
Revises: s4t5u6v7w8x9
Create Date: 2026-12-28 00:00:00.000000

"""
import json
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "t5u6v7w8x9y0"
down_revision: Union[str, Sequence[str], None] = "s4t5u6v7w8x9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_BLOCKED = [
    "Jammu and Kashmir",
    "Ladakh",
    "Arunachal Pradesh",
    "Assam",
    "Sikkim",
    "Nagaland",
    "Manipur",
    "Mizoram",
    "Tripura",
    "Meghalaya",
]


def upgrade() -> None:
    op.add_column(
        "store_settings",
        sa.Column("blocked_states", sa.JSON(), nullable=False, server_default=json.dumps(DEFAULT_BLOCKED)),
    )


def downgrade() -> None:
    op.drop_column("store_settings", "blocked_states")
