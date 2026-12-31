"""Tests for the database backup and restore endpoints."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.settings import get_settings


def test_backup_info_create_download_and_restore(
    superuser_client: TestClient, tmp_path: Path, monkeypatch
):
    db_file = tmp_path / "live.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("CREATE TABLE bills (id INTEGER PRIMARY KEY, total REAL)")
    conn.execute("INSERT INTO users (id, name) VALUES (1, 'Alice')")
    conn.commit()
    conn.close()

    cfg = get_settings()
    monkeypatch.setattr(cfg, "DATABASE_URL", f"sqlite:///{db_file.as_posix()}")

    res = superuser_client.get("/api/v1/backup/info")
    assert res.status_code == 200
    body = res.json()["data"]
    assert body["restore_supported"] is True
    assert body["database_file"] == "live.db"

    create_res = superuser_client.post("/api/v1/backup/create")
    assert create_res.status_code == 201
    created = create_res.json()["data"]
    assert created["filename"].startswith("niralay-backup-")
    backup_path = Path(created["path"])
    assert backup_path.exists()

    dl_res = superuser_client.get("/api/v1/backup/download")
    assert dl_res.status_code == 200
    assert dl_res.content.startswith(b"SQLite format 3\x00")

    # Modify live DB, then restore from the backup we created
    conn2 = sqlite3.connect(str(db_file))
    conn2.execute("DELETE FROM users")
    conn2.commit()
    conn2.close()

    restore_res = superuser_client.post(
        "/api/v1/backup/restore",
        files={"file": (backup_path.name, backup_path.read_bytes(), "application/x-sqlite3")},
    )
    assert restore_res.status_code == 200

    conn3 = sqlite3.connect(str(db_file))
    rows = conn3.execute("SELECT name FROM users").fetchall()
    conn3.close()
    assert rows == [("Alice",)]


def test_backup_restore_rejects_invalid_file(
    superuser_client: TestClient, tmp_path: Path, monkeypatch
):
    db_file = tmp_path / "live.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY)")
    conn.execute("CREATE TABLE bills (id INTEGER PRIMARY KEY)")
    conn.close()

    cfg = get_settings()
    monkeypatch.setattr(cfg, "DATABASE_URL", f"sqlite:///{db_file.as_posix()}")

    res = superuser_client.post(
        "/api/v1/backup/restore",
        files={"file": ("bad.db", b"not-a-sqlite-file" * 20, "application/octet-stream")},
    )
    assert res.status_code == 400
    assert "Invalid file format" in res.json()["detail"]


def test_backup_requires_auth(client: TestClient):
    orig = client.headers.pop("Authorization", None)
    try:
        res = client.get("/api/v1/backup/info")
        assert res.status_code == 401
    finally:
        if orig is not None:
            client.headers["Authorization"] = orig


def test_cloud_mode_never_stores_backups_on_the_server(
    superuser_client: TestClient, tmp_path: Path, monkeypatch
):
    cfg = get_settings()
    monkeypatch.delenv("NIRALAY_LOCAL", raising=False)
    monkeypatch.setattr(cfg, "DATABASE_URL", "postgresql+psycopg2://u@db.example.com/app")
    monkeypatch.setattr(cfg, "UPLOAD_PATH", str(tmp_path / "uploads"))

    info = superuser_client.get("/api/v1/backup/info").json()["data"]
    assert info["cloud"] is True
    assert info["backup_directory"] is None
    assert info["backups"] == []

    assert superuser_client.post("/api/v1/backup/create").status_code == 400
    assert not (tmp_path / "backups").exists()

    network = superuser_client.get("/api/v1/night-summary/network-info").json()["data"]
    assert network["cloud"] is True
    assert network["local_urls"] == []
    assert network["lan_enabled"] is False
