"""
FastAPI application lifespan context manager.

Manages startup and shutdown events:
  - Configure logging
  - Verify database connectivity
  - (Future) Start background workers, etc.

Usage in main.py:
    app = FastAPI(lifespan=lifespan)
"""

from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager
from datetime import datetime
from typing import AsyncIterator, Optional

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import configure_logging, get_logger
from app.core.settings import get_settings
from app.database.health import check_database_health

logger = get_logger(__name__)


def check_and_run_nightly_audit(db: Session, now: Optional[datetime] = None) -> bool:
    """
    Evaluate whether the automatic nightly owner audit should run for today.

    Returns True if a new night audit report was generated (and optionally emailed).
    """
    from app.models.night_audit import NightAuditReport
    from app.repositories.business_settings import BusinessSettingsRepository
    from app.services.night_summary import NightSummaryService

    biz = BusinessSettingsRepository(db).get_singleton()
    if not biz or not biz.night_audit_enabled:
        return False

    local_now = now or datetime.now()
    target_time = (biz.night_audit_time or "22:00").strip()
    if local_now.strftime("%H:%M") < target_time:
        return False

    today = local_now.date()
    existing = db.scalars(
        select(NightAuditReport).where(
            NightAuditReport.report_date == today,
            NightAuditReport.is_active.is_(True),
        )
    ).first()
    if existing is not None:
        return False

    svc = NightSummaryService(db)
    svc.generate_and_save(report_date=today)

    cfg = get_settings()
    recipient = (biz.owner_report_email or cfg.OWNER_REPORT_EMAIL or "").strip()
    if recipient and cfg.SMTP_HOST:
        svc.send_owner_email(report_date=today)

    return True


async def _nightly_audit_loop(poll_interval_seconds: int = 60) -> None:
    """Background loop checking every 60s whether the nightly report is due."""
    while True:
        try:
            await asyncio.sleep(poll_interval_seconds)
            from app.database.session import get_session_factory

            SessionFactory = get_session_factory()
            with SessionFactory() as db:
                if check_and_run_nightly_audit(db):
                    db.commit()
        except asyncio.CancelledError:
            logger.info("Nightly audit scheduler cancelled")
            raise
        except Exception as exc:
            logger.warning("Nightly audit scheduler tick error: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """
    Application lifespan handler.

    Runs startup logic before yielding, then shutdown logic after.
    """
    # ---- Startup --------------------------------------------------------
    configure_logging()
    cfg = get_settings()

    logger.info(
        "Starting %s v%s",
        cfg.APP_NAME,
        cfg.APP_VERSION,
        extra={
            "environment": cfg.ENVIRONMENT.value,
            "debug": cfg.DEBUG,
            "api_prefix": cfg.API_PREFIX,
        },
    )

    if cfg.UPLOAD_PATH:
        os.makedirs(cfg.UPLOAD_PATH, exist_ok=True)

    # Local PC installs use SQLite without an external Alembic step: create tables
    # and apply lightweight idempotent column additions for existing customer DBs.
    if cfg.DATABASE_URL.startswith("sqlite") and cfg.ENVIRONMENT.value != "testing":
        try:
            import app.models  # noqa: F401  (register all models on Base)
            from sqlalchemy import text
            from app.database.base import Base
            from app.database.session import get_engine
            from app.models.settings import BusinessSettings

            sqlite_engine = get_engine()
            Base.metadata.create_all(bind=sqlite_engine)
            with sqlite_engine.begin() as conn:
                cols = {
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()
                }
                if cols and "supabase_user_id" not in cols:
                    conn.execute(
                        text("ALTER TABLE users ADD COLUMN supabase_user_id CHAR(32)")
                    )
                    conn.execute(
                        text(
                            "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_supabase_user_id "
                            "ON users (supabase_user_id)"
                        )
                    )
                    logger.info("Added missing users.supabase_user_id column to SQLite DB")

                # create_all does not add columns to existing tables.
                biz = BusinessSettings.__table__
                existing = {
                    row[1]
                    for row in conn.execute(text(f"PRAGMA table_info({biz.name})")).fetchall()
                }
                for column in biz.columns:
                    if column.name in existing or not (
                        column.name.startswith("gst_") or column.name == "specified_premises"
                    ):
                        continue
                    ddl_type = column.type.compile(dialect=sqlite_engine.dialect)
                    default = column.server_default.arg
                    if default == "false":
                        default = "0"
                    conn.execute(
                        text(
                            f"ALTER TABLE {biz.name} ADD COLUMN {column.name} "
                            f"{ddl_type} NOT NULL DEFAULT {default}"
                        )
                    )
        except Exception as e:
            logger.error("SQLite table creation failed: %s", e)

    # Verify database is reachable at startup
    db_ok, db_msg = await check_database_health()
    if db_ok:
        logger.info("Database connection verified", extra={"detail": db_msg})
    else:
        logger.warning(
            "Database not reachable at startup — some endpoints will fail",
            extra={"detail": db_msg},
        )

    logger.info(
        "%s is ready to serve requests on %s:%s",
        cfg.APP_NAME,
        cfg.SERVER_HOST,
        cfg.SERVER_PORT,
    )

    if db_ok:
        try:
            from app.database.session import get_session_factory
            from app.core.seeder import seed_database
            SessionFactory = get_session_factory()
            with SessionFactory() as db:
                seed_database(db)
                db.commit()
        except Exception as e:
            logger.error("Database seeding failed: %s", e)

    scheduler_task: Optional[asyncio.Task[None]] = None
    if db_ok and not cfg.is_testing:
        scheduler_task = asyncio.create_task(_nightly_audit_loop())

    yield  # Application runs here

    # ---- Shutdown -------------------------------------------------------
    if scheduler_task is not None:
        scheduler_task.cancel()
        await asyncio.gather(scheduler_task, return_exceptions=True)
    logger.info("Shutting down %s", cfg.APP_NAME)
    # Future: stop background tasks, etc.
