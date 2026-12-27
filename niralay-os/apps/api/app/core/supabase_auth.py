"""
Supabase Auth JWT verification utilities for NiralayOS.

Supports both modern asymmetric Supabase signing keys (JWKS: ES256/RS256/EdDSA)
and legacy HS256 shared JWT secrets.

In cloud deployments, clients authenticate directly with Supabase Auth and send
the Supabase access token as ``Authorization: Bearer <token>``. This module
verifies that token so FastAPI can map ``auth.users.id`` (or verified email) to
an internal NiralayOS ``User`` record and enforce existing RBAC permissions.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Optional

import jwt
from jwt import PyJWKClient
from pydantic import BaseModel, Field

from app.core.settings import get_settings

ASYMMETRIC_ALGORITHMS: tuple[str, ...] = (
    "RS256",
    "RS384",
    "RS512",
    "ES256",
    "ES384",
    "ES512",
    "EdDSA",
)
SYMMETRIC_ALGORITHMS: tuple[str, ...] = ("HS256",)


class SupabaseTokenClaims(BaseModel):
    """Validated claims extracted from a Supabase Auth access token."""

    sub: str
    email: Optional[str] = None
    role: Optional[str] = None
    aud: Any = None
    iss: Optional[str] = None
    session_id: Optional[str] = None
    user_metadata: dict[str, Any] = Field(default_factory=dict)
    app_metadata: dict[str, Any] = Field(default_factory=dict)


@lru_cache(maxsize=4)
def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(
        jwks_url,
        cache_keys=True,
        cache_jwk_set=True,
        lifespan=300,
    )


def clear_jwks_cache() -> None:
    """Clear cached JWKS clients (useful in tests or key-rotation tooling)."""
    _get_jwk_client.cache_clear()


def _expected_issuer() -> Optional[str]:
    cfg = get_settings()
    url = cfg.SUPABASE_URL.strip().rstrip("/")
    return f"{url}/auth/v1" if url else None


def _resolved_jwks_url() -> str:
    cfg = get_settings()
    if cfg.SUPABASE_JWKS_URL.strip():
        return cfg.SUPABASE_JWKS_URL.strip()
    url = cfg.SUPABASE_URL.strip().rstrip("/")
    return f"{url}/auth/v1/.well-known/jwks.json" if url else ""


def is_supabase_token(token: str) -> bool:
    """
    Lightweight, unverified check to route between Supabase JWTs and local JWTs.

    Always follow up with full cryptographic verification before trusting claims.
    """
    cfg = get_settings()
    if not cfg.SUPABASE_AUTH_ENABLED:
        return False

    try:
        unverified_claims = jwt.decode(
            token,
            options={"verify_signature": False, "verify_exp": False, "verify_aud": False},
        )
    except jwt.InvalidTokenError:
        return False

    iss = str(unverified_claims.get("iss") or "").rstrip("/")
    expected_iss = _expected_issuer()
    if expected_iss and iss == expected_iss:
        return True

    # Support legacy HS256-only configurations without SUPABASE_URL set.
    if not expected_iss and cfg.SUPABASE_JWT_SECRET:
        aud = unverified_claims.get("aud")
        if aud == cfg.SUPABASE_JWT_AUDIENCE or (
            isinstance(aud, list) and cfg.SUPABASE_JWT_AUDIENCE in aud
        ):
            return True

    return False


def verify_supabase_token(token: str) -> SupabaseTokenClaims:
    """
    Verify a Supabase Auth JWT and return validated claims.

    Raises:
        jwt.ExpiredSignatureError: Token has expired.
        jwt.InvalidTokenError:     Signature, algorithm, issuer, or audience invalid.
    """
    cfg = get_settings()
    if not cfg.SUPABASE_AUTH_ENABLED:
        raise jwt.InvalidTokenError("Supabase Auth is not enabled.")

    header = jwt.get_unverified_header(token)
    alg = str(header.get("alg") or "")
    expected_iss = _expected_issuer()

    decode_kwargs: dict[str, Any] = {
        "audience": cfg.SUPABASE_JWT_AUDIENCE,
        "options": {"verify_exp": True, "verify_aud": True, "require": ["sub", "exp"]},
    }
    if expected_iss:
        decode_kwargs["issuer"] = expected_iss

    if alg in ASYMMETRIC_ALGORITHMS:
        jwks_url = _resolved_jwks_url()
        if not jwks_url:
            raise jwt.InvalidTokenError(
                "SUPABASE_URL or SUPABASE_JWKS_URL is required to verify asymmetric Supabase tokens."
            )
        signing_key = _get_jwk_client(jwks_url).get_signing_key_from_jwt(token)
        raw = jwt.decode(
            token,
            signing_key.key,
            algorithms=[alg],
            **decode_kwargs,
        )
    elif alg in SYMMETRIC_ALGORITHMS:
        if not cfg.SUPABASE_JWT_SECRET:
            raise jwt.InvalidTokenError(
                "SUPABASE_JWT_SECRET is required to verify HS256 Supabase tokens."
            )
        raw = jwt.decode(
            token,
            cfg.SUPABASE_JWT_SECRET,
            algorithms=[alg],
            **decode_kwargs,
        )
    else:
        raise jwt.InvalidTokenError(f"Unsupported Supabase JWT algorithm: {alg}")

    return SupabaseTokenClaims(
        sub=str(raw["sub"]),
        email=raw.get("email"),
        role=raw.get("role"),
        aud=raw.get("aud"),
        iss=raw.get("iss"),
        session_id=raw.get("session_id"),
        user_metadata=raw.get("user_metadata") or {},
        app_metadata=raw.get("app_metadata") or {},
    )
