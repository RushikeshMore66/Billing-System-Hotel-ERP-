# NiralayOS — Architecture & Project File Structure

NiralayOS is a hospitality ERP and billing platform built for **Niralay Resort**. It supports:
- **Local PC Mode** (single-command SQLite + static Next.js export served on `http://127.0.0.1:8000`)
- **Resort Wi-Fi / Mobile LAN Mode** (PWA-enabled responsive web app reachable from phones/tablets at `http://<pc-ip>:8000`)
- **Cloud / Production Mode** (Next.js frontend + FastAPI container + PostgreSQL / Supabase)

---

## 1. High-Level System Architecture

```
+-----------------------+          +------------------------------------------+
| Desktop / Mobile PWA  |  HTTP    | FastAPI Application (apps/api)           |
| (apps/web, Next.js 15)| <------> |  - /api/v1/*  REST API + JWT Auth        |
| - Responsive AppShell |  JSON    |  - /ping, /api/v1/health/ready           |
| - Mobile Drawer & Nav |          |  - /api/v1/night-summary/* (AI Digest)   |
| - Typed API Client    |          |  - /api/v1/backup/* (Hot SQLite Backup)  |
+-----------------------+          |  - /* Static Web UI (in Local/LAN Mode)  |
                                   +--------------------+---------------------+
                                                        |
                                            SQLAlchemy 2.0 + Alembic
                                                        |
                                   +--------------------v---------------------+
                                   | Database                                 |
                                   |  - SQLite (%LOCALAPPDATA%\NiralayOS)     |
                                   |  - PostgreSQL (LAN Multi-PC / Cloud)     |
                                   +------------------------------------------+
```

---

## 2. Layered Backend Architecture (`apps/api/app/`)

Every backend domain follows a strict 4-layer separation:
**Router (`api/v1/`) → Schema (`schemas/`) → Service (`services/`) → Repository (`repositories/`) → Model (`models/`)**

- **Routers (`app/api/v1/`)** — HTTP routing, request validation, permission enforcement (`require_permission`), and standard response envelopes (`SuccessResponse[T]`, `PaginatedResponse[T]`, `ErrorResponse`).
- **Services (`app/services/`)** — Business rules, server-side billing/tax calculations, reservation overlap checks, night audit aggregation, and AI digest generation.
- **Repositories (`app/repositories/`)** — SQLAlchemy queries, filtering, pagination, and soft-delete isolation.
- **Models (`app/models/`)** — SQLAlchemy 2.0 declarative models with `AuditMixin` (`id`, `uuid`, `created_at`, `updated_at`, `created_by`, `updated_by`, `is_active`).
- **Core & Middleware (`app/core/`, `app/middleware/`)** — Pydantic v2 `Settings`, JWT + bcrypt auth, startup seeding (`seeder.py`), nightly audit scheduler (`lifespan.py`), LAN/CORS policy (`cors.py`), request ID, structured logging, and public booking rate limiting.

### Standard API Envelopes
- **Single item / action (`SuccessResponse<T>`):** `{ "success": true, "data": T, "message": "...", "meta": {...} }`
- **Paginated list (`PaginatedResponse<T>`):** `{ "success": true, "data": T[], "pagination": { "page", "page_size", "total", "total_pages", "has_next", "has_prev" }, "meta": {...} }`
- **Errors (`ErrorResponse`):** `{ "success": false, "error_code": "...", "message": "...", "details": [...] }`

---

## 3. Frontend Architecture (`apps/web/`)

- **App Router Pages (`apps/web/app/`)**
  - `/login` — Staff authentication
  - `/dashboard` — Live KPIs, revenue/occupancy charts, Night Brief shortcut, alerts
  - `/billing` — POS & Invoice management, GST invoice print/PDF, Cash/UPI/Card payment recording, voiding
  - `/reservations` — Guest reservations, check-in/out workflow, room bill handoff, CSV export
  - `/rooms` — Room inventory & housekeeping status management
  - `/restaurant` — Table floor plan, menu item & category management, table billing
  - `/inventory` — Stock levels, low/critical alerts, stock in/out/wastage movements
  - `/employees` — Staff accounts, role assignments, active/inactive management
  - `/finance` — Monthly revenue, 30-day cash flow, expense recording & CSV export
  - `/ai-insights` — Live operational insights from stock, receivables, and occupancy data
  - `/night-report` — Owner Night Brief (AI narrative, payment counter breakdown, bills, WhatsApp copy, email, print)
  - `/settings` — Property & GSTIN profile, tax & payment setup, night audit schedule, mobile LAN URLs, DB backup/restore, password change
  - `/help` — Live system diagnostics (`/health/ready`) and launch checklist
- **Shell & Navigation (`apps/web/shell/`)**
  - `AppShell.tsx` — Auth guard, desktop collapsible sidebar, mobile slide-over drawer, sticky mobile bottom navigation
  - `Sidebar.tsx` — Sectioned navigation across Operations, Management, and System
  - `Topbar.tsx` — `Ctrl+K` quick jump, property header, real-time low-stock alerts popover, profile menu
- **API Client (`apps/web/services/api.ts`)**
  - `getApiBase()` dynamically resolves `/api/v1` (single-origin local/LAN mode), `http://<lan-host>:8000/api/v1` (Next dev over Wi-Fi), or `NEXT_PUBLIC_API_URL`.
  - `apiFetch()` handles JWT bearer injection, automatic refresh-token rotation on `401`, `FormData` uploads, and normalizes backend `PaginatedResponse` (`data` + `pagination`) into unified `items`/`total`/`page`/`size`/`pages` alongside `data`/`pagination`.
- **PWA (`apps/web/public/`)**
  - `manifest.json` and `icon.svg` enable mobile **Add to Home Screen** installability.

---

## 4. Repository Directory Tree

```text
niralay-os/
├── ARCHITECTURE.md               # System architecture & directory guide
├── DEPLOY.md                     # Cloud production deploy guide (Docker/Supabase/Vercel)
├── LOCAL_SETUP.md                # Local PC & Resort Wi-Fi setup guide
├── README.md                     # Quick-start overview
├── docker-compose.yml            # Local PostgreSQL container (optional)
├── package.json                  # npm workspaces + Turborepo scripts
├── render.yaml                   # Render Docker blueprint for FastAPI API
├── setup-local.bat               # One-time Windows local setup & desktop shortcut
├── start-niralay.bat             # Launch Local Browser Mode (127.0.0.1:8000)
├── start-niralay-lan.bat         # Launch PC + Mobile Resort Wi-Fi Mode (0.0.0.0:8000)
└── apps/
    ├── api/                      # FastAPI backend
    │   ├── .env.example          # Environment template
    │   ├── Dockerfile            # Production container image
    │   ├── alembic.ini           # Alembic config
    │   ├── local_server.py       # Local PC / LAN launcher (SQLite + static UI)
    │   ├── requirements.txt      # Pinned runtime dependencies
    │   ├── requirements-dev.txt  # Test dependencies
    │   ├── app/
    │   │   ├── main.py           # FastAPI entry point + security headers + static UI mount
    │   │   ├── api/              # Router registry, auth/RBAC deps, v1 endpoints
    │   │   ├── core/             # Settings, security, Supabase auth, lifespan, seeder
    │   │   ├── database/         # SQLAlchemy engine, session, health probes
    │   │   ├── middleware/       # CORS (incl. LAN regex), logging, rate limits
    │   │   ├── models/           # SQLAlchemy ORM models
    │   │   ├── repositories/     # Data-access layer
    │   │   ├── schemas/          # Pydantic v2 request/response schemas
    │   │   └── services/         # Business logic & AI night summary engine
    │   ├── migrations/           # Alembic schema versions (0002..0008)
    │   └── tests/                # Pytest test suite
    └── web/                      # Next.js 15 / React 19 frontend
        ├── next.config.mjs       # Static export toggle (NIRALAY_LOCAL/CF_PAGES)
        ├── wrangler.jsonc        # Cloudflare Workers Static Assets config
        ├── app/                  # App Router pages & layouts
        ├── lib/                  # Supabase Auth client singleton
        ├── providers/            # AuthProvider context
        ├── public/               # PWA manifest.json, icon.svg, _headers
        ├── services/             # Typed API client (api.ts)
        ├── shell/                # Responsive AppShell, Sidebar, Topbar
        └── styles/               # Tailwind + NDL design system CSS & print styles
```
