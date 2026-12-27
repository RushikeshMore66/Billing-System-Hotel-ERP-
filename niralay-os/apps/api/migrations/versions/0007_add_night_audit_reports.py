"""add_night_audit_reports

Revision ID: 0007_add_night_audit_reports
Revises: 0006_add_website_source
Create Date: 2026-12-15

Creates `night_audit_reports` table and adds nightly owner reporting columns
(`owner_report_email`, `night_audit_time`, `night_audit_enabled`) to `business_settings`.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_add_night_audit_reports"
down_revision: str = "0006_add_website_source"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "night_audit_reports",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uuid", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ai_mode", sa.String(30), nullable=False, server_default="deterministic"),
        sa.Column("headline", sa.String(500), nullable=False, server_default=""),
        sa.Column("narrative", sa.Text(), nullable=False, server_default=""),
        sa.Column("payload_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("emailed_to", sa.String(320), nullable=True),
        sa.Column("emailed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.String(255), nullable=True),
        sa.Column("updated_by", sa.String(255), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.UniqueConstraint("report_date", name="uq_night_audit_reports_report_date"),
    )
    op.create_index("ix_night_audit_reports_id", "night_audit_reports", ["id"])
    op.create_index("ix_night_audit_reports_uuid", "night_audit_reports", ["uuid"], unique=True)
    op.create_index("ix_night_audit_reports_report_date", "night_audit_reports", ["report_date"], unique=True)
    op.create_index("ix_night_audit_reports_deleted_at", "night_audit_reports", ["deleted_at"])
    op.create_index("ix_night_audit_reports_is_active", "night_audit_reports", ["is_active"])

    op.add_column(
        "business_settings",
        sa.Column("owner_report_email", sa.String(320), nullable=True),
    )
    op.add_column(
        "business_settings",
        sa.Column("night_audit_time", sa.String(5), nullable=False, server_default="22:00"),
    )
    op.add_column(
        "business_settings",
        sa.Column("night_audit_enabled", sa.Boolean(), nullable=False, server_default="false"),
    )


def downgrade() -> None:
    op.drop_column("business_settings", "night_audit_enabled")
    op.drop_column("business_settings", "night_audit_time")
    op.drop_column("business_settings", "owner_report_email")

    op.drop_index("ix_night_audit_reports_is_active", table_name="night_audit_reports")
    op.drop_index("ix_night_audit_reports_deleted_at", table_name="night_audit_reports")
    op.drop_index("ix_night_audit_reports_report_date", table_name="night_audit_reports")
    op.drop_index("ix_night_audit_reports_uuid", table_name="night_audit_reports")
    op.drop_index("ix_night_audit_reports_id", table_name="night_audit_reports")
    op.drop_table("night_audit_reports")
