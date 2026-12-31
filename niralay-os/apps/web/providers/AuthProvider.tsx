"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import { authApi, tokenStorage, CurrentUser, TokenResponse } from "@/services/api";
import {
  configureSupabaseRuntime,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";

export type AuthMode = "supabase" | "local";

interface BackendAuthConfig {
  supabase_auth_enabled: boolean;
  allow_local_login: boolean;
  supabase_url: string;
  supabase_publishable_key?: string;
}

interface AuthContextType {
  user: CurrentUser | null;
  isLoading: boolean;
  authMode: AuthMode;
  login: (tokenData: TokenResponse) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string, resetToken?: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  authMode: isSupabaseConfigured ? "supabase" : "local",
  login: async () => { },
  signInWithEmail: async () => { },
  sendPasswordReset: async () => { },
  updatePassword: async () => { },
  logout: async () => { },
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>(
    isSupabaseConfigured ? "supabase" : "local"
  );
  const backendConfigRef = useRef<BackendAuthConfig | null>(null);

  const resolveAuthConfig = async (): Promise<BackendAuthConfig | null> => {
    if (backendConfigRef.current) {
      return backendConfigRef.current;
    }
    try {
      const res = await authApi.config();
      const cfg = res.data;
      backendConfigRef.current = cfg;
      if (cfg.supabase_auth_enabled && cfg.supabase_url && cfg.supabase_publishable_key) {
        configureSupabaseRuntime(cfg.supabase_url, cfg.supabase_publishable_key);
      }
      setAuthMode(cfg.supabase_auth_enabled && getSupabaseClient() ? "supabase" : "local");
      return cfg;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | undefined;

    async function loadProfile() {
      try {
        const cachedUser = tokenStorage.getUser();
        if (cachedUser && active) setUser(cachedUser);
        const res = await authApi.me();
        if (active) {
          setUser(res.data);
          tokenStorage.setUser(res.data);
        }
      } catch {
        const sb = getSupabaseClient();
        if (sb) {
          await sb.auth.signOut().catch(() => { });
        }
        tokenStorage.clear();
        if (active) setUser(null);
      }
    }

    async function bootstrap() {
      try {
        const cfg = await resolveAuthConfig();
        const sb = getSupabaseClient();
        const useSupabase =
          Boolean(sb) && (cfg ? cfg.supabase_auth_enabled : isSupabaseConfigured);

        if (sb && useSupabase) {
          const subscription = sb.auth.onAuthStateChange((event, session) => {
            if (!active) return;
            if (event === "TOKEN_REFRESHED" && session) {
              tokenStorage.set(session.access_token, session.refresh_token);
            } else if (event === "SIGNED_OUT") {
              tokenStorage.clear();
              setUser(null);
            }
          }).data.subscription;
          unsubscribeAuth = () => subscription.unsubscribe();

          const { data } = await sb.auth.getSession();
          if (data.session) {
            tokenStorage.set(data.session.access_token, data.session.refresh_token);
            await loadProfile();
            return;
          }
        }

        // Local JWT fallback (resort LAN mode or hybrid local login).
        const accessToken = tokenStorage.getAccess();
        if (!accessToken) {
          return;
        }
        await loadProfile();
      } finally {
        if (active) setIsLoading(false);
      }
    }

    bootstrap();

    return () => {
      active = false;
      unsubscribeAuth?.();
    };
  }, []);

  const login = async (tokenData: TokenResponse) => {
    tokenStorage.set(tokenData.access_token, tokenData.refresh_token);
    const res = await authApi.me();
    setUser(res.data);
    tokenStorage.setUser(res.data);
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cfg = await resolveAuthConfig();
    const sb = getSupabaseClient();
    const supabaseEnabled = cfg ? cfg.supabase_auth_enabled : isSupabaseConfigured;
    const allowLocalFallback = cfg ? cfg.allow_local_login : true;

    if (sb && supabaseEnabled) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (!error && data.session) {
        tokenStorage.set(data.session.access_token, data.session.refresh_token);
        try {
          const res = await authApi.me();
          setUser(res.data);
          tokenStorage.setUser(res.data);
          return;
        } catch (err) {
          await sb.auth.signOut().catch(() => { });
          tokenStorage.clear();
          setUser(null);
          throw err instanceof Error
            ? err
            : new Error("Failed to verify staff profile in Niralay Billing");
        }
      }

      if (!allowLocalFallback) {
        throw new Error(error?.message || "Invalid credentials");
      }
    }

    const res = await authApi.login({ email, password });
    await login(res.data);
  };

  const sendPasswordReset = async (email: string) => {
    const cfg = await resolveAuthConfig();
    const sb = getSupabaseClient();
    const useSupabase = cfg ? cfg.supabase_auth_enabled : isSupabaseConfigured;
    if (sb && useSupabase) {
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/login?recovery=1` : undefined;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) {
        throw new Error(error.message);
      }
      return;
    }
    await authApi.forgotPassword(email);
  };

  const updatePassword = async (newPassword: string, resetToken?: string) => {
    if (resetToken) {
      await authApi.resetPassword({
        token: resetToken,
        new_password: newPassword,
        confirm_password: newPassword,
      });
      return;
    }
    await resolveAuthConfig();
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error("Invalid or missing password reset link.");
    }
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore network errors on logout
    }
    const sb = getSupabaseClient();
    if (sb) {
      await sb.auth.signOut().catch(() => { });
    }
    tokenStorage.clear();
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        authMode,
        login,
        signInWithEmail,
        sendPasswordReset,
        updatePassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
