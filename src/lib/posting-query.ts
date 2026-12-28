// The posting list query behind PostingsView and its counts:
// major filtering, recruitment-window ("when") filtering, and the default deadline sort.
import {
  filterPostings,
  isNewPosting,
  majorFit,
  majorsOf,
  MINE_FITS,
  normalizeFilters,
  type Filters,
  type Posting,
  type Role,
} from "./domain";
import { ALL_TERMS, currentTerms, sanitizeFiltersForPostings } from "./filter-options";
import type { Major } from "./majors";
import { isClosedPosting, isClosingSoon, isOpenPosting, matchesWhen } from "./posting-format";

export const DEFAULT_POSTING_SORT = "deadline" as const;

export type When = "" | "open" | "soon" | "new";
export type WhenCounts = Record<When, number>;

export function filtersFromSearchParams(params: URLSearchParams): Filters {
  const raw: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    raw[key] = values.length > 1 ? values : (values[0] ?? "");
  }
  return normalizeFilters(raw);
}

/** Past recruitment rounds stay out unless a term (or ?term=all) is chosen. Saved postings keep every round. */
export function postingsInTermScope(postings: Posting[], filters: Filters, now: Date): Posting[] {
  if (filters.term || filters.saved === "true") return postings;
  const terms = currentTerms(postings, now);
  return postings.filter(p => terms.has(p.term));
}

export function queryPostings(
  postings: Posting[],
  rawFilters: Filters,
  options: {
    favoriteIds?: string[];
    major?: Major | null;
    now?: Date;
    /** Ids the server matched on source texts the list copy does not carry (see useBodySearch). */
    textMatchIds?: ReadonlySet<string> | null;
  } = {},
): Posting[] {
  const { favoriteIds = [], major = null, now = new Date(), textMatchIds = null } = options;
  const sanitized = sanitizeFiltersForPostings(rawFilters, postings);
  const filters: Filters = { ...sanitized, sort: sanitized.sort || DEFAULT_POSTING_SORT };
  const hideClosed = filters.closed === "hide";
  const scoped = postingsInTermScope(postings, filters, now);
  const byTerm = filters.term === ALL_TERMS ? { ...filters, term: undefined } : filters;
  return filterPostings(scoped, byTerm, favoriteIds, major, textMatchIds).filter(
    p => matchesWhen(p, filters.when, now) && !(hideClosed && isClosedPosting(p, now)),
  );
}

/**
 * How many postings the role and "내 전공 관련만" filters leave out only because their classification is missing (or,
 * for the major, out of date): they might match, so the list says how many there are. One that a filter leaves out for
 * certain is not counted. Majors read from the 전공 line settle who may apply, but not whose coursework fits the tasks.
 */
export function countUnclassified(
  postings: Posting[],
  filters: Filters,
  options: Parameters<typeof queryPostings>[2],
): number {
  const major = options?.major ?? null;
  const byMajor = filters.mine === "true" && Boolean(major);
  if (!filters.role && !byMajor) return 0;
  const matchesMajor = (p: Posting): boolean | null => {
    const fit = majorFit(p, major);
    if (!byMajor || MINE_FITS.includes(fit)) return true;
    return fit === "stale" || (fit === "none" && (majorsOf(p)?.fromText ?? true)) ? null : false;
  };
  const matchesRole = ({ classification: c }: Posting): boolean | null =>
    !filters.role || (c ? [c.primaryRole, ...c.secondaryRoles].includes(filters.role as Role) : null);
  return queryPostings(postings, { ...filters, role: "", mine: "" }, options).filter(p => {
    const matches = [matchesRole(p), matchesMajor(p)];
    return matches.includes(null) && !matches.includes(false);
  }).length;
}

/** The count on each status tab: how many postings the current search and filters leave under it. */
export function countByWhen(
  postings: Posting[],
  filters: Filters,
  options: Parameters<typeof queryPostings>[2] & { now: Date },
): WhenCounts {
  const { now } = options;
  const all = queryPostings(postings, { ...filters, when: "" }, options);
  return {
    "": all.length,
    open: all.filter(p => isOpenPosting(p, now)).length,
    soon: all.filter(p => isClosingSoon(p, now)).length,
    new: all.filter(p => isNewPosting(p, now)).length,
  };
}
