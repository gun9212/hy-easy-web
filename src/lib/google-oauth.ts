import { createHash, randomBytes } from "node:crypto";
import { requestOrigin } from "./auth";
import { openParam } from "./shared-posting";

/**
 * Google sign-in through this site's own callback (/auth/google/callback), so Google's screens name
 * hy-easy.vercel.app instead of the Supabase project domain. The callback trades the code for an ID token and hands
 * it to Supabase (signInWithIdToken), the same way the Google button's credential is handled in /auth/google.
 */
export const OAUTH_COOKIE_PATH = "/auth/google";
export const OAUTH_COOKIE_MAX_AGE = 600;
export const CALLBACK_PATH = "/auth/google/callback";
const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function randomToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Google signs this hash into the ID token; Supabase checks it against the raw nonce kept in a cookie. */
export function hashNonce(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

export function authorizeUrl(options: { clientId: string; origin: string; state: string; nonce: string }): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.origin + CALLBACK_PATH,
    response_type: "code",
    scope: "openid email profile",
    state: options.state,
    nonce: hashNonce(options.nonce),
    hd: "hanyang.ac.kr",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

/** What randomToken makes; anything else in ?state= is not ours and must not end up in a cookie's name. */
const STATE = /^[A-Za-z0-9_-]{32}$/;
const attemptCookieName = (state: string) => `hy-oauth-${state}`;

/** What one sign-in needs when Google sends the student back: the raw nonce, and the posting they came for. */
export type SignInAttempt = { cookie: string; nonce: string; open?: string };

/**
 * Each sign-in has a cookie of its own, named by its state. Two tabs signing in at once would share one: whichever
 * answer arrived last would clear or replace what the other still needs.
 */
export function startAttempt(state: string, nonce: string, open?: string): { name: string; value: string } {
  return { name: attemptCookieName(state), value: `${nonce}.${open ?? ""}` };
}

/** The sign-in this answer belongs to; null unless this browser started one with that state. */
export function readAttempt(request: Request, state: string | null): SignInAttempt | null {
  if (!state || !STATE.test(state)) return null;
  const cookie = attemptCookieName(state);
  const [nonce, open] = (readCookie(request, cookie) ?? "").split(".");
  return nonce ? { cookie, nonce, open: openParam(open) } : null;
}

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return undefined;
}

/** The site origin Google redirects back to; it must match an authorized redirect URI in the Google console. */
export function siteOrigin(request: Request): string {
  return process.env.NEXT_PUBLIC_SITE_URL || requestOrigin(request);
}
