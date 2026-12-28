"""add_return_policy_to_settings

Revision ID: q1r2s3t4u5v6
Revises: p0q1r2s3t4u5
Create Date: 2026-12-28 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "q1r2s3t4u5v6"
down_revision: Union[str, Sequence[str], None] = "p0q1r2s3t4u5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_RETURN_POLICY = (
    "Please record a clear, uncut opening (unboxing) video when you open your parcel. "
    "For any return, replacement or damage claim, share this video with Shebliss on WhatsApp "
    "or by email within 48 hours of delivery. Requests without an opening video, or sent after "
    "48 hours, cannot be accepted."
)


def upgrade() -> None:
    op.add_column(
        "store_settings",
        sa.Column("return_policy_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(
        "store_settings",
        sa.Column("return_policy_text", sa.Text(), nullable=False, server_default=DEFAULT_RETURN_POLICY),
    )


def downgrade() -> None:
    op.drop_column("store_settings", "return_policy_text")
    op.drop_column("store_settings", "return_policy_enabled")
