"""
Application settings for NiralayOS.

Uses Pydantic v2 BaseSettings with full validation.
All values are sourced from environment variables or the .env file.
"""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.environment import Environment

# Project root (apps/api/)
# settings.py is at: apps/api/app/core/settings.py
# parents[0] = apps/api/app/core
# parents[1] = apps/api/app
# parents[2] = apps/api   <-- correct API root where .env lives
_API_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """
    Central configuration object.

    All attributes map 1-to-1 to environment variables (case-insensitive).
    """

    model_config = SettingsConfigDict(
        # Later files override earlier ones; .env.production.local is gitignored.
        env_file=(_API_ROOT / ".env", _API_ROOT / ".env.production.local"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ------------------------------------------------------------------
    # Application
    # ------------------------------------------------------------------
    APP_NAME: str = "Niralay Billing"
    APP_VERSION: str = "1.0.0"
    APP_DESCRIPTION: str = "Hotel Management Platform"
    API_PREFIX: str = "/api/v1"
    DEBUG: bool = False
    ENVIRONMENT: Environment = Environment.DEVELOPMENT

    # ------------------------------------------------------------------
    # Server
    # ------------------------------------------------------------------
    SERVER_HOST: str = "0.0.0.0"
    SERVER_PORT: int = Field(default=8000, ge=1, le=65535)

    # ------------------------------------------------------------------
    # CORS
    # ------------------------------------------------------------------
    ALLOWED_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    ALLOW_CREDENTIALS: bool = True
    ALLOWED_METHODS: list[str] = ["*"]
    ALLOWED_HEADERS: list[str] = ["*"]
    ALLOW_LAN_ORIGINS: bool = True

    # ------------------------------------------------------------------
    # Database
    # ------------------------------------------------------------------
    DATABASE_HOST: str = "localhost"
    DATABASE_PORT: int = Field(default=5432, ge=1, le=65535)
    DATABASE_NAME: str = "niralayos"
    DATABASE_USER: str = "postgres"
    DATABASE_PASSWORD: str = "password"
    DATABASE_URL: str = ""

    # Connection pool
    DATABASE_POOL_SIZE: int = Field(default=10, ge=1, le=100)
    DATABASE_MAX_OVERFLOW: int = Field(default=20, ge=0, le=100)
    DATABASE_POOL_TIMEOUT: int = Field(default=30, ge=5)
    DATABASE_POOL_RECYCLE: int = Field(default=1800, ge=60)  # 30 min
    DATABASE_ECHO: bool = False  # Set True only for DB debugging

    @model_validator(mode="after")
    def _build_database_url(self) -> "Settings":
        """Construct DATABASE_URL from parts if not explicitly provided."""
        if not self.DATABASE_URL:
            self.DATABASE_URL = (
                f"postgresql://{self.DATABASE_USER}:{self.DATABASE_PASSWORD}"
                f"@{self.DATABASE_HOST}:{self.DATABASE_PORT}/{self.DATABASE_NAME}"
            )
        elif self.DATABASE_URL.startswith("postgres://"):
            self.DATABASE_URL = "postgresql://" + self.DATABASE_URL[len("postgres://"):]
        return self

    # ------------------------------------------------------------------
    # JWT / Security
    # ------------------------------------------------------------------
    SECRET_KEY: str = Field(
        default="CHANGE_ME_IN_PRODUCTION_use_openssl_rand_hex_32",
        min_length=32,
    )
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=30, ge=1)
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, ge=1, le=90)

    # ------------------------------------------------------------------
    # Supabase Auth (hybrid mode keeps local LAN JWT auth working when off)
    # ------------------------------------------------------------------
    SUPABASE_AUTH_ENABLED: bool = False
    SUPABASE_URL: str = ""
    SUPABASE_PUBLISHABLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""
    SUPABASE_JWT_AUDIENCE: str = "authenticated"
    SUPABASE_JWKS_URL: str = ""
    SUPABASE_ALLOW_LOCAL_LOGIN: bool = True

    # ------------------------------------------------------------------
    # Public API abuse protection (requests per minute per client IP; 0 = off)
    # ------------------------------------------------------------------
    PUBLIC_READ_RATE_LIMIT_PER_MINUTE: int = Field(default=60, ge=0)
    PUBLIC_BOOKING_RATE_LIMIT_PER_MINUTE: int = Field(default=5, ge=0)
    # Set true only behind a reverse proxy that appends X-Forwarded-For
    TRUST_PROXY_HEADERS: bool = False

    # ------------------------------------------------------------------
    # Account lockout
    # ------------------------------------------------------------------
    MAX_LOGIN_ATTEMPTS: int = Field(default=5, ge=1)
    ACCOUNT_LOCKOUT_MINUTES: int = Field(default=15, ge=1)

    # ------------------------------------------------------------------
    # Password policy
    # ------------------------------------------------------------------
    PASSWORD_MIN_LENGTH: int = Field(default=12, ge=8)
    PASSWORD_HISTORY_COUNT: int = Field(default=5, ge=0)

    # ------------------------------------------------------------------
    # Bootstrap admin (seeded at first startup)
    # ------------------------------------------------------------------
    ADMIN_EMAIL: str = "admin@niralayos.com"
    ADMIN_PASSWORD: str = "Admin@NiralayOS2024!"
    ADMIN_FULL_NAME: str = "System Administrator"

    # ------------------------------------------------------------------
    # Logging
    # ------------------------------------------------------------------
    LOG_LEVEL: str = "INFO"
    LOG_FORMAT: str = "json"  # "json" | "text"
    LOG_FILE_PATH: str = ""   # Empty = stdout only

    # ------------------------------------------------------------------
    # Uploads
    # ------------------------------------------------------------------
    UPLOAD_PATH: str = "uploads"
    MAX_UPLOAD_SIZE_MB: int = Field(default=10, ge=1, le=100)

    # ------------------------------------------------------------------
    # Email (SMTP)
    # ------------------------------------------------------------------
    SMTP_HOST: str = ""
    SMTP_PORT: int = Field(default=587, ge=1, le=65535)
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = True
    EMAILS_FROM_NAME: str = "Niralay Billing"
    EMAILS_FROM_ADDRESS: str = "noreply@niralayos.com"

    # ------------------------------------------------------------------
    # Nightly Owner Digest & Optional AI Enhancement
    # ------------------------------------------------------------------
    OWNER_REPORT_EMAIL: str = ""
    GEMINI_API_KEY: str = ""
    OPENAI_API_KEY: str = ""


    # ------------------------------------------------------------------
    # Property helpers
    # ------------------------------------------------------------------
    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.is_production

    @property
    def is_development(self) -> bool:
        return self.ENVIRONMENT.is_development

    @property
    def is_testing(self) -> bool:
        return self.ENVIRONMENT.is_testing

    @field_validator("LOG_LEVEL")
    @classmethod
    def validate_log_level(cls, v: str) -> str:
        valid = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        upper = v.upper()
        if upper not in valid:
            raise ValueError(f"LOG_LEVEL must be one of {valid}")
        return upper

    @field_validator("LOG_FORMAT")
    @classmethod
    def validate_log_format(cls, v: str) -> str:
        if v not in ("json", "text"):
            raise ValueError("LOG_FORMAT must be 'json' or 'text'")
        return v

    @model_validator(mode="after")
    def _reject_insecure_production_config(self) -> "Settings":
        """Refuse to boot in production with development defaults."""
        if not self.is_production:
            return self
        if "ALLOW_LAN_ORIGINS" not in self.model_fields_set:
            self.ALLOW_LAN_ORIGINS = False
        problems: list[str] = []
        if self.SECRET_KEY.startswith("CHANGE_ME"):
            problems.append("SECRET_KEY (generate with: openssl rand -hex 32)")
        if self.ADMIN_PASSWORD == "Admin@NiralayOS2024!" or self.ADMIN_PASSWORD.startswith("CHANGE_ME"):
            problems.append("ADMIN_PASSWORD")
        if self.DATABASE_PASSWORD in ("password", "CHANGE_ME") and "DATABASE_URL" not in self.model_fields_set:
            problems.append("DATABASE_PASSWORD")
        if self.DEBUG:
            problems.append("DEBUG must be false")
        if "*" in self.ALLOWED_ORIGINS:
            problems.append("ALLOWED_ORIGINS must not contain '*'")
        if self.SUPABASE_AUTH_ENABLED and not (
            self.SUPABASE_URL.strip()
            or self.SUPABASE_JWKS_URL.strip()
            or self.SUPABASE_JWT_SECRET.strip()
        ):
            problems.append(
                "SUPABASE_URL (or SUPABASE_JWKS_URL / SUPABASE_JWT_SECRET) is required when SUPABASE_AUTH_ENABLED=true"
            )
        if problems:
            raise ValueError(
                "Insecure production configuration: " + "; ".join(problems)
            )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """
    Return the application settings singleton.

    Cached so environment variables are read only once per process.
    Use ``get_settings.cache_clear()`` in tests to reload settings.
    """
    return Settings()


# Module-level convenience alias
settings: Settings = get_settings()
