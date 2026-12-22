import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

const hasValidUrl =
  rawUrl.startsWith("https://") ||
  rawUrl.startsWith("http://localhost:") ||
  rawUrl.startsWith("http://127.0.0.1:");

export const isSupabaseConfigured = hasValidUrl && rawAnonKey.length > 0;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
        storageKey: "noxen-web-auth"
      }
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error("Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.");
  }
  return supabase;
}
