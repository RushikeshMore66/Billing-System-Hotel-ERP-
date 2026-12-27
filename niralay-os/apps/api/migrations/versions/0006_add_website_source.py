"""add_website_to_reservationsource

Revision ID: 0006_add_website_source
Revises: 0005_inventory_expense_billing_uploads
Create Date: 2026-08-11

Adds WEBSITE to the reservationsource PostgreSQL ENUM type.

Context:
  NiralayOS Milestone 1 introduces a public booking API (/api/v1/public/*).
  Reservations created via the public website are tagged source='website'
  so management staff can distinguish them from direct/walk-in/phone bookings.

  Future sources (e.g. MOBILE) should each get their own migration following
  this same pattern.

PostgreSQL:
  ALTER TYPE reservationsource ADD VALUE is irreversible without recreating
  the type. Downgrade is documented as a no-op for safety.

SQLite (tests):
  Enums are stored as VARCHAR — this migration is a no-op for SQLite.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0006_add_website_source"
down_revision: str = "0005_inventory_expense_billing_uploads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Detect dialect — only PostgreSQL needs the ALTER TYPE statement.
    # SQLite uses VARCHAR for enums and accepts any string value already.
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # Check if the enum type actually exists (it may be stored as VARCHAR instead)
        result = bind.execute(sa.text(
            "SELECT EXISTS(SELECT 1 FROM pg_type WHERE typname='reservationsource' AND typtype='e')"
        ))
        enum_exists = result.scalar()
        if enum_exists:
            # PostgreSQL: add the new enum value.
            # The IF NOT EXISTS guard prevents failure on repeated runs.
            op.execute("ALTER TYPE reservationsource ADD VALUE IF NOT EXISTS 'website'")


def downgrade() -> None:
    # PostgreSQL does not provide ALTER TYPE ... DROP VALUE.
    # Removing an enum value requires recreating the type and all dependent
    # columns, which is too destructive for an automated downgrade.
    #
    # To roll back:
    #   1. Ensure no reservations have source='website'
    #   2. Manually recreate the enum without 'website' and update all columns
    #
    # This is intentionally left as a no-op.
    pass
