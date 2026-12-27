# Deploying NiralayOS (Cloudflare + Supabase + FastAPI)

Model: **one Supabase project (Postgres + Auth) and one FastAPI deployment per customer**. The web app (`apps/web`) builds to a static Next.js export deployed on **Cloudflare Workers Static Assets / Cloudflare Pages**.

```
Browser
  ├─► Cloudflare Workers / Pages (apps/web static export)
  ├─► Supabase Auth (email/password sign-in, session refresh, password reset)
  └─► FastAPI Container (apps/api, Docker on Render / Railway / Fly)
        ├─► Verifies Supabase JWT (JWKS or legacy HS256 secret) → maps to app RBAC
        └─► Supabase Postgres (Session Pooler, port 5432, SSL required)
```

---

## 1. Database & Auth (Supabase)

1. Restore or create a Supabase project in the region closest to your property (your currently linked project is `https://ubnxqookffeondmtsarn.supabase.co` — restore it in the Supabase Dashboard if paused).
2. **Database connection string**: Project Settings → Database → Connect → **Session pooler** (port `5432`). Append `?sslmode=require`. Never commit it.
3. **Schema & RLS**: Run `alembic upgrade head` against the project (the API Docker container also runs this automatically on boot). Migration `0008_supabase_auth_and_rls`:
   - Adds nullable unique `users.supabase_user_id` for linking `auth.users.id`.
   - Enables **Row-Level Security (RLS) on every table** in `public` with no anon/authenticated policies. The API connects as `postgres` (bypasses RLS); the public Supabase Data API sees zero rows.
   - Verify with `SELECT version_num FROM alembic_version;` → `0008_supabase_auth_and_rls`.
4. **Supabase Auth configuration**:
   - Authentication → Sign In / Providers → enable **Email**.
   - Authentication → URL Configuration:
     - **Site URL**: `https://<your-cloudflare-domain>`
     - **Redirect URLs**: `https://<your-cloudflare-domain>/login?recovery=1` (and any staging/custom domain).
   - **Disable public sign-ups** (Authentication → Sign In / Providers → Email → disable "Allow new users to sign up") — invite staff manually instead so only authorized users exist.
   - Create the first admin user in Authentication → Users matching `ADMIN_EMAIL`. On first login, the API automatically links `auth.users.id` to the seeded `users` row with the same email and preserves full RBAC permissions.
5. **Keys**:
   - **Web (`apps/web`)**: Only use `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...` or legacy anon key).
   - **API (`apps/api`)**: Never use the Supabase *secret* / `service_role` key. Modern projects verify JWTs via JWKS (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`). Legacy HS256 projects also set `SUPABASE_JWT_SECRET`.

---

## 2. API (`apps/api`, Docker — Render / Railway / Fly)

A ready-to-use Render Blueprint is provided at [`render.yaml`](./render.yaml). The container runs `alembic upgrade head` and then `uvicorn` on `$PORT`.

| Variable | Value |
| --- | --- |
| `ENVIRONMENT` | `production` |
| `DEBUG` | `false` |
| `DATABASE_URL` | Session pooler URL from step 1 (`?sslmode=require`) |
| `SECRET_KEY` | `python -c "import secrets; print(secrets.token_hex(32))"` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap admin email (must match your Supabase Auth admin email) + strong password |
| `ALLOWED_ORIGINS` | `["https://<your-cloudflare-domain>"]` (JSON list, no `*`) |
| `ALLOW_LAN_ORIGINS` | `false` in cloud production (`true` in local/resort LAN mode) |
| `TRUST_PROXY_HEADERS` | `true` (default in Docker image; required for per-IP rate limits) |
| `SUPABASE_AUTH_ENABLED` | `true` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_JWT_AUDIENCE` | `authenticated` |
| `SUPABASE_ALLOW_LOCAL_LOGIN` | `false` (strict Supabase Auth) or `true` (hybrid) |
| `SUPABASE_JWT_SECRET` | Optional — only required for legacy HS256 Supabase projects |
| `PUBLIC_READ_RATE_LIMIT_PER_MINUTE` | Optional, default `60` |
| `PUBLIC_BOOKING_RATE_LIMIT_PER_MINUTE` | Optional, default `5` |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | Optional — enhances `/night-report` AI narrative |
| `OWNER_REPORT_EMAIL` | Optional default recipient for nightly owner digest emails |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` | Optional SMTP credentials for emailing the nightly report |

The API **refuses to start** in production if `SECRET_KEY`, `ADMIN_PASSWORD`, or DB password are defaults, `DEBUG` is on, `ALLOWED_ORIGINS` contains `*`, or `SUPABASE_AUTH_ENABLED=true` without `SUPABASE_URL` / `SUPABASE_JWKS_URL` / `SUPABASE_JWT_SECRET`.

Health checks: `/ping` (liveness), `/api/v1/health/ready` (readiness, checks DB).

> **File uploads:** files are written to `UPLOAD_PATH`. `render.yaml` attaches a 1 GB persistent disk at `/app/uploads` (requires a paid plan; the free tier has no disk). The container entrypoint fixes the disk's ownership and then runs as an unprivileged user. On Railway/Fly, mount a volume at `/app/uploads` and set `UPLOAD_PATH=/app/uploads`.
>
> **DB connections:** `render.yaml` sets `DATABASE_POOL_SIZE=5` and `DATABASE_MAX_OVERFLOW=5` to stay under the Supabase session-pooler client limit. Raise them only on a larger Supabase plan.

---

## 3. Web (`apps/web`, Cloudflare Workers Static Assets / Pages)

The web app includes [`apps/web/wrangler.jsonc`](./apps/web/wrangler.jsonc) and security headers in [`apps/web/public/_headers`](./apps/web/public/_headers).

### Build-time environment variables (Cloudflare Dashboard or `.env.production`)

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://<api-domain>/api/v1` |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` (from Supabase Project Settings → API Keys) |
| `NEXT_STATIC_EXPORT` | `1` (set automatically by `npm run build:cf` or `CF_PAGES=1`) |

### Option A — Deploy via Wrangler CLI (Workers Static Assets)

```bash
cd niralay-os/apps/web
cp .env.example .env.production.local   # fill in your public URLs/keys
npm run build:cf                        # outputs static site to ./out
npx wrangler login
npx wrangler deploy                     # deploys using wrangler.jsonc
```

### Option B — Cloudflare Pages (Git integration)

- **Root directory**: `niralay-os/apps/web`
- **Build command**: `npm run build:cf`
- **Build output directory**: `out`
- Set the `NEXT_PUBLIC_*` variables in **Settings → Environment variables**.

> Cloudflare sets `CF_PAGES=1` automatically, which also activates Next.js static export (`output: "export"`).

---

## 4. First Launch Checklist

- [ ] Restore Supabase project and confirm `alembic upgrade head` reaches `0008_supabase_auth_and_rls`
- [ ] Confirm RLS is enabled on all `public` tables in Supabase Database Advisors
- [ ] Confirm public sign-ups are disabled in Supabase Auth
- [ ] Create admin user in Supabase Auth matching `ADMIN_EMAIL`
- [ ] Set Supabase Auth **Site URL** and **Redirect URLs** to the Cloudflare domain
- [ ] `GET https://<api>/api/v1/health/ready` returns `200`
- [ ] `GET https://<api>/api/v1/auth/config` returns `supabase_auth_enabled: true`
- [ ] Log in on the Cloudflare URL via Supabase Auth and verify `/dashboard` loads
- [ ] Test "Forgot password?" → email link → password recovery screen
- [ ] Add property profile, room types, rates, taxes, and menu
- [ ] Configure **Settings → Nightly Owner Report & Mobile Access**
- [ ] Verify public booking endpoint: `GET https://<api>/api/v1/public/room-types`
- [ ] Enable daily database backups (Supabase Pro includes daily backups)
- [ ] Attach custom domains + HTTPS on both Cloudflare web and API host

---

## 5. Resort LAN & Mobile Wi-Fi Mode (unchanged)

When `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_AUTH_ENABLED` are left unset/false, NiralayOS runs completely offline using SQLite and built-in JWT auth:

1. Build once with `setup-local.bat`.
2. Launch with **`start-niralay-lan.bat`** (runs `local_server.py` with `NIRALAY_LAN=1`, binding `0.0.0.0:8000`).
3. Allow port `8000` through Windows Defender Firewall (Private network).
4. Open the **Mobile Wi-Fi URL** on phones/tablets connected to the resort Wi-Fi and use **Add to Home Screen**.

---

## 6. Local Development & Tests

```bash
docker compose up -d db        # needs POSTGRES_PASSWORD set; binds 127.0.0.1 only
cd apps/api && cp .env.example .env && alembic upgrade head
uvicorn app.main:app --reload
cd apps/web && npm run dev
cd apps/api && python -m pytest -q    # API tests (SQLite, no Postgres needed)
```
