// Sign-in with Supabase Auth. The browser talks to Supabase only to sign in;
// all other data comes from our API.

import { AuthClient } from "@supabase/auth-js";
import { redirect } from "react-router";

// Both values are public by design: Supabase lets any browser send them.
// Never put a secret key (sb_secret_...) or a database password here.
const SUPABASE_URL = "https://lnvwvnqjuypbjnxpkdlt.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_xDjP8KP63dTQotyDZ_Rw2A_c7eTKVvS";

type Auth = InstanceType<typeof AuthClient>;
let client: Auth | undefined;

// Created on first use: the build renders the page shell without a browser.
function auth(): Auth {
  client ??= new AuthClient({
    url: `${SUPABASE_URL}/auth/v1`,
    headers: { apikey: PUBLISHABLE_KEY },
    storageKey: "travel-planner-session",
    detectSessionInUrl: false,
  });
  return client;
}

// The current access token, renewed when it is about to expire.
export async function accessToken(): Promise<string | undefined> {
  const { data } = await auth().getSession();
  return data.session?.access_token;
}

// Returns what went wrong, or undefined after signing in.
export async function signIn(
  email: string,
  password: string,
): Promise<string | undefined> {
  const { error } = await auth().signInWithPassword({ email, password });
  return error?.message;
}

export async function signOut(): Promise<void> {
  await auth().signOut({ scope: "local" });
}

export function toSignIn(next: string): Response {
  return redirect(`/sign-in?next=${encodeURIComponent(next)}`);
}

// Only a path on this site: a link must not send people elsewhere after they
// sign in.
export function safeNext(next: string | null): string {
  if (!next?.startsWith("/")) return "/";
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin
    ? url.pathname + url.search
    : "/";
}
