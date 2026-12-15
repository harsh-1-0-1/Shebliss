"""add_discount_rules_reminders_newsletter

Revision ID: k5l6m7n8o9p0
Revises: j4k5l6m7n8o9
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "k5l6m7n8o9p0"
down_revision: Union[str, Sequence[str], None] = "j4k5l6m7n8o9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("coupons") as batch_op:
        batch_op.alter_column("code", existing_type=sa.String(length=50), nullable=True)
        batch_op.add_column(sa.Column("title", sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column("method", sa.String(length=20), nullable=False, server_default="code"))
        batch_op.add_column(sa.Column("kind", sa.String(length=20), nullable=False, server_default="amount"))
        batch_op.add_column(sa.Column("scope", sa.String(length=20), nullable=False, server_default="order"))
        batch_op.add_column(sa.Column("scope_ids", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("once_per_customer", sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column("combinable", sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column("buy_quantity", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("get_quantity", sa.Integer(), nullable=True))

    op.create_table(
        "coupon_redemptions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("coupon_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("order_id", sa.Integer(), nullable=True),
        sa.Column("amount", sa.Float(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["coupon_id"], ["coupons.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_coupon_redemptions_id", "coupon_redemptions", ["id"])
    op.create_index("ix_coupon_redemptions_coupon_user", "coupon_redemptions", ["coupon_id", "user_id"])

    op.create_table(
        "newsletter_subscribers",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("source", sa.String(length=50), nullable=True),
        sa.Column("token", sa.String(length=64), nullable=False),
        sa.Column("subscribed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("unsubscribed_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_newsletter_subscribers_id", "newsletter_subscribers", ["id"])
    op.create_index("ix_newsletter_subscribers_email", "newsletter_subscribers", ["email"], unique=True)
    op.create_index("ix_newsletter_subscribers_token", "newsletter_subscribers", ["token"], unique=True)

    op.add_column("orders", sa.Column("discount_lines", sa.JSON(), nullable=True))
    op.add_column("orders", sa.Column("reminder_sent_at", sa.DateTime(timezone=True), nullable=True))

    op.add_column("carts", sa.Column("created_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("carts", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("carts", sa.Column("reminder_sent_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE carts SET created_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP")

    op.add_column(
        "store_settings",
        sa.Column("abandoned_cart_reminders_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "store_settings",
        sa.Column("abandoned_cart_delay_hours", sa.Integer(), nullable=False, server_default="4"),
    )


def downgrade() -> None:
    op.drop_column("store_settings", "abandoned_cart_delay_hours")
    op.drop_column("store_settings", "abandoned_cart_reminders_enabled")

    op.drop_column("carts", "reminder_sent_at")
    op.drop_column("carts", "updated_at")
    op.drop_column("carts", "created_at")

    op.drop_column("orders", "reminder_sent_at")
    op.drop_column("orders", "discount_lines")

    op.drop_index("ix_newsletter_subscribers_token", table_name="newsletter_subscribers")
    op.drop_index("ix_newsletter_subscribers_email", table_name="newsletter_subscribers")
    op.drop_index("ix_newsletter_subscribers_id", table_name="newsletter_subscribers")
    op.drop_table("newsletter_subscribers")

    op.drop_index("ix_coupon_redemptions_coupon_user", table_name="coupon_redemptions")
    op.drop_index("ix_coupon_redemptions_id", table_name="coupon_redemptions")
    op.drop_table("coupon_redemptions")

    op.execute("DELETE FROM coupons WHERE code IS NULL")
    with op.batch_alter_table("coupons") as batch_op:
        batch_op.drop_column("get_quantity")
        batch_op.drop_column("buy_quantity")
        batch_op.drop_column("combinable")
        batch_op.drop_column("once_per_customer")
        batch_op.drop_column("scope_ids")
        batch_op.drop_column("scope")
        batch_op.drop_column("kind")
        batch_op.drop_column("method")
        batch_op.drop_column("title")
        batch_op.alter_column("code", existing_type=sa.String(length=50), nullable=False)
