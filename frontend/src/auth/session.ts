/**
 * Sign-in. With VITE_SUPABASE_URL set, Supabase Auth sends a magic link to the
 * university email and owns the session. Without it (local dev), the API's
 * dev-login endpoint issues a short-lived token.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const API_URL = import.meta.env.VITE_API_URL ?? "/api/v1";

export const AUTH_MODE: "supabase" | "dev" = SUPABASE_URL && SUPABASE_ANON_KEY ? "supabase" : "dev";

interface SessionState {
  token: string | null;
  setToken: (token: string | null) => void;
}

export const useSession = create<SessionState>()(
  persist((set) => ({ token: null, setToken: (token) => set({ token }) }), {
    name: "campus-twin-session",
    // Supabase keeps its own session storage; only persist the dev token here.
    partialize: (state) => (AUTH_MODE === "dev" ? { token: state.token } : {}),
  }),
);

export function getToken(): string | null {
  return useSession.getState().token;
}

/** Whose token it is. Supabase refreshes tokens hourly: a new token is not a new user. */
export function tokenSubject(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = token.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "";
    const { sub } = JSON.parse(atob(payload)) as { sub?: unknown };
    return typeof sub === "string" ? sub : token;
  } catch {
    return token;
  }
}

let supabasePromise: Promise<SupabaseClient> | null = null;

function supabase(): Promise<SupabaseClient> {
  if (!supabasePromise) {
    supabasePromise = import("@supabase/supabase-js").then(({ createClient }) => {
      const client = createClient(SUPABASE_URL as string, SUPABASE_ANON_KEY as string);
      client.auth.onAuthStateChange((_event, session) => {
        useSession.getState().setToken(session?.access_token ?? null);
      });
      return client;
    });
  }
  return supabasePromise;
}

export function initAuth(): void {
  if (AUTH_MODE === "supabase") void supabase();
}

export type SignInResult = { kind: "signed_in" } | { kind: "check_email" };

export async function signIn(email: string): Promise<SignInResult> {
  if (AUTH_MODE === "supabase") {
    const client = await supabase();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) throw new Error(error.message);
    return { kind: "check_email" };
  }
  const response = await fetch(`${API_URL}/auth/dev-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { detail?: { message?: string } | unknown[] };
    const detail = body.detail;
    throw new Error(!Array.isArray(detail) && detail?.message ? detail.message : "Could not sign in");
  }
  const { access_token: token } = (await response.json()) as { access_token: string };
  useSession.getState().setToken(token);
  return { kind: "signed_in" };
}

export async function signOut(): Promise<void> {
  if (AUTH_MODE === "supabase") await (await supabase()).auth.signOut();
  useSession.getState().setToken(null);
}
