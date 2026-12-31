"""
GST calculation. The only place a tax rate is decided for rooms and restaurant.

Rates live in BusinessSettings so they can be changed without a release.
Room GST depends on the tariff per room per night; restaurant GST depends on
whether the property is a "specified premises".
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy.orm import Session

from app.repositories.business_settings import BusinessSettingsRepository

ROOM_ITEM_TYPES = ("room", "room_charge")
RESTAURANT_ITEM_TYPES = ("menu_item", "restaurant", "food", "beverage")

_CENT = Decimal("0.01")


def money(value) -> Decimal:
    return Decimal(str(value)).quantize(_CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class GstRates:
    room_exempt_limit: Decimal
    room_standard_limit: Decimal
    room_exempt_rate: Decimal
    room_standard_rate: Decimal
    room_premium_rate: Decimal
    restaurant_rate: Decimal
    specified_premises: bool

    @classmethod
    def load(cls, db: Session) -> "GstRates":
        s = BusinessSettingsRepository(db).get_or_create_singleton()
        return cls(
            room_exempt_limit=Decimal(str(s.gst_room_exempt_limit)),
            room_standard_limit=Decimal(str(s.gst_room_standard_limit)),
            room_exempt_rate=Decimal(str(s.gst_room_exempt_rate)),
            room_standard_rate=Decimal(str(s.gst_room_standard_rate)),
            room_premium_rate=Decimal(str(s.gst_room_premium_rate)),
            restaurant_rate=Decimal(
                str(s.gst_restaurant_specified_rate if s.specified_premises else s.gst_restaurant_rate)
            ),
            specified_premises=s.specified_premises,
        )

    def room_rate(self, nightly_tariff: Decimal) -> Decimal:
        if nightly_tariff <= self.room_exempt_limit:
            return self.room_exempt_rate
        if nightly_tariff <= self.room_standard_limit:
            return self.room_standard_rate
        return self.room_premium_rate

    def line_rate(
        self, item_type: str, unit_price: Decimal, discount_pct: Decimal, entered_rate: Decimal
    ) -> Decimal:
        """Rate for one bill line. For room lines, unit_price is the price per night."""
        if item_type in ROOM_ITEM_TYPES:
            return self.room_rate(money(unit_price * (1 - discount_pct / 100)))
        if item_type in RESTAURANT_ITEM_TYPES:
            return self.restaurant_rate
        return entered_rate

    def stay_tax(self, base_amount, nights: int) -> Decimal:
        base = money(base_amount)
        return money(base * self.room_rate(money(base / max(nights, 1))) / 100)

    def all_rates(self) -> list[Decimal]:
        return sorted({
            self.room_exempt_rate,
            self.room_standard_rate,
            self.room_premium_rate,
            self.restaurant_rate,
        })
