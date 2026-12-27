FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY alembic.ini .
COPY migrations ./migrations
COPY app ./app
COPY docker-entrypoint.sh .

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /app/uploads \
    && chown -R appuser /app \
    && chmod +x docker-entrypoint.sh
# Entrypoint starts as root only to chown the uploads volume, then drops to appuser (uid 10001).

ENV ENVIRONMENT=production \
    SERVER_PORT=8000 \
    TRUST_PROXY_HEADERS=true
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/ping',timeout=4)"

ENTRYPOINT ["./docker-entrypoint.sh"]
