import {
  eligibility,
  isFarDate,
  isNewPosting,
  postedAt,
  remainingDays,
  type ApplicationStatus,
  type Posting,
  type PostingSchedule,
} from "./domain";

/** Days counted as "closing soon" (the summary card, the side-nav shortcut and the orange D-day badge). */
export const SOON_DAYS = 3;

/** Confirmed open posting whose deadline has not passed (excludes closed and recruitment-status-unknown rows). */
export function isOpenPosting(posting: Posting, now: Date): boolean {
  return posting.recruitment === "open" && eligibility(posting, [], now).status !== "closed";
}

/** Recruitment has ended: the same rule as the "마감된 공고" group and the detail's 모집 마감 label. */
export function isClosedPosting(posting: PostingSchedule, now: Date): boolean {
  return eligibility(posting, [], now).status === "closed";
}

/** Splits postings into still-open (including unknown deadlines) and closed, keeping the given order in each. */
export function splitByClosed(postings: Posting[], now: Date): { open: Posting[]; closed: Posting[] } {
  const open: Posting[] = [];
  const closed: Posting[] = [];
  for (const p of postings) (isClosedPosting(p, now) ? closed : open).push(p);
  return { open, closed };
}

/** Non-closed posting whose recruitment status could not be confirmed from the source text. */
export function isUnknownRecruitment(posting: Posting, now: Date): boolean {
  return posting.recruitment === "unknown" && eligibility(posting, [], now).status !== "closed";
}

/** The note under the status tabs, reflecting active-application blocking and unknown-status exclusions. */
export function openCardNote(stats: {
  unknown: number;
  activeCompany: string | null;
  hasActive: boolean;
  activeStatus?: ApplicationStatus | null;
}): string {
  if (stats.hasActive) {
    const company = stats.activeCompany;
    // Only a pending application frees up after HY-WEP's rejection; an accepted or unconfirmed one needs a check first.
    if (stats.activeStatus === "accepted")
      return company ? `${company} 합격 · 다음 지원은 지원팀 확인 필요` : "합격 상태 · 다음 지원은 지원팀 확인 필요";
    if (stats.activeStatus === "unknown")
      return company ? `${company} 지원 상태 확인 필요` : "진행 중 지원 상태 확인 필요";
    return company ? `${company} 지원 진행 중 · 탈락 처리 후 지원 가능` : "진행 중 지원으로 새 지원 제한 · 후보 탐색용";
  }
  return stats.unknown > 0
    ? `모집 확인 공고 · 상태 미확인 ${stats.unknown}건 제외`
    : "원문에서 모집 중으로 확인된 공고";
}

export function isClosingSoon(posting: Posting, now: Date): boolean {
  if (eligibility(posting, [], now).status === "closed") return false;
  const days = remainingDays(posting, now);
  return days !== null && days <= SOON_DAYS;
}

/** The status tabs (모집 중, 마감 임박, 신규) applied on top of the list filters. */
export function matchesWhen(posting: Posting, when: string | undefined, now: Date): boolean {
  if (when === "open") return isOpenPosting(posting, now);
  if (when === "soon") return isClosingSoon(posting, now);
  if (when === "new") return isNewPosting(posting, now);
  return true;
}

/** "월 / 224 / 만원" for monthly pay, "시급 / 10,030 / 원" for hourly; null when the amount or unit is unknown. */
export function stipendParts(posting: Posting): { prefix: string; amount: string; suffix: string } | null {
  const { amount, unit } = posting.stipend;
  if (!amount || unit === "unknown") return null;
  if (unit === "hour") return { prefix: "시급", amount: amount.toLocaleString("ko-KR"), suffix: "원" };
  return {
    prefix: unit === "month" ? "월" : "총",
    amount: Math.round(amount / 10_000).toLocaleString("ko-KR"),
    suffix: "만원",
  };
}

/** "3.5 : 1" from applicants per opening, or "-" when either number is missing. */
export function competitionRatio(posting: Posting): string {
  if (posting.applicants === null || !posting.headcount) return "-";
  return `${(posting.applicants / posting.headcount).toFixed(1)} : 1`;
}

const seoulDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" });
const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "11.20" for "2026-11-20", or "2025.11.20" when the date is far enough away to be taken for another year's. */
function dayText(date: string, now: Date): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${isFarDate(date, now) ? `${year}.` : ""}${month}.${day}`;
}

/** The registration date in KST, or null for postings that predate tracking (see postedAt). */
export function postedShort(posting: Posting, now: Date): string | null {
  const posted = postedAt(posting);
  return posted && dayText(seoulDate.format(new Date(posted)), now);
}

/** "2026-10-26", "2026.10.26.", "2026년 10월 26일", but not the start of a word: "2026-10-26 일부 직무 조기 마감". */
const WRITTEN_DATE = /\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}(?:일|\s+일(?![가-힣])|\s*\.)?/;

/**
 * "11.13 18:00", the one way a deadline is written on every screen. A "24시까지" deadline is stored as the next day's
 * 00:00; beside its own date it reads "11.13 24:00", so it does not look like a time that has already passed. Words we
 * could not read as a time ("정오까지", "선착순 마감") stay beside the date.
 */
export function deadlineShort(posting: Posting, now: Date): string {
  const { date, raw } = posting.deadline;
  if (!date) return raw || "마감 미기재";
  const rest = deadlineTime(posting) ?? raw.replace(WRITTEN_DATE, " ").replace(/\s+/g, " ").trim();
  return `${dayText(date, now)}${rest ? ` ${rest}` : ""}`;
}

/** "11.13 18:00 마감", for where nothing beside it says that it is the deadline. */
export function deadlinePhrase(posting: Posting, now: Date): string {
  const short = deadlineShort(posting, now);
  // "마감 미기재", "상시모집" and "선착순 마감" already say it.
  return !posting.deadline.date || short.endsWith("마감") ? short : `${short} 마감`;
}

/** "18:00", or "24:00" for a deadline stored as the next day's midnight; null when only the date is known. */
export function deadlineTime(posting: Posting): string | null {
  const { at, date, precision } = posting.deadline;
  if (precision !== "minute" || !at || !Number.isFinite(Date.parse(at))) return null;
  const time = seoulTime.format(new Date(at));
  return time === "00:00" && seoulDate.format(new Date(at)) !== date ? "24:00" : time;
}

const HYWEP_HOST = "hywep.hanyang.ac.kr";

/** Accepts only credential-free HTTPS URLs on HY-WEP so stored source links cannot redirect elsewhere. */
export function safeHywepUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.hostname !== HYWEP_HOST || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** The role as shown everywhere: a role waiting for a person's review, or read from an older text, says so. */
export function roleLabel(posting: Posting): string {
  const role = posting.classification?.primaryRole;
  if (!role) return "분류 대기";
  return posting.classification?.needsReview || posting.classificationStale ? `${role} (확인 중)` : role;
}
