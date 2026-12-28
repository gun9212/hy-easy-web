"use client";

import { useEffect } from "react";
import { clearBrowserPostings } from "./workspace/clear-postings";
import { announceLogout } from "./workspace/use-session-watch";

/**
 * On the sign-in page when the server knows nobody is signed in here (or the school refused the account): drops the
 * postings an earlier session left in this browser, and tells tabs that are still open.
 */
export function ClearPostingCache() {
  useEffect(() => {
    announceLogout();
    void clearBrowserPostings();
  }, []);
  return null;
}
