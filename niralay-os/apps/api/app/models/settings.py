"""
Business settings model for NiralayOS.

BusinessSettings is a singleton table — exactly one row exists.
Use BusinessSettingsRepository.get_or_create_singleton() to access it.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import AuditMixin, Base


class BusinessSettings(AuditMixin, Base):
    """
    Property-wide operational settings.

    Affects invoice numbering, date/currency formatting,
    and system-level backup preferences.
    """

    __tablename__ = "business_settings"

    # ── Numbering formats ──────────────────────────────────────────────────
    invoice_number_format: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        default="INV-{YYYY}-{MM}-{SEQ}",
        comment="Format tokens: {YYYY} {MM} {DD} {SEQ} {PREFIX}",
    )
    reservation_number_format: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        default="RES-{YYYY}-{SEQ}",
    )
    invoice_sequence_start: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
    )
    reservation_sequence_start: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
    )

    # ── Localisation ───────────────────────────────────────────────────────
    timezone: Mapped[str] = mapped_column(
        String(60),
        nullable=False,
        default="Asia/Kolkata",
    )
    date_format: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="DD/MM/YYYY",
        comment="e.g. DD/MM/YYYY | MM-DD-YYYY | YYYY-MM-DD",
    )
    time_format: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="12h",
        comment="12h | 24h",
    )
    currency_format: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="symbol_before",
        comment="symbol_before | symbol_after | code_before",
    )
    decimal_precision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=2,
        comment="Number of decimal places for monetary amounts",
    )
    language: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="en",
    )

    # ── Backup settings ─────────────────────────────────────────────────────
    auto_backup_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
    )
    auto_backup_frequency: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="daily",
        comment="daily | weekly | monthly",
    )
    backup_retention_days: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=30,
    )
    backup_storage_path: Mapped[Optional[str]] = mapped_column(
        String(512),
        nullable=True,
    )

    # ── Operational defaults ─────────────────────────────────────────────
    tax_inclusive_by_default: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
    )
    allow_partial_payment: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )
    minimum_advance_payment_pct: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        comment="Minimum advance payment as % of total (0 = none required)",
    )
    additional_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # ── GST rates ─────────────────────────────────────────────────────────
    gst_room_exempt_limit: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("1000"), server_default="1000"
    )
    gst_room_standard_limit: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("7500"), server_default="7500"
    )
    gst_room_exempt_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    gst_room_standard_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("5"), server_default="5"
    )
    gst_room_premium_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("18"), server_default="18"
    )
    gst_restaurant_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("5"), server_default="5"
    )
    gst_restaurant_specified_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("18"), server_default="18"
    )
    specified_premises: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
        comment="True = restaurant GST at the specified-premises rate",
    )

    # ── Night audit & owner reporting ─────────────────────────────────────
    owner_report_email: Mapped[Optional[str]] = mapped_column(
        String(320),
        nullable=True,
        comment="Owner email address for automated night audit digests",
    )
    night_audit_time: Mapped[str] = mapped_column(
        String(5),
        nullable=False,
        default="22:00",
        server_default="22:00",
        comment="Local 24h time HH:MM when auto night audit runs",
    )
    night_audit_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="Enable automatic nightly brief generation and email",
    )
