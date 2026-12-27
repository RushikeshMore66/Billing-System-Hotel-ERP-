#!/bin/sh
set -e

# Persistent disks (Render/Railway/Fly volumes) mount root-owned. Start as root,
# fix ownership of the uploads dir, then drop to the unprivileged app user.
if [ "$(id -u)" = "0" ]; then
  UPLOADS="${UPLOAD_PATH:-uploads}"
  mkdir -p "$UPLOADS"
  chown -R 10001:10001 "$UPLOADS" || true
  exec setpriv --reuid=10001 --regid=10001 --init-groups "$0" "$@"
fi

# Apply pending migrations, then start the API. Hosts like Render/Railway set $PORT.
alembic upgrade head
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips="*"
