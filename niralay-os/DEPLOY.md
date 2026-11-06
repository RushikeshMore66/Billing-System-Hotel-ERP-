# Deploying Niralay Billing

Model: **one database and one API deployment per customer**. The web app is a
static-ish Next.js build pointed at that customer's API.

```
Browser -> Vercel (apps/web) -> API host (apps/api, Docker) -> Supabase Postgres
```

## 1. Database (Supabase)

1. Create a project (one per customer) in the region closest to them.
2. Schema: either run `alembic upgrade head` against the project, or apply the
   migrations through the Supabase connector. Alembic's `0006_add_website_source`
   must be the recorded version afterwards (`select * from alembic_version`).
3. Row-level security must be **on for every table** with no policies. The API
   connects as `postgres` (bypasses RLS); the public Supabase REST API sees nothing.
4. Connection string: Project Settings -> Database -> Connect -> **Session pooler**
   (port 5432). Append `?sslmode=require`. Never commit it.
5. Never use the Supabase *secret* key anywhere in this app. It is not needed.

## 2. API (Render / Railway / Fly, from `apps/api/Dockerfile`)

The container runs `alembic upgrade head` and then uvicorn on `$PORT`.

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | pooler string from step 1 |
| `SECRET_KEY` | `python -c "import secrets; print(secrets.token_hex(32))"` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the customer's first admin (strong password) |
| `ALLOWED_ORIGINS` | `["https://<customer-web-domain>"]` (JSON list, no `*`) |
| `TRUST_PROXY_HEADERS` | `true` (already the image default; needed for per-IP rate limits) |
| `PUBLIC_READ_RATE_LIMIT_PER_MINUTE` | optional, default 60 |
| `PUBLIC_BOOKING_RATE_LIMIT_PER_MINUTE` | optional, default 5 |

The API **refuses to start** in production if `SECRET_KEY`/`ADMIN_PASSWORD`/DB
password are defaults, `DEBUG` is on, or CORS contains `*`.

Health checks: `/ping` (liveness), `/api/v1/health/ready` (checks the database).

Uploaded files are written to local disk (`UPLOAD_PATH`). Container disks are
ephemeral on most hosts: attach a persistent volume, or move uploads to object
storage before relying on them.

## 3. Web (Vercel)

- Root directory: `niralay-os/apps/web`
- `NEXT_PUBLIC_API_URL` = `https://<api-domain>/api/v1`
- Only `NEXT_PUBLIC_*` values are visible to browsers; put no secrets there.

## 4. First launch checklist

- [ ] `GET https://<api>/api/v1/health/ready` returns 200
- [ ] Log in with the bootstrap admin, then change the password
- [ ] Add property profile, room types, rates, taxes, menu
- [ ] Public booking: `GET /api/v1/public/room-types` returns the room types
- [ ] Backups enabled (Supabase paid plans include daily backups; free does not)
- [ ] Custom domain + HTTPS on both web and API

## 5. Local development

```
docker compose up -d db        # needs POSTGRES_PASSWORD set; binds 127.0.0.1 only
cd apps/api && cp .env.example .env && alembic upgrade head
uvicorn app.main:app --reload
cd apps/web && npm run dev
python -m pytest -q            # API tests (SQLite, no Postgres needed)
```
