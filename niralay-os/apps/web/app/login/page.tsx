"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { Building2, Loader2, Lock, Mail, CheckCircle2, ArrowLeft } from "lucide-react";

type ViewMode = "login" | "forgot" | "recovery";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();
  const { signInWithEmail, sendPasswordReset, updatePassword, user, isLoading, authMode } =
    useAuth();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash || "";
    const token = params.get("reset_token");
    if (token) {
      setResetToken(token);
      setViewMode("recovery");
      return;
    }
    if (params.get("recovery") === "1" || hash.includes("type=recovery")) {
      setViewMode("recovery");
    }
  }, []);

  useEffect(() => {
    if (!isLoading && user && viewMode === "login") {
      router.push("/dashboard");
    }
  }, [user, isLoading, router, viewMode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await signInWithEmail(email, password);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid credentials");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await sendPasswordReset(email);
      setNotice("If that email is registered, a password reset link has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reset link");
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await updatePassword(newPassword, resetToken || undefined);
      setNewPassword("");
      setConfirmPassword("");
      if (resetToken) {
        setResetToken(null);
        setNotice("Password reset successfully. Please sign in with your new password.");
        setViewMode("login");
        if (typeof window !== "undefined") {
          window.history.replaceState({}, "", "/login");
        }
      } else {
        setNotice("Password updated successfully. You can now continue to your dashboard.");
        setTimeout(() => {
          router.push("/dashboard");
        }, 1200);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update password");
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || (user && viewMode === "login")) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8 ndl-card p-8">
        <div className="flex flex-col items-center">
          <div
            className="flex items-center justify-center rounded-2xl shrink-0 mb-6"
            style={{
              width: 64,
              height: 64,
              background: "linear-gradient(135deg, #155E4B 0%, #1a7a61 100%)",
              boxShadow: "0 4px 12px rgba(21,94,75,0.3)",
            }}
          >
            <Building2 size={32} className="text-white" />
          </div>
          <h2 className="text-center text-3xl font-extrabold text-text-primary tracking-tight">
            Niralay Billing
          </h2>
          <p className="mt-2 text-center text-sm text-text-secondary">
            {viewMode === "forgot"
              ? "Send a password reset link to your email"
              : viewMode === "recovery"
              ? "Choose a new password for your account"
              : "Sign in to access your dashboard"}
          </p>
        </div>

        {error && (
          <div className="p-3 text-sm text-danger bg-danger-50 rounded-lg border border-danger-100 flex items-center justify-center text-center">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 text-sm text-primary bg-primary/10 rounded-lg border border-primary/20 flex items-center gap-2 justify-center text-center">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {viewMode === "login" && (
          <form className="mt-8 space-y-6" onSubmit={handleLogin}>
            <div className="space-y-4">
              <div>
                <label className="ndl-label block mb-1.5" htmlFor="email">
                  Email Address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail size={18} className="text-text-secondary opacity-60" />
                  </div>
                  <input
                    id="email"
                    type="email"
                    required
                    className="ndl-input pl-10"
                    placeholder="admin@niralayos.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="ndl-label block" htmlFor="password">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setViewMode("forgot");
                    }}
                    className="text-xs text-primary hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock size={18} className="text-text-secondary opacity-60" />
                  </div>
                  <input
                    id="password"
                    type="password"
                    required
                    className="ndl-input pl-10"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={loading}
                className="ndl-btn-primary w-full py-3 text-sm flex justify-center"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : "Sign in"}
              </button>
            </div>
          </form>
        )}

        {viewMode === "forgot" && (
          <form className="mt-8 space-y-6" onSubmit={handleForgotPassword}>
            <div>
              <label className="ndl-label block mb-1.5" htmlFor="reset-email">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail size={18} className="text-text-secondary opacity-60" />
                </div>
                <input
                  id="reset-email"
                  type="email"
                  required
                  className="ndl-input pl-10"
                  placeholder="admin@niralayos.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="ndl-btn-primary w-full py-3 text-sm flex justify-center"
            >
              {loading ? <Loader2 size={18} className="animate-spin" /> : "Send reset link"}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setViewMode("login");
              }}
              className="w-full text-xs text-text-secondary hover:text-text-primary flex items-center justify-center gap-1"
            >
              <ArrowLeft size={14} /> Back to sign in
            </button>
          </form>
        )}

        {viewMode === "recovery" && (
          <form className="mt-8 space-y-6" onSubmit={handleRecoveryUpdate}>
            <div className="space-y-4">
              <div>
                <label className="ndl-label block mb-1.5" htmlFor="new-password">
                  New Password
                </label>
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={12}
                  className="ndl-input"
                  placeholder="At least 12 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1.5" htmlFor="confirm-password">
                  Confirm New Password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={12}
                  className="ndl-input"
                  placeholder="Repeat new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="ndl-btn-primary w-full py-3 text-sm flex justify-center"
            >
              {loading ? <Loader2 size={18} className="animate-spin" /> : "Update password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
