"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const buildTimeUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
const buildTimeKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  "";

let runtimeUrl = buildTimeUrl;
let runtimeKey = buildTimeKey;

export const isSupabaseConfigured = Boolean(buildTimeUrl && buildTimeKey);

let client: SupabaseClient | null = null;

/**
 * Configure Supabase Auth at runtime from /api/v1/auth/config so pre-built
 * static exports (PC + Mobile Wi-Fi LAN mode) pick up Supabase settings from
 * apps/api/.env without requiring a frontend rebuild.
 */
export function configureSupabaseRuntime(url: string, publishableKey: string): boolean {
  const cleanUrl = url.trim().replace(/\/+$/, "");
  const cleanKey = publishableKey.trim();
  if (!cleanUrl || !cleanKey) {
    return false;
  }
  if (runtimeUrl !== cleanUrl || runtimeKey !== cleanKey) {
    runtimeUrl = cleanUrl;
    runtimeKey = cleanKey;
    client = null;
  }
  return true;
}

export function hasSupabaseClient(): boolean {
  return Boolean(runtimeUrl && runtimeKey);
}

/**
 * Lazily returns a singleton browser Supabase client when either build-time
 * NEXT_PUBLIC_SUPABASE_* vars or runtime /auth/config values are present.
 *
 * Returns null in offline/local-only LAN deployments so the app uses
 * NiralayOS's built-in JWT authentication.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!hasSupabaseClient() || typeof window === "undefined") {
    return null;
  }
  if (!client) {
    client = createClient(runtimeUrl, runtimeKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}
