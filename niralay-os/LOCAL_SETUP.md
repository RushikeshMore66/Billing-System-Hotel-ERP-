# Running NiralayOS Locally on a Customer PC (Browser Mode)

NiralayOS runs completely locally on a customer's Windows PC using an embedded SQLite database and serves both the API and the web UI from a single local server (`http://127.0.0.1:8000`) in Chrome or Edge — **no Docker or external PostgreSQL installation required**.

## First-Time Setup (One Time)

1. Ensure **Python 3.11+** and **Node.js 20+** are installed.
2. Double-click **`setup-local.bat`** (or run it from a terminal in `niralay-os/`).
   - Installs Python & Node dependencies
   - Builds the static web UI (`apps/web/out`) configured with `NEXT_PUBLIC_API_URL=/api/v1`
   - Creates a **NiralayOS Billing** shortcut on the Desktop

## Daily Launch

Double-click the **NiralayOS Billing** Desktop shortcut (or `start-niralay.bat`).
- Starts the local server on `http://127.0.0.1:8000`
- Automatically opens Chrome/Edge to the dashboard/login screen
- If already running, opening the shortcut again opens a new browser tab instead of failing

## Mobile Wi-Fi Access (Phones & Tablets on Resort Wi-Fi)

To let staff and the resort owner use NiralayOS from mobile phones on the same Wi-Fi network:

1. Double-click **`start-niralay-lan.bat`** instead of `start-niralay.bat` (this sets `NIRALAY_LAN=1` and binds `0.0.0.0:8000`).
2. If Windows Defender Firewall prompts, allow access on **Private networks**.
3. Open **Settings → Nightly Owner Report & Mobile Access** (or check the server console) to see your live **Mobile Wi-Fi URL** (e.g. `http://192.168.1.42:8000`).
4. Open that URL in Chrome (Android) or Safari (iOS) on your phone and tap **Add to Home Screen** to install it like a native app.

## Nightly Owner AI Digest (`/night-report`)

NiralayOS includes a nightly End-of-Day summary built for the resort owner:
- Aggregates today's total billed, collected, pending dues, payment modes (Cash / UPI / Card / Bank Transfer), room occupancy, check-ins/check-outs, expenses, net cash estimate, and top-selling items.
- Works **100% offline** with a deterministic executive summary; if `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured in `apps/api/.env` (or Windows environment variables), it enriches the narrative automatically.
- **Setup in Settings → Nightly Owner Report & Mobile Access:**
  - Set **Owner Report Email**, **Night Report Time** (default `22:00`), and toggle **Auto-Generate Nightly**.
  - For automatic or 1-tap email delivery, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM_EMAIL` in `apps/api/.env`.
  - Without SMTP, you can still tap **Copy WhatsApp Digest** on `/night-report` and paste directly to WhatsApp, or **Print Night Report**.

## First Login & Onboarding Checklist

1. Sign in with the bootstrap admin credentials:
   - **Email:** `admin@niralayos.com`
   - **Password:** `Admin@NiralayOS2024!`
2. Go to **Settings → Security & Password** and change the admin password immediately.
3. Go to **Settings → Property & GST Profile** to set your hotel/restaurant name, address, phone, GSTIN, and invoice prefix.
4. Go to **Settings → Billing & Taxes** to review GST rates, payment methods, and invoice numbering.
5. Add your Rooms, Menu Items, and Staff accounts.

## Where Customer Data Lives & Backups

- Database, uploaded receipts/images, secret key, and backups are stored in:
  `%LOCALAPPDATA%\NiralayOS\`
  - `niralay.db` — SQLite database
  - `uploads\` — Uploaded documents/images
  - `backups\` — Local backup snapshots
- You can create, download (`.db`), and restore backups directly inside the app under **Settings → Backup & Restore**.

## Using Supabase (PC + Mobile Wi-Fi with Supabase Backend)

To run your PC + Mobile Resort Wi-Fi server against **Supabase Postgres** (with Hybrid Auth so both Supabase Auth and local staff logins work seamlessly on LAN):

1. Restore / ensure your Supabase project is active in the Supabase Dashboard.
2. In `apps/api/.env`, set:
   ```env
   DATABASE_URL=postgresql://postgres.<project-ref>:<DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ALLOW_LAN_ORIGINS=true
   SUPABASE_AUTH_ENABLED=true
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_PUBLISHABLE_KEY=<your-sb_publishable_key>
   SUPABASE_ALLOW_LOCAL_LOGIN=true
   ```
   *(To use Supabase as the database only with built-in local login, keep `SUPABASE_AUTH_ENABLED=false`.)*
3. Double-click **`start-niralay-lan.bat`**.
   - `local_server.py` automatically detects `DATABASE_URL` in `apps/api/.env`, applies Alembic migrations (`0002`..`0008`, including Postgres RLS), seeds default roles/admin if missing, and prints your PC URL (`http://127.0.0.1:8000/`) and Mobile Wi-Fi URL (`http://<pc-ip>:8000/`).
   - Set `NIRALAY_USE_ENV_DB=0` anytime to temporarily fall back to local SQLite.
