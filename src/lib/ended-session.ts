import type { SupabaseClient } from "@supabase/supabase-js";
import { isSchoolClaims } from "./auth-policy";
import { checkSession } from "./supabase/session";

/**
 * Whether the session this browser holds is over, so what it left behind (stored postings, open tabs) must go: signed
 * out, or an account the school rule refuses. "No answer" is never "over". `wasRefused` (the ?error=school address)
 * only asks the database as well: the address can be an old one, opened again by a student who is signed in and allowed.
 */
export async function hasSessionEnded(
  db: { auth: Parameters<typeof checkSession>[0] } & Pick<SupabaseClient, "rpc">,
  wasRefused: boolean,
): Promise<boolean> {
  const session = await checkSession(db.auth);
  if (session.status !== "ok") return session.status === "signed-out";
  if (!isSchoolClaims(session.claims)) return true;
  if (!wasRefused) return false;
  const { data, error } = await db.rpc("is_school_user");
  return !error && data === false;
}
