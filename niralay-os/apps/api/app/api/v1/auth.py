"""
Authentication router for NiralayOS — /api/v1/auth/*

Endpoints:
    POST /auth/login
    POST /auth/logout
    POST /auth/refresh
    GET  /auth/me
    POST /auth/change-password
    POST /auth/forgot-password
    POST /auth/reset-password
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_active_user, get_db, get_settings
from app.core.settings import Settings
from app.middleware.rate_limit import client_ip
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    CurrentUserResponse,
    ForgotPasswordRequest,
    LoginRequest,
    MessageResponse,
    RefreshRequest,
    ResetPasswordRequest,
    TokenResponse,
)
from app.schemas.base import SuccessResponse
from app.services.auth import AuthService
from app.services.audit import AuditService
from app.services.user import UserService

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _get_client_ip(request: Request, cfg: Settings) -> Optional[str]:
    resolved = client_ip(request, cfg.TRUST_PROXY_HEADERS)
    return None if resolved == "unknown" else resolved


# ---------------------------------------------------------------------------
# Public auth configuration (no secrets)
# ---------------------------------------------------------------------------
@router.get(
    "/config",
    response_model=SuccessResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Get public authentication mode configuration",
)
def get_auth_config(
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[dict]:
    data: dict[str, object] = {
        "supabase_auth_enabled": cfg.SUPABASE_AUTH_ENABLED,
        "allow_local_login": (not cfg.SUPABASE_AUTH_ENABLED) or cfg.SUPABASE_ALLOW_LOCAL_LOGIN,
        "supabase_url": cfg.SUPABASE_URL.rstrip("/") if cfg.SUPABASE_AUTH_ENABLED else "",
    }
    if cfg.SUPABASE_AUTH_ENABLED and cfg.SUPABASE_PUBLISHABLE_KEY.strip():
        data["supabase_publishable_key"] = cfg.SUPABASE_PUBLISHABLE_KEY.strip()
    return SuccessResponse.of(
        data=data,
        message="Auth configuration",
    )


# ---------------------------------------------------------------------------
# Login
# ---------------------------------------------------------------------------
@router.post(
    "/login",
    response_model=SuccessResponse[TokenResponse],
    status_code=status.HTTP_200_OK,
    summary="Login with email and password",
    description="Returns JWT access + refresh token pair. Account locks after 5 failed attempts.",
)
def login(
    body: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[TokenResponse]:
    if cfg.SUPABASE_AUTH_ENABLED and not cfg.SUPABASE_ALLOW_LOCAL_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Local password login is disabled. Please sign in with Supabase Auth.",
        )
    svc = AuthService(db)
    tokens = svc.login(
        email=body.email,
        password=body.password,
        ip_address=_get_client_ip(request, cfg),
        user_agent=request.headers.get("User-Agent"),
    )
    return SuccessResponse.of(data=tokens, message="Login successful")


# ---------------------------------------------------------------------------
# Logout
# ---------------------------------------------------------------------------
@router.post(
    "/logout",
    response_model=SuccessResponse[MessageResponse],
    status_code=status.HTTP_200_OK,
    summary="Logout and revoke current session",
)
def logout(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> SuccessResponse[MessageResponse]:
    auth_provider: str = getattr(request.state, "auth_provider", "local")
    if auth_provider == "supabase":
        AuditService(db).log(
            "LOGOUT",
            actor_id=current_user.id,
            actor_uuid=str(current_user.uuid),
            detail="User logged out (Supabase Auth)",
        )
    else:
        jti: str = getattr(request.state, "jti", "")
        AuthService(db).logout(jti=jti)
    return SuccessResponse.of(data=MessageResponse(message="Logged out successfully"))


# ---------------------------------------------------------------------------
# Refresh
# ---------------------------------------------------------------------------
@router.post(
    "/refresh",
    response_model=SuccessResponse[TokenResponse],
    status_code=status.HTTP_200_OK,
    summary="Rotate refresh token",
    description="Provide a valid refresh token to receive a new access+refresh token pair.",
)
def refresh_tokens(
    body: RefreshRequest,
    db: Session = Depends(get_db),
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[TokenResponse]:
    if cfg.SUPABASE_AUTH_ENABLED and not cfg.SUPABASE_ALLOW_LOCAL_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Local token refresh is disabled when using Supabase Auth.",
        )
    tokens = AuthService(db).refresh(raw_refresh_token=body.refresh_token)
    return SuccessResponse.of(data=tokens, message="Tokens refreshed")


# ---------------------------------------------------------------------------
# Current user
# ---------------------------------------------------------------------------
@router.get(
    "/me",
    response_model=SuccessResponse[CurrentUserResponse],
    status_code=status.HTTP_200_OK,
    summary="Get authenticated user profile",
)
def get_me(
    current_user: User = Depends(get_current_active_user),
) -> SuccessResponse[CurrentUserResponse]:
    data = CurrentUserResponse(
        id=current_user.id,
        uuid=current_user.uuid,
        username=current_user.username,
        email=current_user.email,
        full_name=current_user.full_name,
        avatar=current_user.avatar,
        department=current_user.department,
        designation=current_user.designation,
        status=current_user.status,
        is_superuser=current_user.is_superuser,
        roles=current_user.role_names,
        permissions=current_user.permission_codes,
    )
    return SuccessResponse.of(data=data, message="User profile retrieved")


# ---------------------------------------------------------------------------
# Change password
# ---------------------------------------------------------------------------
@router.post(
    "/change-password",
    response_model=SuccessResponse[MessageResponse],
    status_code=status.HTTP_200_OK,
    summary="Change password for authenticated user",
)
def change_password(
    body: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[MessageResponse]:
    if cfg.SUPABASE_AUTH_ENABLED and not cfg.SUPABASE_ALLOW_LOCAL_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password changes are managed by Supabase Auth.",
        )
    user_svc = UserService(db)
    user_svc.change_password(
        user=current_user,
        current_password=body.current_password,
        new_password=body.new_password,
    )
    audit = AuditService(db)
    audit.log(
        "PASSWORD_CHANGED",
        actor_id=current_user.id,
        actor_uuid=str(current_user.uuid),
        resource_type="user",
        resource_id=str(current_user.uuid),
    )
    return SuccessResponse.of(data=MessageResponse(message="Password changed successfully"))


# ---------------------------------------------------------------------------
# Forgot password
# ---------------------------------------------------------------------------
@router.post(
    "/forgot-password",
    response_model=SuccessResponse[MessageResponse],
    status_code=status.HTTP_200_OK,
    summary="Request a password reset link",
    description="Sends a reset token to the registered email. Always returns 200 to prevent email enumeration.",
)
def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[MessageResponse]:
    if cfg.SUPABASE_AUTH_ENABLED and not cfg.SUPABASE_ALLOW_LOCAL_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password resets are managed by Supabase Auth.",
        )
    token = AuthService(db).initiate_password_reset(email=body.email)
    if token:
        from app.repositories.user import UserRepository
        from app.services.email import send_password_reset_email

        user = UserRepository(db).get_by_email(body.email)
        origin = (request.headers.get("origin") or "").strip().rstrip("/")
        base_url = origin or str(request.base_url).rstrip("/")
        reset_url = f"{base_url}/login?reset_token={token}"
        send_password_reset_email(
            to_email=body.email,
            full_name=user.full_name if user else "Owner",
            reset_url=reset_url,
        )
    # Always return success to prevent email enumeration
    return SuccessResponse.of(
        data=MessageResponse(message="If that email is registered, a reset link has been sent.")
    )


# ---------------------------------------------------------------------------
# Reset password
# ---------------------------------------------------------------------------
@router.post(
    "/reset-password",
    response_model=SuccessResponse[MessageResponse],
    status_code=status.HTTP_200_OK,
    summary="Complete password reset using token",
)
def reset_password(
    body: ResetPasswordRequest,
    db: Session = Depends(get_db),
    cfg: Settings = Depends(get_settings),
) -> SuccessResponse[MessageResponse]:
    if cfg.SUPABASE_AUTH_ENABLED and not cfg.SUPABASE_ALLOW_LOCAL_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password resets are managed by Supabase Auth.",
        )
    AuthService(db).complete_password_reset(
        token=body.token,
        new_password=body.new_password,
    )
    return SuccessResponse.of(data=MessageResponse(message="Password reset successfully. Please log in again."))
