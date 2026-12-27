# NiralayOS — Niralay Resort Billing & Operations Platform

Enterprise hospitality management, GST billing & POS, mobile resort management, and automated Nightly AI Owner Digest.

## Quick Start (Customer PC & Mobile Wi-Fi)

1. Run [setup-local.bat](setup-local.bat) once on the resort PC to install dependencies, build the local web bundle, and create a Desktop shortcut.
2. Launch:
   - **PC only:** Double-click [start-niralay.bat](start-niralay.bat) (`http://127.0.0.1:8000`)
   - **PC + Mobile on Resort Wi-Fi:** Double-click [start-niralay-lan.bat](start-niralay-lan.bat) and open the printed `http://<pc-ip>:8000` URL on any phone/tablet.
3. Sign in with the bootstrap admin (`admin@niralayos.com` / `Admin@NiralayOS2024!`), then change your password and configure **Property & GSTIN** and **Nightly Owner Report** in **Settings**.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, API envelopes, and complete repository structure
- [LOCAL_SETUP.md](LOCAL_SETUP.md) — Local customer PC installation, SQLite backups, and mobile Wi-Fi usage
- [DEPLOY.md](DEPLOY.md) — Cloud deployment guide (Supabase Postgres + Docker API + Vercel)

## Verification Commands

```bash
# Backend API tests
cd apps/api && python -m pytest -q

# Local static web build
cd apps/web && set NIRALAY_LOCAL=1 && set NEXT_PUBLIC_API_URL=/api/v1 && npx next build
```
