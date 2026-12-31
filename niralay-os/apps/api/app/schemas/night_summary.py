"""
Pydantic schemas for NiralayOS Nightly Owner Summary & LAN Info APIs.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field


class PaymentBreakdownItem(BaseModel):
    payment_type: str
    count: int = 0
    amount: float = 0.0


class RecentBillItem(BaseModel):
    id: int
    bill_number: str
    bill_type: str
    status: str
    guest_name: Optional[str] = None
    table_number: Optional[str] = None
    total_amount: float = 0.0
    amount_paid: float = 0.0
    amount_due: float = 0.0
    bill_date: date


class TopSellingItem(BaseModel):
    description: str
    item_type: str
    quantity: float = 0.0
    revenue: float = 0.0


class NightSummaryReport(BaseModel):
    report_date: date
    generated_at: datetime
    property_name: str = "Hotel"
    currency_code: str = "INR"
    ai_mode: str = "deterministic"

    # Bill status counts
    total_bills: int = 0
    paid_count: int = 0
    issued_count: int = 0
    partial_count: int = 0
    void_count: int = 0
    draft_count: int = 0

    # Financial metrics
    total_billed: float = 0.0
    total_collected: float = 0.0
    total_pending: float = 0.0
    pending_count: int = 0
    room_revenue: float = 0.0
    restaurant_revenue: float = 0.0
    other_revenue: float = 0.0
    expenses_today: float = 0.0
    cash_collected: float = 0.0
    cash_expenses: float = 0.0
    net_cash_estimate: float = 0.0

    # Reservations & room occupancy
    check_ins_today: int = 0
    check_outs_today: int = 0
    new_reservations_today: int = 0
    occupied_rooms: int = 0
    total_rooms: int = 0
    occupancy_pct: float = 0.0

    # Inventory
    low_stock_count: int = 0

    # Breakdowns & lists
    payment_breakdown: list[PaymentBreakdownItem] = Field(default_factory=list)
    recent_bills: list[RecentBillItem] = Field(default_factory=list)
    top_items: list[TopSellingItem] = Field(default_factory=list)

    # AI executive brief
    headline: str
    narrative: str
    highlights: list[str] = Field(default_factory=list)
    alerts: list[str] = Field(default_factory=list)
    whatsapp_text: str

    # Email tracking
    emailed_to: Optional[str] = None
    emailed_at: Optional[datetime] = None


class NightAuditHistoryItem(BaseModel):
    id: int
    uuid: UUID
    report_date: date
    generated_at: datetime
    ai_mode: str
    headline: str
    total_billed: float = 0.0
    total_collected: float = 0.0
    occupancy_pct: float = 0.0
    emailed_to: Optional[str] = None
    emailed_at: Optional[datetime] = None


class SendEmailResult(BaseModel):
    sent: bool
    recipient: Optional[str] = None
    whatsapp_text: str
    message: str


class WhatsappTextOut(BaseModel):
    report_date: date
    text: str


class NetworkInfoOut(BaseModel):
    local_urls: list[str]
    lan_enabled: bool
    cloud: bool = False
    port: int
