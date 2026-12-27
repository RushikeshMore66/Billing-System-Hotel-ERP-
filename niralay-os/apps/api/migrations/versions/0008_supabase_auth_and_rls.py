"""supabase_auth_and_rls

Revision ID: 0008_supabase_auth_and_rls
Revises: 0007_add_night_audit_reports
Create Date: 2026-12-25

Adds nullable unique ``supabase_user_id`` column to ``users`` for hybrid
Supabase Auth identity linking, and enables Row-Level Security (RLS) on every
table in the ``public`` schema on PostgreSQL (with no anon/authenticated
policies, so PostgREST exposes zero rows while the FastAPI backend connecting
as ``postgres`` continues to have full access).
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_supabase_auth_and_rls"
down_revision: str = "0007_add_night_audit_reports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "supabase_user_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
            comment="Linked Supabase auth.users.id UUID (nullable for local LAN users)",
        ),
    )
    op.create_index(
        "ix_users_supabase_user_id",
        "users",
        ["supabase_user_id"],
        unique=True,
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # Lock down every public table so the Supabase Data API sees nothing.
        # The FastAPI container connects via the session pooler as `postgres`,
        # which bypasses RLS.
        op.execute(
            """
            DO $$
            DECLARE
                tbl record;
            BEGIN
                FOR tbl IN
                    SELECT tablename
                    FROM pg_tables
                    WHERE schemaname = 'public'
                LOOP
                    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
                END LOOP;
            END $$;
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                tbl record;
            BEGIN
                FOR tbl IN
                    SELECT tablename
                    FROM pg_tables
                    WHERE schemaname = 'public'
                LOOP
                    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY;', tbl.tablename);
                END LOOP;
            END $$;
            """
        )

    op.drop_index("ix_users_supabase_user_id", table_name="users")
    op.drop_column("users", "supabase_user_id")
