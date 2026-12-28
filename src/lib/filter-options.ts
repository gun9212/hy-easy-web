// Filter choices derived from the postings actually loaded, instead of hard-coded sample values.
import { ROLES, filterPostings, isRole, type Filters, type Posting } from "./domain";
import { isClosedPosting } from "./posting-format";

export type Option = readonly [value: string, label: string];

/** Written without 경기 now and then ("화성시"). Not 광주시, which is also how 광주광역시 is written. */
const GYEONGGI =
  "수원시 성남시 의정부시 안양시 부천시 광명시 평택시 동두천시 안산시 고양시 과천시 구리시 남양주시 오산시 시흥시 군포시 " +
  "의왕시 하남시 용인시 파주시 이천시 안성시 김포시 화성시 양주시 포천시 여주시 연천군 가평군 양평군";
const REGION_ALIASES: Record<string, string> = {
  ...Object.fromEntries(GYEONGGI.split(" ").map(city => [city, "경기"])),
  서울특별시: "서울",
  부산광역시: "부산",
  대구광역시: "대구",
  인천광역시: "인천",
  광주광역시: "광주",
  대전광역시: "대전",
  울산광역시: "울산",
  세종특별자치시: "세종",
  경기도: "경기",
  강원도: "강원",
  강원특별자치도: "강원",
  충청북도: "충북",
  충청남도: "충남",
  전라북도: "전북",
  전북특별자치도: "전북",
  전라남도: "전남",
  경상북도: "경북",
  경상남도: "경남",
  제주특별자치도: "제주",
};
const METROPOLITAN = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종"];
const REGIONS = new Set([...Object.values(REGION_ALIASES), ...METROPOLITAN]);
/** The rest of an address after its district: "역삼동", "테헤란로123". */
const STREET = String.raw`\S*(?:[동읍면리가로길층호]|\d)`;
/** The region at the head of a word that goes on: "서울시", "서울강남구", "경기도성남시", "화성시동탄면". */
const REGION_HEAD = new RegExp(
  `^(?:${[...Object.keys(REGION_ALIASES), ...METROPOLITAN].join("|")})` +
    String.raw`(?=\S*[시군구](?:${STREET})?$|(?<=[시군])${STREET}$)`,
);
/** Between two places: "서울/경기도 성남시", "서울, 부산". */
const PLACE_SEPARATOR = /[/,·&+\n]|\s및\s|\s또는\s/;
const DAY_MS = 86_400_000;
const DAYS_PER_MONTH = 30.4;
const PERIOD_DATES = /(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})\D+(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/;
const STIPEND_STEPS = [1_500_000, 1_800_000, 2_000_000, 2_200_000, 2_500_000, 3_000_000] as const;

/** "서울특별시 강서구", "서울시 성동구", "서울 영등포구" and "서울강남구" all map to "서울". Unknown first words are kept as-is. */
export function regionOf(location: string): string {
  const first = location.trim().split(/\s+/)[0] ?? "";
  const name = REGION_HEAD.exec(first)?.[0] ?? first;
  return REGION_ALIASES[name] ?? name;
}

/** "광주" or "광주시" with nothing to say that it is the metropolitan city. */
const BARE_GWANGJU = /^광주시?(?!\S)(?!\s*(?:동|서|남|북|광산)구)/;

/**
 * Every region a location names, the first one first. A later place counts only when it is a region: "서울 강남구/서초구"
 * is 서울. After 경기, a bare "광주" is the city there ("경기 성남/광주").
 */
export function regionsOf(location: string): string[] {
  const found: string[] = [];
  for (const place of location.split(PLACE_SEPARATOR).map(part => part.trim())) {
    const region = regionOf(place);
    const isLater = found.length > 0;
    if (!region || found.includes(region) || (isLater && !REGIONS.has(region))) continue;
    if (region === "광주" && found.includes("경기") && BARE_GWANGJU.test(place)) continue;
    found.push(region);
  }
  return found;
}

/** "2026-12-23 ~ 2027-02-26" → 2 (months, rounded). Null when the period has no two full dates. */
export function periodMonths(period: string): number | null {
  const m = period.match(PERIOD_DATES);
  if (!m) return null;
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const end = Date.UTC(Number(m[4]), Number(m[5]) - 1, Number(m[6]));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.max(1, Math.round((end - start + DAY_MS) / DAY_MS / DAYS_PER_MONTH));
}

function countedOptions(values: readonly string[], label: (value: string) => string): Option[] {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a, ca], [b, cb]) => cb - ca || a.localeCompare(b, "ko"))
    .map(([value, count]) => [value, `${label(value)} (${count})`] as const);
}

/** ?term=all: every recruitment round, past ones included. Without ?term only the current rounds are listed. */
export const ALL_TERMS = "all";

/**
 * The recruitment rounds (HY-WEP terms) a student sees by default: those with a posting still open. Between rounds,
 * when every posting has closed, the round seen most recently.
 */
export function currentTerms(postings: readonly Posting[], now = new Date()): Set<string> {
  const open = new Set(postings.filter(p => !isClosedPosting(p, now)).map(p => p.term));
  if (open.size || !postings.length) return open;
  const latest = postings.reduce((a, b) => (b.firstSeenAt > a.firstSeenAt ? b : a));
  return new Set([latest.term]);
}

/**
 * Between recruitment rounds: postings exist but none is still open. Names the round that ended last (the one
 * listed by default), or null while a round is recruiting or nothing has been collected.
 */
export function betweenRounds(postings: readonly Posting[], now = new Date()): { lastTerm: string } | null {
  if (!postings.length || postings.some(p => !isClosedPosting(p, now))) return null;
  const [lastTerm] = currentTerms(postings, now);
  return { lastTerm };
}

export function termOptions(postings: readonly Posting[]): Option[] {
  return countedOptions(
    postings.map(p => p.term),
    term => term,
  );
}

/** Every role with its count (primary or secondary role), in the fixed order. */
export function roleOptions(postings: Posting[]): Option[] {
  return ROLES.map(role => [role, `${role} (${filterPostings(postings, { role }).length})`] as const);
}

export function regionOptions(postings: readonly Posting[]): Option[] {
  return countedOptions(
    postings.flatMap(p => regionsOf(p.location)),
    region => region,
  );
}

export function durationOptions(postings: readonly Posting[]): Option[] {
  const months = postings.map(p => periodMonths(p.period)).filter((m): m is number => m !== null);
  const counts = new Map<number, number>();
  for (const m of months) counts.set(m, (counts.get(m) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => a - b)
    .map(([m, count]) => [String(m), `${m}개월 (${count})`] as const);
}

const stipendStepLabel = (step: number | string) => `월 ${Number(step) / 10_000}만원 이상`;

/** Only thresholds that at least one confirmed monthly stipend reaches. */
export function stipendOptions(postings: readonly Posting[]): Option[] {
  const monthly = postings
    .filter(p => p.stipend.unit === "month" && p.stipend.amount !== null)
    .map(p => p.stipend.amount as number);
  return STIPEND_STEPS.filter(step => monthly.some(amount => amount >= step)).map(step => {
    const count = monthly.filter(amount => amount >= step).length;
    return [String(step), `${stipendStepLabel(step)} (${count})`] as const;
  });
}

/** A chosen value that none of the listed postings has stays on its menu, so the filter never works out of sight. */
function withChosen(options: Option[], value: string | undefined, label: (value: string) => string): Option[] {
  return !value || options.some(([v]) => v === value) ? options : [...options, [value, `${label(value)} (0)`]];
}

/** The menus for the postings the list draws from (one round, or the saved ones), so each count is what it opens. */
export function filterMenus(postings: readonly Posting[], filters: Filters) {
  return {
    regions: withChosen(regionOptions(postings), filters.location, region => region),
    durations: withChosen(durationOptions(postings), filters.duration, months => `${months}개월`),
    stipends: withChosen(stipendOptions(postings), filters.stipend, stipendStepLabel),
  };
}

/** Each round, plus "전체 회차" once there are several: without a choice the list shows only the current ones. */
export function termMenu(postings: readonly Posting[], chosen: string | undefined): Option[] {
  const terms = termOptions(postings);
  const hasAll = terms.length > 1 || chosen === ALL_TERMS;
  const menu: Option[] = hasAll ? [[ALL_TERMS, `전체 회차 (${postings.length})`], ...terms] : terms;
  return withChosen(menu, chosen, term => term);
}

/**
 * Drops selector filter values that are absent from the loaded postings' options so stale or hand-edited URLs
 * (?stipend=abc, ?duration=999, ?term=missing) never leave an invisible filter that zeroes out the list.
 */
export function sanitizeFiltersForPostings(filters: Filters, postings: readonly Posting[]): Filters {
  const next: Filters = { ...filters };
  if (next.role && !isRole(next.role)) delete next.role;
  if (postings.length === 0) return next;
  if (next.term && next.term !== ALL_TERMS && !termOptions(postings).some(([v]) => v === next.term)) delete next.term;
  if (next.location) {
    // A link shared before "서울강남구" was grouped still names it.
    const known = new Set(postings.flatMap(p => regionsOf(p.location)));
    const region = [next.location, regionOf(next.location)].find(name => known.has(name));
    if (region) next.location = region;
    else delete next.location;
  }
  if (next.duration && !durationOptions(postings).some(([v]) => v === next.duration)) delete next.duration;
  if (next.stipend && !stipendOptions(postings).some(([v]) => v === next.stipend)) delete next.stipend;
  if (next.open && !postings.some(p => p.id === next.open)) delete next.open;
  return next;
}
