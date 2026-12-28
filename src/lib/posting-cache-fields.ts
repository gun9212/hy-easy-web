import type { Posting } from "./domain";
import { toListPosting } from "./posting-body";

/** Bump when the cached Posting shape or field allowlist changes so older copies are replaced. */
export const POSTING_CACHE_VERSION = 14;

/**
 * Explicit allowlist of Posting fields stored in the browser's IndexedDB cache.
 *
 * The sync sends list copies (posting-body.ts): the source texts, selection events and classification evidence are
 * empty, the attachment is left out and `bodyOmitted` is set. The detail and comparison screens fetch the full posting
 * and keep it in memory only. Version 3 replaced the copies that held the full texts, 4 added recruitScope, 5 dropped
 * the selection events, 6 and 7 took contact details out of the short texts and dropped the attachment, 8 and 9
 * know more spellings of phone numbers, 10 leaves out any long number that is not a date, a time or an amount,
 * 11 leaves out links that open a call or a chat, 12 addresses with a number in a contact parameter, 14 added
 * textMajors.
 */
export const CACHED_POSTING_FIELDS = [
  "id",
  "sourceId",
  "sourceUrl",
  "company",
  "department",
  "title",
  "term",
  "location",
  "period",
  "headcount",
  "applicants",
  "programType",
  "majors",
  "stipend",
  "deadline",
  "recruitment",
  "practiceInfo",
  "qualifications",
  "tasks",
  "benefits",
  "events",
  "firstSeenAt",
  "updatedAt",
  "lastCheckedAt",
  "changedAt",
  "classification",
  "classificationSource",
  "classificationStale",
  "textMajors",
  "recruitScope",
  "bodyOmitted",
] as const satisfies readonly (keyof Posting)[];

/**
 * What IndexedDB stores: the list copy, made again here so that a full posting, or a reply from an older server, is
 * filtered whatever it holds.
 */
export function pickCachedPosting(posting: Posting): Posting {
  return toListPosting(posting);
}
