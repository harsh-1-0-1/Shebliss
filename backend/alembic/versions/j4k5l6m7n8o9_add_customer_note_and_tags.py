"""add_customer_note_and_tags

Revision ID: j4k5l6m7n8o9
Revises: i3j4k5l6m7n8
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "j4k5l6m7n8o9"
down_revision: Union[str, Sequence[str], None] = "i3j4k5l6m7n8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("admin_note", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("tags", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "tags")
    op.drop_column("users", "admin_note")
