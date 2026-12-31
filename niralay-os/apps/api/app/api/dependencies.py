"""
Shared FastAPI dependencies for NiralayOS.

Sprint 1: get_db, get_settings, get_request_id, get_pagination
Sprint 2: get_current_user, get_current_active_user, require_permission
"""

from __future__ import annotations

from typing import Generator

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.core.settings import Settings, get_settings as _get_settings
from app.database.session import get_db as _get_db
from app.models.user import User

_bearer = HTTPBearer(auto_error=False)


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------
def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session for the current request."""
    yield from _get_db()


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
def get_settings() -> Settings:
    """Return the application settings singleton."""
    return _get_settings()


# ---------------------------------------------------------------------------
# Request ID
# ---------------------------------------------------------------------------
def get_request_id(request: Request) -> str:
    """Extract the request ID set by RequestIDMiddleware."""
    return getattr(request.state, "request_id", "unknown")


# ---------------------------------------------------------------------------
# Pagination helpers
# ---------------------------------------------------------------------------
def get_pagination(
    page: int = 1,
    size: int = 20,
) -> dict[str, int]:
    """
    Extract and validate pagination parameters.

    Usage:
        @router.get("/items")
        def list_items(pagination: dict = Depends(get_pagination)):
            page = pagination["page"]
            size = pagination["size"]
            offset = pagination["offset"]
    """
    from app.core.constants import MAX_PAGE_SIZE

    if page < 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="page must be >= 1",
        )
    size = min(size, MAX_PAGE_SIZE)
    size = max(size, 1)
    return {
        "page": page,
        "size": size,
        "offset": (page - 1) * size,
    }


# ---------------------------------------------------------------------------
# Authentication — Sprint 2
# ---------------------------------------------------------------------------
def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    """
    Decode the bearer JWT and return the authenticated User.

    Supports hybrid authentication:
      - When ``SUPABASE_AUTH_ENABLED=true``, Supabase Auth JWTs are verified
        cryptographically (JWKS or legacy HS256 secret) and mapped to a local
        ``users`` record by ``supabase_user_id`` (or auto-linked by email on
        first login).
      - Local NiralayOS JWTs remain accepted when ``SUPABASE_ALLOW_LOCAL_LOGIN=true``
        (default) so resort LAN deployments work without external services.

    Raises HTTP 401 if the token is missing, invalid, or expired.
    """
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    from app.core.supabase_auth import is_supabase_token, verify_supabase_token
    from app.repositories.user import UserRepository
    from uuid import UUID

    cfg = _get_settings()
    token = credentials.credentials
    user_repo = UserRepository(db)

    # ------------------------------------------------------------------
    # Path 1: Supabase Auth JWT
    # ------------------------------------------------------------------
    if cfg.SUPABASE_AUTH_ENABLED and (
        is_supabase_token(token) or not cfg.SUPABASE_ALLOW_LOCAL_LOGIN
    ):
        try:
            claims = verify_supabase_token(token)
        except jwt.ExpiredSignatureError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Access token has expired.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        except jwt.InvalidTokenError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid access token.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        try:
            supabase_uid = UUID(claims.sub)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed token subject.",
            )

        user = user_repo.get_by_supabase_user_id(supabase_uid)
        if not user and claims.email:
            candidate = user_repo.get_by_email(claims.email)
            if candidate:
                if candidate.supabase_user_id is None:
                    user = user_repo.link_supabase_user(candidate, supabase_uid)
                elif candidate.supabase_user_id == supabase_uid:
                    user = candidate
                else:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Account is linked to a different identity.",
                    )

        if not user:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your account is not registered as staff in Niralay Billing. Contact an administrator.",
            )
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found or deactivated.",
            )

        request.state.jti = claims.session_id or claims.sub
        request.state.auth_provider = "supabase"
        request.state.current_user = user
        return user

    # ------------------------------------------------------------------
    # Path 2: Local NiralayOS JWT
    # ------------------------------------------------------------------
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Access token has expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if payload.refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token cannot be used here.",
        )

    try:
        user_uuid = UUID(payload.sub)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token subject.")

    user = user_repo.get_by_uuid(user_uuid)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or deactivated.",
        )

    # Store JTI on request state for logout / audit use
    request.state.jti = payload.jti
    request.state.auth_provider = "local"
    request.state.current_user = user
    return user


def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """Like get_current_user but also asserts the account is not locked/suspended."""
    if current_user.is_locked:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Account is temporarily locked.",
        )
    if current_user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is not active.",
        )
    return current_user


def is_owner_user(user: User) -> bool:
    """Return True if the user is the Resort Owner (superuser or super_admin role)."""
    return bool(user.is_superuser or any(r.slug == "super_admin" for r in user.roles))


def require_owner(
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Restrict an endpoint strictly to the Owner account."""
    if not is_owner_user(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the Owner account can create or manage staff accounts, roles, and passwords.",
        )
    return current_user


def require_permission(code: str):  # type: ignore[return]
    """
    Dependency factory that checks the current user holds a given permission.

    Usage:
        @router.get("/reservations", dependencies=[Depends(require_permission("reservation:view"))])
        def list_reservations(...): ...
    """
    def _check(current_user: User = Depends(get_current_active_user)) -> User:
        if current_user.is_superuser:
            return current_user  # superusers bypass all checks
        if code not in current_user.permission_codes:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission '{code}' required.",
            )
        return current_user
    return _check
