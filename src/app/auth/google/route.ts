import { NextResponse } from "next/server";
import { isSameOrigin, PRIVATE_NO_STORE } from "@/lib/auth";
import { checkSignIn, signInFailurePath } from "@/lib/auth-policy";
import { openParam, withOpen } from "@/lib/shared-posting";
import { isConfigured, serverClient } from "@/lib/supabase/server";
import { z } from "@/lib/zod";

// Exchanges a Google Identity Services ID token for a Supabase session (cookies are set by the server client).
const bodySchema = z.object({
  credential: z.string().min(20).max(8192),
  nonce: z.string().min(16).max(128),
  /** The posting to show after signing in (shared-posting.ts); most sign-ins have none, and then no such key. */
  open: z.unknown().optional(),
});

function reply(redirect: string, status = 200) {
  return NextResponse.json({ redirect }, { status, headers: PRIVATE_NO_STORE });
}

export async function POST(request: Request) {
  if (!isConfigured()) return reply("/login?error=setup", 503);
  if (!isSameOrigin(request)) return reply("/login?error=oauth", 403);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply("/login?error=oauth", 400);

  const open = openParam(parsed.data.open);
  const db = await serverClient();
  const { data, error } = await db.auth.signInWithIdToken({
    provider: "google",
    token: parsed.data.credential,
    nonce: parsed.data.nonce,
  });
  if (error) {
    console.error("google id token sign-in failed", { status: error.status, code: error.code });
    const path = signInFailurePath(error);
    return reply(withOpen(path, open), path.endsWith("school") ? 403 : 401);
  }
  const access = await checkSignIn(db.auth, data.user);
  if (access !== "school") {
    await db.auth.signOut();
    return access === "denied"
      ? reply(withOpen("/login?error=school", open), 403)
      : reply(withOpen("/login?error=oauth", open), 503);
  }
  return reply(withOpen("/postings", open));
}
