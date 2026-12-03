"""Stripe Connect for club monthly fee payouts.

Revision ID: f6a7b8c9d0e1
Revises: f5a6b7c8d9e0
Create Date: 2026-12-03
"""

from alembic import op
import sqlalchemy as sa


revision = "f6a7b8c9d0e1"
down_revision = "f5a6b7c8d9e0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("clubs", sa.Column("stripe_connect_account_id", sa.String(length=64), nullable=True))
    op.add_column(
        "clubs",
        sa.Column("stripe_charges_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "clubs",
        sa.Column("stripe_payouts_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "clubs",
        sa.Column("stripe_online_payments_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_clubs_stripe_connect_account_id", "clubs", ["stripe_connect_account_id"], unique=True)

    op.add_column(
        "athlete_payments",
        sa.Column("payment_source", sa.String(length=16), nullable=False, server_default="manual"),
    )
    op.add_column(
        "athlete_payments",
        sa.Column("stripe_checkout_session_id", sa.String(length=255), nullable=True),
    )
    op.create_index(
        "ix_athlete_payments_stripe_checkout_session_id",
        "athlete_payments",
        ["stripe_checkout_session_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("ix_athlete_payments_stripe_checkout_session_id", table_name="athlete_payments")
    op.drop_column("athlete_payments", "stripe_checkout_session_id")
    op.drop_column("athlete_payments", "payment_source")

    op.drop_index("ix_clubs_stripe_connect_account_id", table_name="clubs")
    op.drop_column("clubs", "stripe_online_payments_enabled")
    op.drop_column("clubs", "stripe_payouts_enabled")
    op.drop_column("clubs", "stripe_charges_enabled")
    op.drop_column("clubs", "stripe_connect_account_id")