"""
Night Summary & Owner EOD Audit Router for NiralayOS — /api/v1/night-summary/*

Endpoints:
    GET  /night-summary               — live EOD summary for report_date (default today)
    POST /night-summary/generate      — generate & persist snapshot in night_audit_reports
    GET  /night-summary/history       — list saved nightly report snapshots
    POST /night-summary/send-email    — email owner night brief via SMTP
    GET  /night-summary/whatsapp-text — return formatted WhatsApp digest text
    GET  /night-summary/network-info  — return local IPv4 LAN URLs for mobile Wi-Fi access
"""

from __future__ import annotations

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, require_permission
from app.models.user import User
from app.schemas.base import SuccessResponse
from app.schemas.night_summary import (
    NetworkInfoOut,
    NightAuditHistoryItem,
    NightSummaryReport,
    SendEmailResult,
    WhatsappTextOut,
)
from app.services.night_summary import NightSummaryService

router = APIRouter(prefix="/night-summary", tags=["Night Summary"])


@router.get("", response_model=SuccessResponse[NightSummaryReport])
def get_night_summary(
    report_date: Optional[date] = Query(None, description="Target date (YYYY-MM-DD, defaults to today)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report:view")),
) -> SuccessResponse[NightSummaryReport]:
    svc = NightSummaryService(db)
    report = svc.get_summary(report_date)
    return SuccessResponse.of(data=report)


@router.post("/generate", response_model=SuccessResponse[NightSummaryReport])
def generate_night_summary(
    report_date: Optional[date] = Query(None, description="Target date (YYYY-MM-DD, defaults to today)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report:export")),
) -> SuccessResponse[NightSummaryReport]:
    svc = NightSummaryService(db)
    report = svc.generate_and_save(report_date)
    return SuccessResponse.of(data=report, message="Night summary generated and saved")


@router.get("/history", response_model=SuccessResponse[list[NightAuditHistoryItem]])
def list_night_summary_history(
    limit: int = Query(14, ge=1, le=90),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report:view")),
) -> SuccessResponse[list[NightAuditHistoryItem]]:
    svc = NightSummaryService(db)
    history = svc.get_history(limit=limit)
    return SuccessResponse.of(data=history)


@router.post("/send-email", response_model=SuccessResponse[SendEmailResult])
def send_night_summary_email(
    report_date: Optional[date] = Query(None, description="Target date (YYYY-MM-DD, defaults to today)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report:export")),
) -> SuccessResponse[SendEmailResult]:
    svc = NightSummaryService(db)
    result = svc.send_owner_email(report_date)
    return SuccessResponse.of(data=result, message=result.message)


@router.get("/whatsapp-text", response_model=SuccessResponse[WhatsappTextOut])
def get_whatsapp_digest_text(
    report_date: Optional[date] = Query(None, description="Target date (YYYY-MM-DD, defaults to today)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report:view")),
) -> SuccessResponse[WhatsappTextOut]:
    svc = NightSummaryService(db)
    resolved_date, text = svc.get_whatsapp_text(report_date)
    return SuccessResponse.of(data=WhatsappTextOut(report_date=resolved_date, text=text))


@router.get("/network-info", response_model=SuccessResponse[NetworkInfoOut])
def get_network_info(
    current_user: User = Depends(require_permission("settings:view")),
) -> SuccessResponse[NetworkInfoOut]:
    info = NightSummaryService.get_network_info()
    return SuccessResponse.of(data=info)
