"use client";

import { SESSION_CODES } from "@/lib/viewer";
import { sealStoredPostings } from "./posting-store";
import { announceLogout } from "./use-session-watch";

/** Hides the page at once; it is replaced by a full load, which also drops everything kept in memory. */
function leave(go: () => void): void {
  document.body.hidden = true;
  void sealStoredPostings().finally(go);
}

/**
 * Any reply can be the first to say that the session ended, that the account may no longer read postings, or that
 * someone else signed in. Then the postings and the student's records leave the screen and the browser's storage, and
 * the other tabs follow. Returns true when the page is being left; other errors are the caller's to show.
 */
export function leaveIfSessionEnded(status: number, body: unknown): boolean {
  const code = (body as { code?: unknown } | null)?.code;
  if (code === SESSION_CODES.otherViewer) {
    leave(() => window.location.reload());
    return true;
  }
  const isSchoolDenied = code === SESSION_CODES.notSchool;
  if (status !== 401 && !isSchoolDenied) return false;
  announceLogout();
  leave(() => window.location.replace(isSchoolDenied ? "/login?error=school" : "/login"));
  return true;
}
