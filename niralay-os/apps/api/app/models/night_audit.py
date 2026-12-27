"""
Night audit report snapshot model for NiralayOS.

Stores daily End-of-Day (EOD) operational & financial snapshots,
AI-generated executive briefs, and owner email delivery status.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import AuditMixin, Base


class NightAuditReport(AuditMixin, Base):
    """
    Persisted daily night audit / owner executive summary snapshot.

    One active snapshot per report_date (unique). Regenerating updates
    the existing row for that date.
    """

    __tablename__ = "night_audit_reports"

    report_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
        unique=True,
        index=True,
    )
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    ai_mode: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="deterministic",
        comment="deterministic | gemini | openai",
    )
    headline: Mapped[str] = mapped_column(
        String(500),
        nullable=False,
        default="",
    )
    narrative: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
    )
    payload_json: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="{}",
        comment="Serialized NightSummaryReport JSON snapshot",
    )
    emailed_to: Mapped[Optional[str]] = mapped_column(
        String(320),
        nullable=True,
    )
    emailed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
