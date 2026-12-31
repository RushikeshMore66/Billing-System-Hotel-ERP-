"""
Local & Resort LAN Browser Mode launcher for NiralayOS.

Starts the FastAPI server + serves the built static web UI on http://127.0.0.1:8000
(and http://<lan-ip>:8000 when NIRALAY_LAN=1 / start-niralay-lan.bat is used).

Database auto-selection:
  - If DATABASE_URL is configured in environment or apps/api/.env(.production.local)
    (e.g. Supabase Postgres Session Pooler), uses that database and automatically runs
    Alembic migrations on startup.
  - Otherwise stores SQLite data, uploads, backups, and secret key persistently in
    %LOCALAPPDATA%\\NiralayOS (or NIRALAY_DATA_DIR). Set NIRALAY_USE_ENV_DB=0 to force SQLite.

If NiralayOS is already running on the configured port, it opens a new browser tab
to the running instance instead of failing with a port conflict.
"""

from __future__ import annotations

import os
import secrets
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values

_PLACEHOLDER_MARKERS = ("CHANGE_ME", "<YOUR", "[YOUR-PASSWORD]", "user:password@host")


def _default_data_dir() -> Path:
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA")
        if base:
            return Path(base) / "NiralayOS"
    return Path.home() / ".niralayos"


def _detect_lan_ips() -> list[str]:
    ips: list[str] = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(0.5)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                ips.append(ip)
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if isinstance(ip, str) and not ip.startswith("127.") and not ip.startswith("169.254.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips


def _normalize_db_url(raw: str) -> str:
    url = raw.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    return url


def _is_usable_external_db_url(raw: str | None) -> bool:
    if not raw:
        return False
    val = raw.strip()
    if not val:
        return False
    if any(marker in val for marker in _PLACEHOLDER_MARKERS):
        return False
    return val.startswith(("postgresql://", "postgres://", "postgresql+psycopg2://"))


def _resolve_env_database_url(api_dir: Path) -> str:
    """Return a usable external DATABASE_URL from process env or .env files, else ''."""
    candidates: list[str | None] = [os.environ.get("DATABASE_URL")]
    for env_name in (".env.production.local", ".env"):
        env_path = api_dir / env_name
        if env_path.is_file():
            values = dotenv_values(env_path)
            candidates.append(values.get("DATABASE_URL"))

    for raw in candidates:
        if _is_usable_external_db_url(raw):
            return _normalize_db_url(raw or "")
    return ""


def _describe_database(database_url: str) -> str:
    if database_url.startswith("sqlite"):
        return f"Local SQLite ({database_url.replace('sqlite:///', '')})"
    parsed = urlsplit(database_url)
    host = parsed.hostname or "unknown-host"
    port = f":{parsed.port}" if parsed.port else ""
    db_name = parsed.path.lstrip("/") or "postgres"
    label = "Supabase / PostgreSQL" if "supabase" in host.lower() else "PostgreSQL"
    return f"{label} ({host}{port}/{db_name})"


def _bootstrap_env() -> tuple[int, str, str]:
    api_dir = Path(__file__).resolve().parent
    data_dir = Path(os.environ.get("NIRALAY_DATA_DIR") or _default_data_dir()).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "uploads").mkdir(parents=True, exist_ok=True)
    (data_dir / "backups").mkdir(parents=True, exist_ok=True)

    port = int(os.environ.get("NIRALAY_PORT", "8000"))
    lan_mode = os.environ.get("NIRALAY_LAN", "0") == "1"
    host = "0.0.0.0" if lan_mode else "127.0.0.1"

    secret_file = data_dir / ".secret_key"
    if not secret_file.exists():
        secret_file.write_text(secrets.token_hex(32), encoding="utf-8")

    os.environ["NIRALAY_LOCAL"] = "1"
    os.environ.setdefault("ENVIRONMENT", "development")
    os.environ.setdefault("DEBUG", "false")

    use_env_flag = os.environ.get("NIRALAY_USE_ENV_DB")
    env_db_url = _resolve_env_database_url(api_dir)

    if use_env_flag == "0":
        db_path = (data_dir / "niralay.db").as_posix()
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path}"
    elif use_env_flag == "1":
        if env_db_url:
            os.environ["DATABASE_URL"] = env_db_url
    elif env_db_url:
        os.environ["DATABASE_URL"] = env_db_url
    else:
        db_path = (data_dir / "niralay.db").as_posix()
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path}"

    os.environ.setdefault("SECRET_KEY", secret_file.read_text(encoding="utf-8").strip())
    os.environ.setdefault("UPLOAD_PATH", str(data_dir / "uploads"))
    os.environ.setdefault("LOG_FORMAT", "text")
    os.environ["SERVER_HOST"] = host
    os.environ["SERVER_PORT"] = str(port)
    if lan_mode:
        os.environ.setdefault("ALLOW_LAN_ORIGINS", "true")
    os.environ["ALLOWED_ORIGINS"] = (
        f'["http://127.0.0.1:{port}","http://localhost:{port}","http://localhost:3000"]'
    )

    # Auto-detect built static web export if NIRALAY_WEB_DIST isn't explicitly set
    if not os.environ.get("NIRALAY_WEB_DIST"):
        repo_web_out = api_dir.parent / "web" / "out"
        if repo_web_out.is_dir():
            os.environ["NIRALAY_WEB_DIST"] = str(repo_web_out)

    return port, str(data_dir), host


def _ensure_postgres_migrations(api_dir: Path, database_url: str) -> None:
    """Apply pending Alembic migrations automatically when booting against PostgreSQL / Supabase."""
    if database_url.startswith("sqlite") or os.environ.get("NIRALAY_SKIP_MIGRATIONS") == "1":
        return

    from alembic import command
    from alembic.config import Config

    alembic_ini = api_dir / "alembic.ini"
    if not alembic_ini.is_file():
        return

    print("Checking Supabase / PostgreSQL schema migrations (alembic upgrade head)...")
    try:
        alembic_cfg = Config(str(alembic_ini))
        alembic_cfg.set_main_option("script_location", str(api_dir / "migrations"))
        alembic_cfg.set_main_option("sqlalchemy.url", database_url)
        command.upgrade(alembic_cfg, "head")
        print("Database schema is up to date.")
    except Exception as exc:
        print(
            "\n[ERROR] Could not connect/migrate Supabase PostgreSQL database:\n"
            f"  {exc}\n\n"
            "Check:\n"
            "  1. Your Supabase project is restored/active (not paused) in the Supabase Dashboard.\n"
            "  2. DATABASE_URL in apps/api/.env uses the Session Pooler URL (port 5432, ?sslmode=require).\n"
            "  3. Or set NIRALAY_USE_ENV_DB=0 temporarily to fall back to local SQLite.\n",
            file=sys.stderr,
        )
        sys.exit(1)


def _is_already_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/ping", timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def _open_browser_when_ready(url: str, port: int) -> None:
    deadline = time.monotonic() + 20.0
    while time.monotonic() < deadline:
        if _is_already_running(port):
            webbrowser.open(url)
            return
        time.sleep(0.3)


if __name__ == "__main__":
    api_dir = Path(__file__).resolve().parent
    port, data_dir, host = _bootstrap_env()
    url = f"http://127.0.0.1:{port}/"

    if _is_already_running(port):
        print(f"Niralay Billing is already running at {url} — opening browser...")
        webbrowser.open(url)
        sys.exit(0)

    from app.core.settings import get_settings

    cfg = get_settings()
    _ensure_postgres_migrations(api_dir, cfg.DATABASE_URL)

    web_dist = os.environ.get("NIRALAY_WEB_DIST", "")
    if not web_dist:
        print(
            "WARNING: Static web export (apps/web/out) not found.\n"
            "Run setup-local.bat first to build the frontend UI, or run Next.js separately.",
            file=sys.stderr,
        )

    auth_mode = (
        "Supabase Auth + Hybrid Local LAN Login"
        if (cfg.SUPABASE_AUTH_ENABLED and cfg.SUPABASE_ALLOW_LOCAL_LOGIN)
        else ("Supabase Auth Only" if cfg.SUPABASE_AUTH_ENABLED else "Local JWT Auth")
    )

    print(f"Starting Niralay Billing locally at {url}")
    if host == "0.0.0.0":
        lan_ips = _detect_lan_ips()
        for ip in lan_ips:
            print(f"Mobile URL (Resort Wi-Fi): http://{ip}:{port}/")
        if not lan_ips:
            print(f"LAN mode enabled on 0.0.0.0:{port} (no active Wi-Fi/LAN IPv4 detected)")
    print(f"Database: {_describe_database(cfg.DATABASE_URL)}")
    print(f"Auth mode: {auth_mode}")
    print(f"Local files directory: {data_dir}")

    if os.environ.get("NIRALAY_NO_BROWSER") != "1":
        threading.Thread(
            target=_open_browser_when_ready,
            args=(url, port),
            daemon=True,
        ).start()

    import uvicorn
    from app.main import app  # noqa: E402

    uvicorn.run(app, host=host, port=port, log_level="info")
