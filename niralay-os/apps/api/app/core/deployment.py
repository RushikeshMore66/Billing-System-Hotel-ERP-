"""Cloud server or a PC at the resort?"""

from __future__ import annotations

import os

from app.core.settings import get_settings


def is_cloud() -> bool:
    """True for a hosted deployment: its disk and network are not the user's.

    local_server.py sets NIRALAY_LOCAL, so a resort PC stays local even when it
    uses a hosted Postgres database.
    """
    if os.environ.get("NIRALAY_LOCAL") == "1":
        return False
    return not get_settings().DATABASE_URL.startswith("sqlite")
