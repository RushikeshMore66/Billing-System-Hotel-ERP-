"""
Email delivery helpers for NiralayOS (SMTP).

Uses the SMTP_* and EMAILS_FROM_* settings from apps/api/.env.
Never raises on delivery failure during forgot-password to prevent
leaking account existence or crashing the request.
"""

from __future__ import annotations

import html
import logging
import smtplib
from email.message import EmailMessage

from app.core.settings import get_settings

logger = logging.getLogger(__name__)


def send_password_reset_email(
    *,
    to_email: str,
    full_name: str,
    reset_url: str,
) -> bool:
    """
    Send a password reset link email via configured SMTP server.

    Returns True if delivered to SMTP server, False if SMTP is unconfigured
    or delivery fails.
    """
    cfg = get_settings()
    smtp_host = (cfg.SMTP_HOST or "").strip()
    if not smtp_host:
        logger.warning(
            "SMTP_HOST is not configured — skipping password reset email for %s",
            to_email,
        )
        return False

    from_addr = (cfg.EMAILS_FROM_ADDRESS or cfg.SMTP_USERNAME or "noreply@niralayos.com").strip()
    from_name = (cfg.EMAILS_FROM_NAME or cfg.APP_NAME or "Niralay Billing").strip()
    recipient_name = (full_name or "Owner").strip()

    plain_body = (
        f"Hello {recipient_name},\n\n"
        f"A password reset was requested for your {cfg.APP_NAME} account.\n\n"
        f"Click the link below to set a new password (valid for 1 hour):\n"
        f"{reset_url}\n\n"
        f"If you did not request this, you can safely ignore this email — your password will stay unchanged.\n"
    )

    safe_app = html.escape(cfg.APP_NAME or "Niralay Billing", quote=True)
    safe_name = html.escape(recipient_name, quote=True)
    safe_url = html.escape(reset_url, quote=True)

    html_body = f"""\
<!doctype html>
<html>
  <body style="font-family: system-ui, -apple-system, sans-serif; color: #1F2937; background: #F7F8FA; padding: 24px;">
    <div style="max-width: 520px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 12px; padding: 28px;">
      <h2 style="margin: 0 0 12px; color: #155E4B; font-size: 20px;">{safe_app} — Password Reset</h2>
      <p style="margin: 0 0 12px; font-size: 14px;">Hello {safe_name},</p>
      <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5;">
        A password reset was requested for your account. Click the button below to choose a new password.
        This link expires in <strong>1 hour</strong>.
      </p>
      <p style="margin: 0 0 20px;">
        <a href="{safe_url}" style="display: inline-block; background: #155E4B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 10px 20px; border-radius: 8px;">
          Reset Password
        </a>
      </p>
      <p style="margin: 0 0 8px; font-size: 12px; color: #6B7280; word-break: break-all;">
        Or copy this link into your browser:<br />
        <a href="{safe_url}" style="color: #155E4B;">{safe_url}</a>
      </p>
      <hr style="border: 0; border-top: 1px solid #E5E7EB; margin: 20px 0;" />
      <p style="margin: 0; font-size: 12px; color: #6B7280;">
        If you did not request this password reset, you can safely ignore this email.
      </p>
    </div>
  </body>
</html>
"""

    msg = EmailMessage()
    msg["Subject"] = f"{cfg.APP_NAME} — Reset Your Password"
    msg["From"] = f"{from_name} <{from_addr}>"
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        with smtplib.SMTP(smtp_host, cfg.SMTP_PORT, timeout=15) as server:
            if cfg.SMTP_USE_TLS:
                server.starttls()
            if cfg.SMTP_USERNAME:
                server.login(cfg.SMTP_USERNAME, cfg.SMTP_PASSWORD)
            server.send_message(msg)
        logger.info("Password reset email sent to %s", to_email)
        return True
    except Exception as exc:
        logger.warning("Failed to send password reset email to %s: %s", to_email, exc)
        return False
