/** Posting ids are UUIDs (live) or short slugs (demo); anything else in ?open= or ?posting= is not one. */
export const POSTING_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The posting a signed-out student came for, usually from a shared link (/postings?open=<id>). Only the id is carried
 * through the sign-in, and it is checked wherever it is read, so no address can make the sign-in end on another site.
 */
export function openParam(value: unknown): string | undefined {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && POSTING_ID.test(first) ? first : undefined;
}

/** One of this site's own paths, with that posting kept. */
export function withOpen(path: string, open: string | undefined): string {
  return open ? `${path}${path.includes("?") ? "&" : "?"}open=${open}` : path;
}
