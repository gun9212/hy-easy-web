import { createHash } from "node:crypto";
import { stripContactInfo } from "./contact-info";
import type { ClassificationInput, Posting } from "./domain";

export { CONTACT_REDACTED, stripContactInfo } from "./contact-info";

type Deadline = Posting["deadline"];
type Stipend = Posting["stipend"];

const KST_OFFSET_MS = 9 * 3600_000;
const MINUTE_MS = 60_000;
const DATE_PATTERN = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/;
const HALF_DAY = "오전|오후|새벽|낮|저녁|밤|am|pm";
// "18:00", "18시 30분", "24시", "오후6시", "(오후) 3시 반", "6:00 PM".
const TIME_PATTERN = new RegExp(
  String.raw`(?:(${HALF_DAY})\)?\s*)?(?<!\d|\d[:.])(\d{1,2})\s*(?::\s*(\d{2})(?!\d)(?:\s*분)?|시(?:\s*(\d{1,2})\s*분|\s*(반))?)(?:\s*(am|pm)(?![a-z]))?`,
  "gi",
);
/** Between the two ends of a range: "10시 ~ 18시", "10시부터18시". Two times with nothing between them are a list. */
const RANGE_GAP = /^\)?\s*(?:(?:부터|에서)\s*(?:[~∼〜\-–]\s*)?|[~∼〜\-–]\s*)\(?$/;
/** What may stand around a time without making the item about something else: "(오후 6시)까지", "18시 이전". */
const AROUND_TIME = /[\s()]|까지|부터|이전|이후|이내|전|마감|접수|도착|정각/g;
/** Times written as a word, which parseTime leaves to the reader. */
const NAMED_TIME = /정오|자정/g;
/** "18：00", typed with a full-width colon. */
const plainColons = (text: string): string => text.replaceAll("：", ":");
/** An item that is nothing but a time. "15시 면접" is about the interview. */
function isBareTime(item: string | undefined): boolean {
  if (!item) return false;
  const text = plainColons(item);
  const rest = text.replace(TIME_PATTERN, "").replace(NAMED_TIME, "");
  return rest !== text && !rest.replace(AROUND_TIME, "");
}
/** Left over beside the times, any of these means that there is more to the deadline than was read. */
const MORE_TO_READ = new RegExp(String.raw`\d|[/~∼〜–-]|부터|에서|이후|정오|자정|${HALF_DAY}`, "i");
// A range, minimum, or mixed allowance is not one confirmed comparable amount.
const AMBIGUOUS_STIPEND = /[~∼〜]|이상|이하|별도|포함|내외|약\s/;
const STIPEND_NUMBER = /(\d+(?:\.\d+)?)\s*(만)?/g;
const INSTITUTION_BADGES = /\s*(신규모집|추가모집|재모집)\s*$/;
const INSTITUTION_SEPARATOR = /\s+\/\s+/;

function unknownDeadline(raw: string): Deadline {
  return { raw, at: null, date: null, precision: "unknown" };
}

function isoDate(year: string, month: string, day: string): string {
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/** Rejects dates JavaScript would silently roll over (e.g. 02-30 → 03-02). */
function kstMidnight(date: string): number | null {
  const midnight = Date.parse(`${date}T00:00:00+09:00`);
  if (!Number.isFinite(midnight)) return null;
  const roundTrip = new Date(midnight + KST_OFFSET_MS).toISOString().slice(0, 10);
  return roundTrip === date ? midnight : null;
}

/**
 * "오후 3시" is 15, "밤 12시" 24. Null when the words do not settle it: "오전 12시" is written both for noon and for
 * midnight, and "밤 1시" may be the next day's.
 */
function hourOfDay(hour: number, half: string): number | null {
  if (!half || hour > 12) return hour;
  switch (half.toLowerCase()) {
    case "오전":
    case "새벽":
    case "am":
      return hour === 12 ? null : hour;
    case "밤":
      return hour === 12 ? 24 : hour >= 6 ? hour + 12 : null;
    case "낮":
      return hour >= 10 ? hour : hour <= 5 ? hour + 12 : null;
    default:
      return hour === 12 ? 12 : hour + 12;
  }
}

/**
 * Minutes from midnight, or null when the text names no time or none that can be told for sure. One time counts, or
 * the end of a clear range; anything else in the text that speaks of a time leaves it to the reader.
 */
function parseTime(raw: string): number | null {
  const text = plainColons(raw);
  const times = [...text.matchAll(TIME_PATTERN)];
  const [first, last] = times;
  if (!first || times.length > 2) return null;
  const endOf = (t: RegExpMatchArray) => (t.index ?? 0) + t[0].length;
  // What is left around the time, or around the range from the first to the last.
  const around = text.slice(0, first.index) + " " + text.slice(endOf(last ?? first));
  if (MORE_TO_READ.test(around)) return null;
  const read = (t: RegExpMatchArray): number | null => {
    const hour = hourOfDay(Number(t[2]), t[1] ?? t[6] ?? "");
    const minute = t[5] ? 30 : Number(t[3] ?? t[4] ?? 0);
    return hour === null || minute > 59 || hour * 60 + minute > 24 * 60 ? null : hour * 60 + minute;
  };
  const start = read(first);
  if (!last) return start;
  // "오후 1시~6시" leaves out the second 오후, and "오전 10시~6시" could mean either.
  const isClear = Boolean(last[1] ?? last[6]) || !(first[1] ?? first[6]) || Number(last[2]) > 12;
  const end = read(last);
  const isRange = isClear && RANGE_GAP.test(text.slice(endOf(first), last.index));
  return isRange && start !== null && end !== null && end > start ? end : null;
}

/** Parses a KST deadline. `24:00` becomes the next day's 00:00. */
export function parseDeadline(raw: string): Deadline {
  const dateMatch = raw.match(DATE_PATTERN);
  if (!dateMatch) return unknownDeadline(raw);
  const [, year, month, day] = dateMatch;
  const date = isoDate(year, month, day);
  const midnight = kstMidnight(date);
  if (midnight === null) return unknownDeadline(raw);

  const suffix = raw.slice((dateMatch.index ?? 0) + dateMatch[0].length);
  const time = parseTime(suffix);
  if (time === null) return { raw, at: null, date, precision: "date" };

  const at = new Date(midnight + time * MINUTE_MS).toISOString();
  return { raw, at, date, precision: "minute" };
}

/** HY-WEP lists the deadline date and time in separate columns ("2026-10-26", "24시까지"). */
export function combineDeadline(date: string, time: string): Deadline {
  const raw = [date, time]
    .map(value => value.trim())
    .filter(Boolean)
    .join(" ");
  return parseDeadline(raw);
}

function stipendUnit(text: string): Stipend["unit"] {
  if (/월/.test(text)) return "month";
  if (/시급|시간당/.test(text)) return "hour";
  if (/총액|총\s/.test(text)) return "total";
  return "unknown";
}

function stipendAmount(text: string): number | null {
  if (AMBIGUOUS_STIPEND.test(text) || (text.match(/원/g)?.length ?? 0) > 1) return null;
  const numbers = [...text.replaceAll(",", "").matchAll(STIPEND_NUMBER)];
  if (numbers.length !== 1) return null;
  const [, value, tenThousand] = numbers[0];
  const amount = Number(value) * (tenThousand ? 10_000 : 1);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** Accepts "월 220만원", "월 1,620,000 원" and the list format "월/1,620,000". */
export function parseStipend(raw: string): Stipend {
  const text = raw.trim();
  return { raw: text, amount: stipendAmount(text), unit: stipendUnit(text) };
}

/** "2", "2 명", "2명" → 2. Anything else is not a confirmed count. */
export function parseCount(raw: string): number | null {
  const match = raw.trim().match(/^(\d+)\s*명?$/);
  return match ? Number(match[1]) : null;
}

export type SelectionInfo = { headcount: number | null; grade: string; deadline: Deadline };

function valueAfterColon(part: string | undefined): string {
  return part?.split(/[:：]/).slice(1).join(":").trim() ?? "";
}

/** Who may apply: "4학년", "학년무관", "졸업예정자", "석사 과정". */
const GRADE = /학년|대학원|석사|박사|학부생|재학|휴학|졸업/;
const SCHEDULE_ITEM = /면접|발표|전형|정오|자정/;

/** The item that names a grade or a student status, or else the first one that is about nothing else we know. */
function gradeOf(items: readonly string[]): string {
  // "대학원 면접 15시" is about the interview, whoever it is for.
  const rest = items.filter(item => item.search(TIME_PATTERN) < 0 && !SCHEDULE_ITEM.test(item));
  return rest.find(item => GRADE.test(item)) ?? rest.find(item => !item.includes("전공")) ?? "";
}

/** "2 명 / 학년무관 / 접수마감 : 2026-10-26 / 시간 : 24시까지" */
export function parseSelectionInfo(raw: string): SelectionInfo {
  const parts = raw
    .split("/")
    .map(part => part.trim())
    .filter(Boolean);
  const countPart = parts.find(part => /^\d+\s*명$/.test(part));
  const datePart = parts.find(part => part.startsWith("접수마감"));
  // A time may hold a "/" of its own ("10시/18시"): the times right after it belong to it, not a grade or an interview.
  const timeAt = parts.findIndex(part => part.startsWith("시간"));
  let timeEnd = timeAt + 1;
  while (timeAt >= 0 && isBareTime(parts[timeEnd])) timeEnd++;
  const time = timeAt < 0 ? "" : valueAfterColon(parts.slice(timeAt, timeEnd).join("/"));
  const others = parts.filter((_, i) => i < timeAt || i >= timeEnd);
  const grade = gradeOf(others.filter(part => part !== countPart && !/[:：]/.test(part)));
  const deadline = datePart ? combineDeadline(valueAfterColon(datePart), time) : unknownDeadline(raw);
  return { headcount: countPart ? parseCount(countPart) : null, grade, deadline };
}

/** Detail cell "기관명 / 부서명 신규모집". Company names may contain an unspaced "/". */
export function splitInstitution(raw: string): { company: string; department: string } {
  const text = raw.replace(INSTITUTION_BADGES, "").trim();
  const parts = text.split(INSTITUTION_SEPARATOR);
  if (parts.length < 2) return { company: text, department: "" };
  const department = parts.at(-1) ?? "";
  return { company: parts.slice(0, -1).join(" / "), department };
}

export function stableHash(value: unknown): string {
  const canonical = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object") {
      const entries = Object.entries(v).sort(([a], [b]) => a.localeCompare(b));
      return Object.fromEntries(entries.map(([key, inner]) => [key, canonical(inner)]));
    }
    return v;
  };
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

export function sanitizeClassificationInput(input: ClassificationInput): ClassificationInput {
  const base: ClassificationInput = {
    practiceInfo: stripContactInfo(input.practiceInfo),
    qualifications: stripContactInfo(input.qualifications),
    tasks: stripContactInfo(input.tasks),
  };
  if (input.attachment !== undefined) base.attachment = stripContactInfo(input.attachment);
  if (input.department !== undefined) base.department = stripContactInfo(input.department);
  return base;
}

/**
 * Classifier input. Display-only contact details are stripped first so external model calls stay within the disclosed
 * processing scope. The attached-file text and department are added only when there is an attachment, so postings
 * without contact details keep their exact input and classification hash.
 */
export function classificationInput(
  posting: Pick<Posting, "practiceInfo" | "qualifications" | "tasks"> &
    Partial<Pick<Posting, "department" | "attachment">>,
): ClassificationInput {
  const base = {
    practiceInfo: posting.practiceInfo,
    qualifications: posting.qualifications,
    tasks: posting.tasks,
  };
  if (!posting.attachment?.text) return sanitizeClassificationInput(base);
  return sanitizeClassificationInput({
    ...base,
    attachment: posting.attachment.text,
    department: posting.department ?? "",
  });
}

/** Content hash for change history. Volatile fields (timestamps, live applicant count) are excluded. */
export function sourceHash(posting: Posting): string {
  const {
    id: _id,
    firstSeenAt: _first,
    updatedAt: _updated,
    lastCheckedAt: _checked,
    applicants: _applicants,
    classification: _classification,
    classificationSource: _source,
    classificationStale: _stale,
    textMajors: _textMajors,
    ...source
  } = posting;
  void [_id, _first, _updated, _checked, _applicants, _classification, _source, _stale, _textMajors];
  // The extraction time changes on every read; only the file and its text count as a change.
  if (source.attachment) {
    const { extractedAt: _extracted, ...attachment } = source.attachment;
    void _extracted;
    return stableHash({ ...source, attachment });
  }
  return stableHash(source);
}
