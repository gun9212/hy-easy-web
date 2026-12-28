// The posting list each web server keeps in memory. Reading every posting takes several hundred milliseconds, and all
// school users see the same ones, so the copy is shared. The host starts and stops servers with the traffic, and each
// has its own copy, so a copy is served only while the database gives the same version for the postings
// (public.posting_list_version): whichever server answers, the list is the one in the database at that moment.
import type { SupabaseClient } from "@supabase/supabase-js";
import { schoolDenied } from "./auth";
import { loadPostings } from "./data";
import type { Posting } from "./domain";

/** Applicant counts and check times are not part of the version, so a copy is also read again after this long. */
export const POSTING_CACHE_TTL_MS = 60_000;

/** The version for this user, or a 403: the function gives none to anyone who may not read postings. */
async function listVersion(db: SupabaseClient): Promise<string> {
  const { data, error } = await db.rpc("posting_list_version");
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw schoolDenied();
  return data;
}

/** One server's copy. The app has one (cachedPostings); tests make several to stand for several servers. */
export function createPostingCache() {
  let copy: { version: string; loadedAt: number; postings: Posting[] } | null = null;
  let loading: { version: string; postings: Promise<Posting[]> } | null = null;

  /** Callers must pass requireUser first. The version check asks the database about this user on every call. */
  return async function postingsFor(db: SupabaseClient, now: number = Date.now()): Promise<Posting[]> {
    const version = await listVersion(db);
    if (copy?.version === version && now - copy.loadedAt < POSTING_CACHE_TTL_MS) return copy.postings;
    // Requests that saw the same version share one read. One that saw a newer version must not get an older read.
    if (loading?.version === version) return loading.postings;
    // The version was asked before the read, so an edit in between only makes the next request read again.
    const started = {
      version,
      postings: loadPostings(db)
        .then(postings => {
          // An empty list means the read saw nothing; keeping it would show every student an empty list for a minute.
          if (postings.length && loading === started) copy = { version, loadedAt: Date.now(), postings };
          return postings;
        })
        .finally(() => {
          if (loading === started) loading = null;
        }),
    };
    loading = started;
    return started.postings;
  };
}

export const cachedPostings = createPostingCache();
