"""
Database Backup & Restore router for NiralayOS — /api/v1/backup/*

Provides safe online hot-backups (via sqlite3.backup) and verified restores
for local customer PC installations, plus JSON snapshot export for PostgreSQL.
"""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import unquote

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from app.api.dependencies import get_db, require_permission
from app.core.deployment import is_cloud
from app.core.settings import get_settings
from app.database.base import Base
from app.database.session import get_engine
from app.models.settings import BusinessSettings
from app.models.user import User
from app.schemas.base import SuccessResponse
from app.services.audit import AuditService

router = APIRouter(prefix="/backup", tags=["Backup & Restore"])

_SQLITE_MAGIC = b"SQLite format 3\x00"
_MAX_RESTORE_BYTES = 250 * 1024 * 1024


def _resolve_sqlite_path(database_url: str) -> Optional[Path]:
    """Return the local filesystem Path for a file-based SQLite URL, or None."""
    if not database_url.startswith("sqlite"):
        return None
    if database_url in ("sqlite://", "sqlite:///:memory:"):
        return None
    raw = database_url.split(":///", 1)[-1] if ":///" in database_url else database_url.split("://", 1)[-1]
    raw = unquote(raw.split("?", 1)[0])
    if not raw or raw == ":memory:":
        return None
    return Path(raw).resolve()


def _resolve_backup_dir(db: Session) -> Path:
    """Resolve and ensure the backup directory exists."""
    cfg = get_settings()
    biz = db.scalars(select(BusinessSettings)).first()
    if biz and biz.backup_storage_path:
        candidate = Path(biz.backup_storage_path).expanduser()
        candidate.mkdir(parents=True, exist_ok=True)
        return candidate

    sqlite_path = _resolve_sqlite_path(cfg.DATABASE_URL)
    if sqlite_path is not None:
        backup_dir = sqlite_path.parent / "backups"
    else:
        backup_dir = Path(cfg.UPLOAD_PATH).resolve().parent / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    return backup_dir


def _sqlite_hot_backup(src_path: Path, dst_path: Path) -> None:
    """Perform a consistent online SQLite backup using sqlite3.Connection.backup."""
    src_conn = sqlite3.connect(str(src_path))
    dst_conn = sqlite3.connect(str(dst_path))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()


def _export_json_snapshot(dst_path: Path) -> None:
    """Export all tables as a JSON snapshot (fallback for PostgreSQL / in-memory)."""
    engine = get_engine()
    snapshot: dict[str, Any] = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "dialect": engine.dialect.name,
        "tables": {},
    }
    with engine.connect() as conn:
        for table in Base.metadata.sorted_tables:
            rows = conn.execute(table.select()).mappings().all()
            snapshot["tables"][table.name] = [
                {k: (v.isoformat() if hasattr(v, "isoformat") else str(v) if not isinstance(v, (int, float, bool, type(None), str)) else v)
                 for k, v in row.items()}
                for row in rows
            ]
    dst_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")


def _cleanup_file(path: Path) -> None:
    try:
        if path.exists():
            path.unlink()
    except OSError:
        pass


@router.get(
    "/info",
    response_model=SuccessResponse[dict],
    summary="Get database backup status and history",
)
def get_backup_info(
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("settings:manage")),
) -> SuccessResponse[dict]:
    cfg = get_settings()
    engine = get_engine()
    sqlite_path = _resolve_sqlite_path(cfg.DATABASE_URL)
    cloud = is_cloud()
    # A hosted server's disk is wiped on redeploy, so nothing is kept there.
    backup_dir = None if cloud else _resolve_backup_dir(db)
    entries = backup_dir.glob("niralay-backup-*") if backup_dir else []

    db_size = sqlite_path.stat().st_size if sqlite_path and sqlite_path.exists() else None
    backups = []
    for entry in sorted(entries, key=lambda p: p.stat().st_mtime, reverse=True)[:25]:
        stat = entry.stat()
        backups.append({
            "filename": entry.name,
            "size_bytes": stat.st_size,
            "created_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        })

    return SuccessResponse.of(data={
        "dialect": engine.dialect.name,
        "database_file": sqlite_path.name if sqlite_path else None,
        "database_path": str(sqlite_path) if sqlite_path else None,
        "database_size_bytes": db_size,
        "backup_directory": str(backup_dir) if backup_dir else None,
        "cloud": cloud,
        "restore_supported": sqlite_path is not None,
        "backups": backups,
    })


@router.post(
    "/create",
    response_model=SuccessResponse[dict],
    status_code=status.HTTP_201_CREATED,
    summary="Create a local database backup snapshot",
)
def create_backup(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("settings:manage")),
) -> SuccessResponse[dict]:
    cfg = get_settings()
    if is_cloud():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Backups are not stored on the cloud server. Use Download Backup Copy.",
        )
    sqlite_path = _resolve_sqlite_path(cfg.DATABASE_URL)
    backup_dir = _resolve_backup_dir(db)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")

    if sqlite_path is not None and sqlite_path.exists():
        dst = backup_dir / f"niralay-backup-{stamp}.db"
        _sqlite_hot_backup(sqlite_path, dst)
    else:
        dst = backup_dir / f"niralay-backup-{stamp}.json"
        _export_json_snapshot(dst)

    AuditService(db).log(
        "BACKUP_CREATED",
        actor_id=current_user.id,
        actor_uuid=str(current_user.uuid),
        resource_type="database",
        resource_id=dst.name,
    )

    return SuccessResponse.of(
        data={
            "filename": dst.name,
            "path": str(dst),
            "size_bytes": dst.stat().st_size,
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
        message=f"Backup created: {dst.name}",
    )


@router.get(
    "/download",
    summary="Download a live database backup file",
)
def download_backup(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("settings:manage")),
):
    cfg = get_settings()
    sqlite_path = _resolve_sqlite_path(cfg.DATABASE_URL)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")

    if sqlite_path is not None and sqlite_path.exists():
        fd, tmp_name = tempfile.mkstemp(prefix="niralay_dl_", suffix=".db")
        os.close(fd)
        tmp_path = Path(tmp_name)
        _sqlite_hot_backup(sqlite_path, tmp_path)
        filename = f"niralay-backup-{stamp}.db"
        media_type = "application/x-sqlite3"
    else:
        fd, tmp_name = tempfile.mkstemp(prefix="niralay_dl_", suffix=".json")
        os.close(fd)
        tmp_path = Path(tmp_name)
        _export_json_snapshot(tmp_path)
        filename = f"niralay-backup-{stamp}.json"
        media_type = "application/json"

    AuditService(db).log(
        "BACKUP_DOWNLOADED",
        actor_id=current_user.id,
        actor_uuid=str(current_user.uuid),
        resource_type="database",
        resource_id=filename,
    )

    return FileResponse(
        path=str(tmp_path),
        filename=filename,
        media_type=media_type,
        background=BackgroundTask(_cleanup_file, tmp_path),
    )


@router.post(
    "/restore",
    response_model=SuccessResponse[dict],
    summary="Restore local SQLite database from an uploaded .db backup",
)
async def restore_backup(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("settings:manage")),
) -> SuccessResponse[dict]:
    cfg = get_settings()
    sqlite_path = _resolve_sqlite_path(cfg.DATABASE_URL)
    if sqlite_path is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="In-app restore is only supported for local file-based SQLite databases.",
        )

    raw_bytes = await file.read(_MAX_RESTORE_BYTES + 1)
    if len(raw_bytes) < 100 or len(raw_bytes) > _MAX_RESTORE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid backup file size.",
        )
    if not raw_bytes.startswith(_SQLITE_MAGIC):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file format. Please upload a valid Niralay Billing .db backup file.",
        )

    fd, tmp_name = tempfile.mkstemp(prefix="niralay_restore_", suffix=".db")
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        tmp_path.write_bytes(raw_bytes)
        check_conn = sqlite3.connect(str(tmp_path))
        try:
            integrity = check_conn.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Backup file failed SQLite integrity check.",
                )
            tables = {
                row[0]
                for row in check_conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            if not {"users", "bills"}.issubset(tables):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Uploaded file is not a valid Niralay Billing database.",
                )
        finally:
            check_conn.close()

        # Take a safety backup before overwriting
        backup_dir = _resolve_backup_dir(db)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        safety_path = backup_dir / f"pre-restore-{stamp}.db"
        if sqlite_path.exists():
            _sqlite_hot_backup(sqlite_path, safety_path)

        # Release open pooled connections, perform online restore, and reset pool
        db.commit()
        get_engine().dispose()
        _sqlite_hot_backup(tmp_path, sqlite_path)
        get_engine().dispose()

        AuditService(db).log(
            "BACKUP_RESTORED",
            actor_id=current_user.id,
            actor_uuid=str(current_user.uuid),
            resource_type="database",
            resource_id=file.filename or "uploaded.db",
        )

        return SuccessResponse.of(
            data={
                "restored_from": file.filename or "uploaded.db",
                "safety_backup": safety_path.name if safety_path.exists() else None,
            },
            message="Database restored successfully. Please refresh or sign in again.",
        )
    finally:
        _cleanup_file(tmp_path)
