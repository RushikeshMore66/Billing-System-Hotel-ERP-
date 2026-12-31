"""add_gst_settings

Revision ID: 0010_add_gst_settings
Revises: 0009_fix_column_types
Create Date: 2026-12-31

Configurable GST rates on business_settings. Additive only; saved bills and
reservations are not touched.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0010_add_gst_settings"
down_revision: str = "0009_fix_column_types"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("gst_room_exempt_limit", sa.Numeric(12, 2), "1000"),
    ("gst_room_standard_limit", sa.Numeric(12, 2), "7500"),
    ("gst_room_exempt_rate", sa.Numeric(5, 2), "0"),
    ("gst_room_standard_rate", sa.Numeric(5, 2), "5"),
    ("gst_room_premium_rate", sa.Numeric(5, 2), "18"),
    ("gst_restaurant_rate", sa.Numeric(5, 2), "5"),
    ("gst_restaurant_specified_rate", sa.Numeric(5, 2), "18"),
    ("specified_premises", sa.Boolean(), "false"),
)


def upgrade() -> None:
    for name, type_, default in _COLUMNS:
        op.add_column(
            "business_settings",
            sa.Column(name, type_, nullable=False, server_default=default),
        )


def downgrade() -> None:
    for name, _type, _default in reversed(_COLUMNS):
        op.drop_column("business_settings", name)
