"""
Nightly owner executive summary & EOD audit service for NiralayOS.

Aggregates daily bills, payments, reservations, room occupancy, expenses,
and inventory alerts for a target report_date, builds a deterministic
executive narrative (optionally enhanced via Gemini/OpenAI when configured),
persists snapshots in `night_audit_reports`, sends owner email digests, and
detects LAN IPv4 addresses for mobile Wi-Fi connectivity.
"""

from __future__ import annotations

import html
import json
import logging
import os
import smtplib
import socket
from collections import defaultdict
from datetime import date, datetime, timezone
from email.message import EmailMessage
from typing import Any, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.business_day import business_today
from app.core.constants import ReservationStatus
from app.core.deployment import is_cloud
from app.core.settings import get_settings
from app.models.billing import Bill, Payment
from app.models.expense import Expense
from app.models.guest import Guest
from app.models.inventory import InventoryItem
from app.models.night_audit import NightAuditReport
from app.models.property import PropertyProfile, Room
from app.models.reservation import Reservation
from app.repositories.business_settings import BusinessSettingsRepository
from app.services.dashboard.metrics import (
    bills_for_day,
    outstanding_bills,
    reservation_counts,
    revenue_bills,
    room_counts,
    split_revenue_by_category,
)
from app.schemas.night_summary import (
    NetworkInfoOut,
    NightAuditHistoryItem,
    NightSummaryReport,
    PaymentBreakdownItem,
    RecentBillItem,
    SendEmailResult,
    TopSellingItem,
)

logger = logging.getLogger(__name__)


def _fmt_money(amount: float, currency_code: str = "INR") -> str:
    symbol = "₹" if currency_code.upper() == "INR" else f"{currency_code} "
    return f"{symbol}{amount:,.2f}"


def detect_lan_ipv4_addresses() -> list[str]:
    """Return deduplicated non-loopback private/LAN IPv4 addresses for this host."""
    found: list[str] = []

    def _add(ip: str) -> None:
        if (
            ip
            and not ip.startswith("127.")
            and not ip.startswith("169.254.")
            and ip not in found
        ):
            found.append(ip)

    # Probe default outbound route without sending traffic
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(0.5)
            sock.connect(("8.8.8.8", 80))
            _add(sock.getsockname()[0])
    except OSError:
        pass

    # Fallback: resolve hostname interfaces
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if isinstance(ip, str):
                _add(ip)
    except OSError:
        pass

    return found


class NightSummaryService:
    """Service for EOD aggregation, AI executive narrative, persistence, and owner email."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_summary(self, report_date: Optional[date] = None) -> NightSummaryReport:
        """Compute live summary for `report_date`, preserving snapshot email metadata if present."""
        target_date = report_date or business_today()
        existing = self._get_snapshot(target_date)
        return self._build_report(target_date, use_ai=False, existing_snapshot=existing)

    def generate_and_save(self, report_date: Optional[date] = None) -> NightSummaryReport:
        """Compute summary (with optional AI enhancement) and upsert into `night_audit_reports`."""
        target_date = report_date or business_today()
        existing = self._get_snapshot(target_date)
        report = self._build_report(target_date, use_ai=True, existing_snapshot=existing)
        self._upsert_snapshot(report, existing=existing)
        return report

    def get_history(self, limit: int = 14) -> list[NightAuditHistoryItem]:
        """Return saved night audit report snapshots ordered newest date first."""
        stmt = (
            select(NightAuditReport)
            .where(NightAuditReport.is_active.is_(True))
            .order_by(NightAuditReport.report_date.desc())
            .limit(limit)
        )
        rows = self.db.scalars(stmt).all()
        items: list[NightAuditHistoryItem] = []
        for row in rows:
            total_billed = 0.0
            total_collected = 0.0
            occupancy_pct = 0.0
            try:
                payload = json.loads(row.payload_json or "{}")
                total_billed = float(payload.get("total_billed", 0.0))
                total_collected = float(payload.get("total_collected", 0.0))
                occupancy_pct = float(payload.get("occupancy_pct", 0.0))
            except (ValueError, TypeError):
                pass
            items.append(
                NightAuditHistoryItem(
                    id=row.id,
                    uuid=row.uuid,
                    report_date=row.report_date,
                    generated_at=row.generated_at,
                    ai_mode=row.ai_mode,
                    headline=row.headline,
                    total_billed=total_billed,
                    total_collected=total_collected,
                    occupancy_pct=occupancy_pct,
                    emailed_to=row.emailed_to,
                    emailed_at=row.emailed_at,
                )
            )
        return items

    def get_whatsapp_text(self, report_date: Optional[date] = None) -> tuple[date, str]:
        """Return (report_date, formatted_whatsapp_text)."""
        report = self.get_summary(report_date)
        return report.report_date, report.whatsapp_text

    def send_owner_email(self, report_date: Optional[date] = None) -> SendEmailResult:
        """Generate/refresh snapshot and email the owner night brief via SMTP."""
        target_date = report_date or business_today()
        report = self.generate_and_save(target_date)

        cfg = get_settings()
        biz_settings = BusinessSettingsRepository(self.db).get_singleton()
        recipient = ""
        if biz_settings and biz_settings.owner_report_email:
            recipient = biz_settings.owner_report_email.strip()
        if not recipient and cfg.OWNER_REPORT_EMAIL:
            recipient = cfg.OWNER_REPORT_EMAIL.strip()

        if not recipient:
            return SendEmailResult(
                sent=False,
                recipient=None,
                whatsapp_text=report.whatsapp_text,
                message="Owner report email is not configured in Settings or environment.",
            )

        if not cfg.SMTP_HOST:
            return SendEmailResult(
                sent=False,
                recipient=recipient,
                whatsapp_text=report.whatsapp_text,
                message="SMTP_HOST is not configured. Configure SMTP settings to send emails.",
            )

        subject = f"{report.property_name} — Night Brief ({report.report_date.strftime('%d %b %Y')})"
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = f"{cfg.EMAILS_FROM_NAME} <{cfg.EMAILS_FROM_ADDRESS}>"
        msg["To"] = recipient
        msg.set_content(self._build_plain_email_body(report))
        msg.add_alternative(self._build_html_email_body(report), subtype="html")

        try:
            with smtplib.SMTP(cfg.SMTP_HOST, cfg.SMTP_PORT, timeout=15) as server:
                if cfg.SMTP_USE_TLS:
                    server.starttls()
                if cfg.SMTP_USERNAME:
                    server.login(cfg.SMTP_USERNAME, cfg.SMTP_PASSWORD)
                server.send_message(msg)
        except Exception as exc:
            logger.warning("Failed to send night audit email to %s: %s", recipient, exc)
            return SendEmailResult(
                sent=False,
                recipient=recipient,
                whatsapp_text=report.whatsapp_text,
                message=f"Email delivery failed: {exc}",
            )

        now_utc = datetime.now(timezone.utc)
        snapshot = self._get_snapshot(target_date)
        if snapshot:
            snapshot.emailed_to = recipient
            snapshot.emailed_at = now_utc
            report.emailed_to = recipient
            report.emailed_at = now_utc
            snapshot.payload_json = report.model_dump_json()
            self.db.flush()

        return SendEmailResult(
            sent=True,
            recipient=recipient,
            whatsapp_text=report.whatsapp_text,
            message=f"Night report emailed to {recipient}",
        )

    @staticmethod
    def get_network_info() -> NetworkInfoOut:
        """Detect local IPv4 LAN URLs so mobile devices on resort Wi-Fi can connect."""
        cfg = get_settings()
        port = int(os.environ.get("NIRALAY_PORT") or cfg.SERVER_PORT)
        if is_cloud():  # never expose the hosting provider's internal address
            return NetworkInfoOut(local_urls=[], lan_enabled=False, port=port, cloud=True)
        ips = detect_lan_ipv4_addresses()
        local_urls = [f"http://{ip}:{port}" for ip in ips] or [f"http://127.0.0.1:{port}"]
        lan_enabled = bool(
            os.environ.get("NIRALAY_LAN") == "1"
            or cfg.SERVER_HOST == "0.0.0.0"
            or cfg.ALLOW_LAN_ORIGINS
        )
        return NetworkInfoOut(
            local_urls=local_urls,
            lan_enabled=lan_enabled,
            port=port,
        )

    # ── Internal aggregation & persistence ───────────────────────────────────

    def _get_snapshot(self, target_date: date) -> Optional[NightAuditReport]:
        stmt = select(NightAuditReport).where(
            NightAuditReport.report_date == target_date,
            NightAuditReport.is_active.is_(True),
        )
        return self.db.scalars(stmt).first()

    def _upsert_snapshot(
        self,
        report: NightSummaryReport,
        existing: Optional[NightAuditReport],
    ) -> NightAuditReport:
        payload_json = report.model_dump_json()
        if existing is not None:
            existing.generated_at = report.generated_at
            existing.ai_mode = report.ai_mode
            existing.headline = report.headline[:500]
            existing.narrative = report.narrative
            existing.payload_json = payload_json
            self.db.flush()
            return existing

        snapshot = NightAuditReport(
            report_date=report.report_date,
            generated_at=report.generated_at,
            ai_mode=report.ai_mode,
            headline=report.headline[:500],
            narrative=report.narrative,
            payload_json=payload_json,
        )
        self.db.add(snapshot)
        self.db.flush()
        return snapshot

    def _build_report(
        self,
        target_date: date,
        use_ai: bool,
        existing_snapshot: Optional[NightAuditReport],
    ) -> NightSummaryReport:
        profile = self.db.scalars(
            select(PropertyProfile).where(PropertyProfile.is_active.is_(True))
        ).first()
        property_name = profile.hotel_name if profile and profile.hotel_name else "Hotel"
        currency_code = profile.currency_code if profile and profile.currency_code else "INR"

        # ── Bills ────────────────────────────────────────────────────────────
        bills = bills_for_day(self.db, target_date)

        paid_count = sum(1 for b in bills if b.status == "paid")
        issued_count = sum(1 for b in bills if b.status == "issued")
        partial_count = sum(1 for b in bills if b.status == "partially_paid")
        void_count = sum(1 for b in bills if b.status == "void")
        draft_count = sum(1 for b in bills if b.status == "draft")

        valid_bills = revenue_bills(bills)
        total_billed = round(sum(float(b.total_amount) for b in valid_bills), 2)
        # Same bills as the dashboard; a past night excludes bills raised later.
        owed = outstanding_bills(
            self.db, up_to=target_date if target_date < business_today() else None
        )
        total_pending = round(sum(float(b.amount_due) for b in owed), 2)
        pending_count = len(owed)

        room_rev, rest_rev, other_rev = self._split_revenue_by_category(valid_bills)

        # Guest names for recent bills
        guest_ids = {b.guest_id for b in bills if b.guest_id is not None}
        guest_names: dict[int, str] = {}
        if guest_ids:
            guests = self.db.scalars(select(Guest).where(Guest.id.in_(guest_ids))).all()
            guest_names = {g.id: g.full_name for g in guests}

        recent_bills = [
            RecentBillItem(
                id=b.id,
                bill_number=b.bill_number,
                bill_type=b.bill_type,
                status=b.status,
                guest_name=guest_names.get(b.guest_id) if b.guest_id else None,
                table_number=b.table_number,
                total_amount=round(float(b.total_amount), 2),
                amount_paid=round(float(b.amount_paid), 2),
                amount_due=round(float(b.amount_due), 2),
                bill_date=b.bill_date,
            )
            for b in bills[:25]
        ]

        # ── Top selling items from BillItems sold on target_date ─────────────
        item_agg: dict[tuple[str, str], dict[str, float]] = {}
        for b in valid_bills:
            for item in b.items:
                if item.item_type in ("tax", "discount"):
                    continue
                key = (item.description, item.item_type)
                bucket = item_agg.setdefault(key, {"qty": 0.0, "rev": 0.0})
                bucket["qty"] += float(item.quantity)
                bucket["rev"] += float(item.total)

        top_items = [
            TopSellingItem(
                description=desc,
                item_type=itype,
                quantity=round(vals["qty"], 2),
                revenue=round(vals["rev"], 2),
            )
            for (desc, itype), vals in sorted(
                item_agg.items(),
                key=lambda kv: kv[1]["rev"],
                reverse=True,
            )[:10]
        ]

        # ── Payments collected on target_date ────────────────────────────────
        payments_raw = self.db.scalars(
            select(Payment).where(
                Payment.is_active.is_(True),
                Payment.status == "success",
                Payment.payment_date == target_date,
            )
        ).all()
        payments = [p for p in payments_raw if not p.is_refund]

        total_collected = round(sum(float(p.amount) for p in payments), 2)
        pay_groups: dict[str, dict[str, Any]] = defaultdict(lambda: {"count": 0, "amount": 0.0})
        cash_collected = 0.0
        for p in payments:
            ptype = (p.payment_type or "other").strip().lower() or "other"
            amt = float(p.amount)
            pay_groups[ptype]["count"] += 1
            pay_groups[ptype]["amount"] += amt
            if ptype == "cash":
                cash_collected += amt
        cash_collected = round(cash_collected, 2)

        payment_breakdown = [
            PaymentBreakdownItem(
                payment_type=ptype,
                count=vals["count"],
                amount=round(vals["amount"], 2),
            )
            for ptype, vals in sorted(
                pay_groups.items(),
                key=lambda kv: kv[1]["amount"],
                reverse=True,
            )
        ]

        # ── Reservations & Rooms ─────────────────────────────────────────────
        res_counts = reservation_counts(self.db, target_date)
        check_ins_today = res_counts.check_ins
        check_outs_today = res_counts.check_outs
        new_reservations_today = res_counts.new_today

        room_stats = room_counts(self.db)
        total_rooms = room_stats.total
        occupied_rooms = room_stats.occupied
        occupancy_pct = room_stats.occupancy_pct

        # ── Expenses ─────────────────────────────────────────────────────────
        expenses = self.db.scalars(
            select(Expense).where(
                Expense.is_active.is_(True),
                Expense.expense_date == target_date,
            )
        ).all()
        expenses_today = round(sum(float(e.total_amount) for e in expenses), 2)
        cash_expenses = round(
            sum(
                float(e.total_amount)
                for e in expenses
                if (e.payment_method or "").strip().lower() == "cash"
            ),
            2,
        )
        net_cash_estimate = round(cash_collected - cash_expenses, 2)

        # ── Inventory low stock ──────────────────────────────────────────────
        low_stock_items = self.db.scalars(
            select(InventoryItem).where(
                InventoryItem.is_active.is_(True),
                InventoryItem.minimum_stock > 0,
                InventoryItem.current_stock <= InventoryItem.minimum_stock,
            )
        ).all()
        low_stock_count = len(low_stock_items)

        # ── Executive Brief (Deterministic + Optional AI) ────────────────────
        metrics_ctx = {
            "property_name": property_name,
            "currency_code": currency_code,
            "report_date": target_date.isoformat(),
            "total_bills": len(bills),
            "paid_count": paid_count,
            "issued_count": issued_count,
            "partial_count": partial_count,
            "void_count": void_count,
            "draft_count": draft_count,
            "total_billed": total_billed,
            "total_collected": total_collected,
            "total_pending": total_pending,
            "pending_count": pending_count,
            "room_revenue": room_rev,
            "restaurant_revenue": rest_rev,
            "other_revenue": other_rev,
            "expenses_today": expenses_today,
            "cash_collected": cash_collected,
            "cash_expenses": cash_expenses,
            "net_cash_estimate": net_cash_estimate,
            "check_ins_today": check_ins_today,
            "check_outs_today": check_outs_today,
            "new_reservations_today": new_reservations_today,
            "occupied_rooms": occupied_rooms,
            "total_rooms": total_rooms,
            "occupancy_pct": occupancy_pct,
            "low_stock_count": low_stock_count,
            "payment_breakdown": [p.model_dump() for p in payment_breakdown],
            "top_items": [t.model_dump() for t in top_items[:5]],
        }

        headline, narrative, highlights, alerts = self._build_deterministic_brief(metrics_ctx)
        ai_mode = "deterministic"

        if use_ai:
            ai_result = self._try_ai_brief(metrics_ctx)
            if ai_result is not None:
                ai_mode, headline, narrative, highlights, alerts = ai_result

        whatsapp_text = self._build_whatsapp_text(
            metrics_ctx=metrics_ctx,
            headline=headline,
            alerts=alerts,
        )

        return NightSummaryReport(
            report_date=target_date,
            generated_at=datetime.now(timezone.utc),
            property_name=property_name,
            currency_code=currency_code,
            ai_mode=ai_mode,
            total_bills=len(bills),
            paid_count=paid_count,
            issued_count=issued_count,
            partial_count=partial_count,
            void_count=void_count,
            draft_count=draft_count,
            total_billed=total_billed,
            total_collected=total_collected,
            total_pending=total_pending,
            pending_count=pending_count,
            room_revenue=room_rev,
            restaurant_revenue=rest_rev,
            other_revenue=other_rev,
            expenses_today=expenses_today,
            cash_collected=cash_collected,
            cash_expenses=cash_expenses,
            net_cash_estimate=net_cash_estimate,
            check_ins_today=check_ins_today,
            check_outs_today=check_outs_today,
            new_reservations_today=new_reservations_today,
            occupied_rooms=occupied_rooms,
            total_rooms=total_rooms,
            occupancy_pct=occupancy_pct,
            low_stock_count=low_stock_count,
            payment_breakdown=payment_breakdown,
            recent_bills=recent_bills,
            top_items=top_items,
            headline=headline,
            narrative=narrative,
            highlights=highlights,
            alerts=alerts,
            whatsapp_text=whatsapp_text,
            emailed_to=existing_snapshot.emailed_to if existing_snapshot else None,
            emailed_at=existing_snapshot.emailed_at if existing_snapshot else None,
        )

    @staticmethod
    def _split_revenue_by_category(bills: list[Bill]) -> tuple[float, float, float]:
        return split_revenue_by_category(bills)

    @staticmethod
    def _build_deterministic_brief(
        ctx: dict[str, Any],
    ) -> tuple[str, str, list[str], list[str]]:
        ccy = ctx["currency_code"]
        total_bills = ctx["total_bills"]
        total_billed = ctx["total_billed"]
        total_collected = ctx["total_collected"]
        total_pending = ctx["total_pending"]
        occ_pct = ctx["occupancy_pct"]
        occ_rooms = ctx["occupied_rooms"]
        total_rooms = ctx["total_rooms"]
        expenses = ctx["expenses_today"]
        net_cash = ctx["net_cash_estimate"]

        if total_bills == 0 and total_collected == 0 and expenses == 0:
            headline = f"Quiet operational day — {occ_pct:.1f}% occupancy ({occ_rooms}/{total_rooms} rooms)"
        else:
            headline = (
                f"{_fmt_money(total_collected, ccy)} collected across {total_bills} bill(s) "
                f"at {occ_pct:.1f}% occupancy"
            )

        narrative_parts = [
            f"{ctx['property_name']} recorded {_fmt_money(total_billed, ccy)} in billing "
            f"({ctx['paid_count']} paid, {ctx['partial_count']} partial, {ctx['issued_count']} issued, "
            f"{ctx['draft_count']} draft, {ctx['void_count']} void) with "
            f"{_fmt_money(total_collected, ccy)} collected today.",
            f"Room occupancy stands at {occ_pct:.1f}% ({occ_rooms}/{total_rooms} rooms) with "
            f"{ctx['check_ins_today']} check-in(s), {ctx['check_outs_today']} check-out(s), "
            f"and {ctx['new_reservations_today']} new booking(s).",
            f"Daily expenses totalled {_fmt_money(expenses, ccy)}, leaving an estimated "
            f"net cash position of {_fmt_money(net_cash, ccy)} in the counter.",
        ]
        narrative = " ".join(narrative_parts)

        highlights: list[str] = []
        if total_collected > 0:
            highlights.append(
                f"Total collections: {_fmt_money(total_collected, ccy)} "
                f"(Cash: {_fmt_money(ctx['cash_collected'], ccy)})"
            )
        if ctx["room_revenue"] > 0 or ctx["restaurant_revenue"] > 0:
            highlights.append(
                f"Revenue mix — Rooms: {_fmt_money(ctx['room_revenue'], ccy)}, "
                f"Restaurant: {_fmt_money(ctx['restaurant_revenue'], ccy)}, "
                f"Other: {_fmt_money(ctx['other_revenue'], ccy)}"
            )
        if total_rooms > 0:
            highlights.append(
                f"Occupancy at {occ_pct:.1f}% ({occ_rooms}/{total_rooms} rooms occupied)"
            )
        if ctx["top_items"]:
            top = ctx["top_items"][0]
            highlights.append(
                f"Top seller: {top['description']} ({top['quantity']} qty, {_fmt_money(top['revenue'], ccy)})"
            )
        if not highlights:
            highlights.append("No revenue transactions logged for this date yet.")

        alerts: list[str] = []
        if total_pending > 0:
            alerts.append(
                f"{_fmt_money(total_pending, ccy)} pending collection across {ctx['pending_count']} open bill(s)."
            )
        if ctx["low_stock_count"] > 0:
            alerts.append(
                f"{ctx['low_stock_count']} inventory item(s) at or below minimum stock level."
            )
        if ctx["void_count"] > 0:
            alerts.append(f"{ctx['void_count']} bill(s) voided on this date — verify counter log.")
        if expenses > total_collected and expenses > 0:
            alerts.append(
                f"Today's expenses ({_fmt_money(expenses, ccy)}) exceeded collections ({_fmt_money(total_collected, ccy)})."
            )

        return headline, narrative, highlights, alerts

    @staticmethod
    def _build_whatsapp_text(
        metrics_ctx: dict[str, Any],
        headline: str,
        alerts: list[str],
    ) -> str:
        ccy = metrics_ctx["currency_code"]
        dt_label = date.fromisoformat(metrics_ctx["report_date"]).strftime("%d %b %Y")
        modes = ", ".join(
            f"{p['payment_type'].upper()} {_fmt_money(p['amount'], ccy)}"
            for p in metrics_ctx["payment_breakdown"]
        ) or "None"

        lines = [
            f"*{metrics_ctx['property_name']} — Night Brief ({dt_label})*",
            headline,
            "",
            "*Revenue & Counter*",
            f"• Billed: {_fmt_money(metrics_ctx['total_billed'], ccy)} "
            f"({metrics_ctx['total_bills']} bills: {metrics_ctx['paid_count']} paid, "
            f"{metrics_ctx['partial_count']} partial, {metrics_ctx['issued_count']} issued)",
            f"• Collected: {_fmt_money(metrics_ctx['total_collected'], ccy)} | "
            f"Pending: {_fmt_money(metrics_ctx['total_pending'], ccy)}",
            f"• Payments: {modes}",
            f"• Expenses: {_fmt_money(metrics_ctx['expenses_today'], ccy)} | "
            f"Net Cash Est: {_fmt_money(metrics_ctx['net_cash_estimate'], ccy)}",
            "",
            "*Rooms & Guests*",
            f"• Occupancy: {metrics_ctx['occupancy_pct']:.1f}% "
            f"({metrics_ctx['occupied_rooms']}/{metrics_ctx['total_rooms']} rooms)",
            f"• Check-ins: {metrics_ctx['check_ins_today']} | "
            f"Check-outs: {metrics_ctx['check_outs_today']} | "
            f"New Bookings: {metrics_ctx['new_reservations_today']}",
        ]
        if alerts:
            lines.append("")
            lines.append("*Alerts*")
            for alert in alerts[:4]:
                lines.append(f"• {alert}")

        return "\n".join(lines)

    @staticmethod
    def _try_ai_brief(
        metrics_ctx: dict[str, Any],
    ) -> Optional[tuple[str, str, str, list[str], list[str]]]:
        cfg = get_settings()
        gemini_key = (cfg.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", "")).strip()
        openai_key = (cfg.OPENAI_API_KEY or os.environ.get("OPENAI_API_KEY", "")).strip()

        if not gemini_key and not openai_key:
            return None

        prompt = (
            "You are the nightly operations analyst for a boutique resort. "
            "Given the exact verified daily metrics JSON below, return ONLY a JSON object with keys: "
            '"headline" (concise 1-line summary), "narrative" (2-3 crisp sentences), '
            '"highlights" (list of 2-4 concise bullet strings), and "alerts" (list of 0-4 actionable warnings). '
            "STRICT RULE: Use ONLY the numbers provided in the JSON; never invent or estimate figures.\n\n"
            f"METRICS JSON:\n{json.dumps(metrics_ctx, default=str)}"
        )

        if gemini_key:
            parsed = NightSummaryService._call_gemini(gemini_key, prompt)
            if parsed is not None:
                return ("gemini", *parsed)

        if openai_key:
            parsed = NightSummaryService._call_openai(openai_key, prompt)
            if parsed is not None:
                return ("openai", *parsed)

        return None

    @staticmethod
    def _parse_ai_json(raw_text: str) -> Optional[tuple[str, str, list[str], list[str]]]:
        try:
            data = json.loads(raw_text)
        except (ValueError, TypeError):
            return None
        if not isinstance(data, dict):
            return None
        headline = str(data.get("headline") or "").strip()
        narrative = str(data.get("narrative") or "").strip()
        highlights = [str(x).strip() for x in (data.get("highlights") or []) if str(x).strip()]
        alerts = [str(x).strip() for x in (data.get("alerts") or []) if str(x).strip()]
        if not headline or not narrative:
            return None
        return headline, narrative, highlights, alerts

    @staticmethod
    def _call_gemini(
        api_key: str,
        prompt: str,
    ) -> Optional[tuple[str, str, list[str], list[str]]]:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            "gemini-2.0-flash:generateContent"
        )
        headers = {"x-goog-api-key": api_key}
        body = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        }
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, headers=headers, json=body)
                resp.raise_for_status()
                payload = resp.json()
            text = (
                payload.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            return NightSummaryService._parse_ai_json(text)
        except Exception as exc:
            logger.warning("Gemini night brief enhancement failed, using fallback: %s", exc)
            return None

    @staticmethod
    def _call_openai(
        api_key: str,
        prompt: str,
    ) -> Optional[tuple[str, str, list[str], list[str]]]:
        url = "https://api.openai.com/v1/chat/completions"
        headers = {"Authorization": f"Bearer {api_key}"}
        body = {
            "model": "gpt-4o-mini",
            "response_format": {"type": "json_object"},
            "temperature": 0.2,
            "messages": [{"role": "user", "content": prompt}],
        }
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, headers=headers, json=body)
                resp.raise_for_status()
                payload = resp.json()
            text = payload.get("choices", [{}])[0].get("message", {}).get("content", "")
            return NightSummaryService._parse_ai_json(text)
        except Exception as exc:
            logger.warning("OpenAI night brief enhancement failed, using fallback: %s", exc)
            return None

    @staticmethod
    def _build_plain_email_body(report: NightSummaryReport) -> str:
        highlights_txt = "\n".join(f"  - {h}" for h in report.highlights) or "  - None"
        alerts_txt = "\n".join(f"  ! {a}" for a in report.alerts) or "  - None"
        return (
            f"{report.property_name} — Owner Night Brief ({report.report_date.isoformat()})\n"
            f"============================================================\n"
            f"{report.headline}\n\n"
            f"{report.narrative}\n\n"
            f"Highlights:\n{highlights_txt}\n\n"
            f"Alerts:\n{alerts_txt}\n\n"
            f"WhatsApp Digest:\n{report.whatsapp_text}\n"
        )

    @staticmethod
    def _build_html_email_body(report: NightSummaryReport) -> str:
        ccy = report.currency_code
        hl_html = "".join(f"<li>{html.escape(h)}</li>" for h in report.highlights)
        al_html = "".join(f"<li>{html.escape(a)}</li>" for a in report.alerts)
        prop_esc = html.escape(report.property_name)
        head_esc = html.escape(report.headline)
        narr_esc = html.escape(report.narrative)
        return (
            f"<html><body style='font-family:Arial,sans-serif;color:#1f2937;'>"
            f"<h2 style='color:#155E4B;'>{prop_esc} — Night Brief ({report.report_date.strftime('%d %b %Y')})</h2>"
            f"<p><strong>{head_esc}</strong></p>"
            f"<p>{narr_esc}</p>"
            f"<table cellpadding='6' cellspacing='0' border='1' style='border-collapse:collapse;border-color:#e5e7eb;'>"
            f"<tr><td><b>Total Billed</b></td><td>{_fmt_money(report.total_billed, ccy)}</td>"
            f"<td><b>Collected</b></td><td>{_fmt_money(report.total_collected, ccy)}</td></tr>"
            f"<tr><td><b>Pending Due</b></td><td>{_fmt_money(report.total_pending, ccy)}</td>"
            f"<td><b>Expenses</b></td><td>{_fmt_money(report.expenses_today, ccy)}</td></tr>"
            f"<tr><td><b>Net Cash Est.</b></td><td>{_fmt_money(report.net_cash_estimate, ccy)}</td>"
            f"<td><b>Occupancy</b></td><td>{report.occupancy_pct:.1f}% ({report.occupied_rooms}/{report.total_rooms})</td></tr>"
            f"</table>"
            f"<h3>Highlights</h3><ul>{hl_html}</ul>"
            f"{f'<h3>Alerts</h3><ul>{al_html}</ul>' if al_html else ''}"
            f"</body></html>"
        )
