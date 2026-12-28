import { companySearchText, hasEveryWord, searchQuery, type Posting } from "./domain";
import { deadlinePhrase } from "./posting-format";

/** One line per posting, with the team and deadline so two postings of the same title can be told apart. */
export function postingOptionLabel(p: Posting, now: Date): string {
  const team = p.department && p.department !== p.title ? ` (${p.department})` : "";
  return `${p.company} · ${p.title}${team} · ${deadlinePhrase(p, now)}`;
}

/** The postings whose company, title or team hold every word of the query (case-insensitive). */
export function searchPostings<T extends Posting>(postings: readonly T[], query: string): T[] {
  const words = searchQuery(query);
  if (!words) return [...postings];
  return postings.filter(p => hasEveryWord(`${companySearchText(p)} ${p.title} ${p.department}`, words));
}
