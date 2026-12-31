"""The property's calendar day. The server runs in UTC, the resort does not."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.core.constants import DEFAULT_TIMEZONE


def _zone() -> tzinfo:
    try:
        return ZoneInfo(DEFAULT_TIMEZONE)
    except ZoneInfoNotFoundError:  # Windows installs without the tzdata package
        return timezone(timedelta(hours=5, minutes=30))


def business_date(moment: datetime) -> date:
    """Calendar day of a stored timestamp (naive values are UTC)."""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(_zone()).date()


def business_today() -> date:
    return business_date(datetime.now(timezone.utc))
