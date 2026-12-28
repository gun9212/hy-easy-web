import { eligibility, remainingDays, type Posting } from "./domain";

/** Days left, not calendar weeks: on a Friday, "이번 주" would be wrong for most of the next seven days. */
export const DEADLINE_GROUPS = [
  "3일 안에 마감",
  "일주일 안에 마감",
  "일주일 넘게 남음",
  "마감일 미정",
  "마감된 공고",
] as const;
export type DeadlineGroup = (typeof DEADLINE_GROUPS)[number];

/** Closed by the same rule the list uses (eligibility), otherwise by Seoul calendar days left. */
export function deadlineGroup(posting: Posting, now: Date): DeadlineGroup {
  if (eligibility(posting, [], now).status === "closed") return "마감된 공고";
  const days = remainingDays(posting, now);
  if (days === null) return "마감일 미정";
  if (days <= 3) return "3일 안에 마감";
  return days <= 7 ? "일주일 안에 마감" : "일주일 넘게 남음";
}

/** Postings split into non-empty groups in DEADLINE_GROUPS order, keeping each group's incoming order. */
export function groupByDeadline(postings: readonly Posting[], now: Date): [DeadlineGroup, Posting[]][] {
  const byGroup = new Map<DeadlineGroup, Posting[]>(DEADLINE_GROUPS.map(g => [g, []]));
  postings.forEach(p => byGroup.get(deadlineGroup(p, now))?.push(p));
  return DEADLINE_GROUPS.flatMap(g => {
    const items = byGroup.get(g) ?? [];
    return items.length ? [[g, items] as [DeadlineGroup, Posting[]]] : [];
  });
}
