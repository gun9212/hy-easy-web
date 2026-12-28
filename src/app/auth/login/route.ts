import { NextResponse } from "next/server";
import { requestOrigin } from "@/lib/auth";
import {
  authorizeUrl,
  OAUTH_COOKIE_MAX_AGE,
  OAUTH_COOKIE_PATH,
  randomToken,
  siteOrigin,
  startAttempt,
} from "@/lib/google-oauth";
import { openParam, withOpen } from "@/lib/shared-posting";
import { isConfigured } from "@/lib/supabase/server";

/**
 * The link-based sign-in (the fallback under the Google button). It goes through this site's own callback
 * (/auth/google/callback), so Google shows hy-easy.vercel.app. It needs the Google client ID and secret; without
 * them it sends the user back to the login page with the setup message.
 */
export async function GET(request: Request) {
  const open = openParam(new URL(request.url).searchParams.get("open"));
  const setup = new URL(withOpen("/login?error=setup", open), requestOrigin(request));
  if (!isConfigured()) return NextResponse.redirect(setup);
  const origin = siteOrigin(request);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return NextResponse.redirect(setup);
  const state = randomToken(),
    nonce = randomToken();
  const response = NextResponse.redirect(authorizeUrl({ clientId, origin, state, nonce }));
  const { name, value } = startAttempt(state, nonce, open);
  response.cookies.set(name, value, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_COOKIE_MAX_AGE,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
