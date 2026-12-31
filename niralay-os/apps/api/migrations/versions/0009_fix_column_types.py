"""fix_column_types

Revision ID: 0009_fix_column_types
Revises: 0008_supabase_auth_and_rls
Create Date: 2026-12-31

Aligns the database with the models. No rows are removed or rewritten in
meaning:

  - payments.is_refund, expense_categories.is_system and
    uploaded_files.is_public were created as INTEGER (0005). PostgreSQL rejects
    boolean parameters for them. Converted with 0 -> false, anything else -> true.
  - created_by / updated_by were VARCHAR(36) on the tables from 0002-0004 while
    the models allow 255. Widened.

PostgreSQL only; SQLite does not enforce column types.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0009_fix_column_types"
down_revision: str = "0008_supabase_auth_and_rls"
branch_labels = None
depends_on = None

_BOOLEAN_COLUMNS = (
    ("payments", "is_refund"),
    ("expense_categories", "is_system"),
    ("uploaded_files", "is_public"),
)


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    inspector = sa.inspect(bind)

    for table, column in _BOOLEAN_COLUMNS:
        types = {c["name"]: c["type"] for c in inspector.get_columns(table)}
        if isinstance(types[column], sa.Boolean):
            continue
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} DROP DEFAULT")
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE boolean USING ({column} <> 0)"
        )
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET DEFAULT false")

    for table in inspector.get_table_names():
        for col in inspector.get_columns(table):
            if (
                col["name"] in ("created_by", "updated_by")
                and isinstance(col["type"], sa.String)
                and (col["type"].length or 255) < 255
            ):
                op.alter_column(table, col["name"], type_=sa.String(255))


def downgrade() -> None:
    # Only the boolean columns are reverted; narrowing VARCHARs could truncate data.
    if op.get_bind().dialect.name != "postgresql":
        return
    for table, column in _BOOLEAN_COLUMNS:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} DROP DEFAULT")
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE integer USING ({column}::int)"
        )
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET DEFAULT 0")
