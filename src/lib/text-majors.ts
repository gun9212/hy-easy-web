// The majors a posting names in its own 전공: line, read without the model. They stand in for the classification while a
// posting has none, or an outdated one (see majorsOf). Runs on the server, which has the source texts.
import type { Posting, PostingMajors, TextMajors } from "./domain";
import {
  distributeGroupWord,
  expandMajorGroups,
  GROUPS,
  isOpenToOthers,
  MAJOR_REQUIREMENT_LINE,
  NO_RESTRICTION,
  PREFERENCE,
  SUBJECTS,
} from "./major-groups";
import { isMajor, SEOUL_MAJORS, type Major } from "./majors";

type SourceLines = Pick<Posting, "practiceInfo" | "qualifications" | "tasks">;

const SELECTION_LINE = /^[^가-힣A-Za-z0-9]*선발대상:/;
/** "*인원 : 2명", "- 요구 역량:": the start of another entry of the school template. */
const LABELLED_LINE = /^[^가-힣A-Za-z0-9]*[^:：]{1,20}[:：]/;
/** "타 전공 지원 가능", without the 도 that isOpenToOthers looks for. */
const OPEN_TO_OTHERS = /(?:타|다른)전공(?:자|생)?(?:은|의)?(?:학생)?(?:도)?지원(?:이)?가능(?!하지)/;
/** "타 전공(도) 지원 불가" only repeats that the list is meant. */
const CLOSED_TO_OTHERS = /(?:타|다른|그외|이외)전공(?:자|생)?(?:은|도|의)?지원(?:은|이)?불가(?:능)?(?:합니다|함)?/g;
/** "공학계열 제외", "비전공자": the majors named are not the ones meant. */
const REVERSED = /제외|불가|아닌|이외|비전공/;
/** "학년 무관", "국적 제한 없음": about something else than the major. */
const OTHER_TERMS =
  /(?:(?:학년|학기|학점|평점|성별|나이|연령|국적|경력|재학여부|휴학여부|졸업여부|세부전공|기술스택|(?:영어|한국어|OA)능력)[^가-힣A-Za-z]*(?:및)?)+(?:은|는|이)?(?:제한)?(?:무관|제한없음|없음|상관없음|관계없음|불문)/g;
/** "유학생 지원 가능", "요구 역량 : 무관": entries of the school template that do not speak of majors. */
const TEMPLATE_TERMS =
  /유학생(?:지원여부)?:?(?:만)?지원가능|(?:요구역량|기타사항|근무지)[^가-힣A-Za-z]*무관|(?:학생|분)만지원가능/g;
/** Words that let someone apply, whoever it is. */
const PERMITS = /누구나|무관|불문|환영|무방|지원(?:이|도)?가능|(?:제한|관계|상관)(?:은|이|을)?(?:없|안|두지|하지)/;
/** Words that show a line speaks of majors. "전공 지식" is what someone knows, "타 대학 포함" where they study. */
const MAJOR_WORD = /전공(?!역량|지식|과목|서적|기초)|학과(?!목)|학부|계열|단과대|대학(?!교|생|원|및|을?포함|현장)/;

/** Endings that say nothing about which major: "경영학과 재학생", "통계학 등 관련 전공 이수자 중 1명". */
const ENDING =
  /(?:관련|유관|유사|해당|기타|등|중|각|전공자?|학과|학부|계열|분야|이수자?|재학생|학생|희망자?|자|생|필수|지원|가능|대상|이내|만|도|명|과|부)$/;
/** Topic groups as whole items. "컴퓨터활용능력" and "디자인툴" are skills, not majors. */
const TOPIC_ITEMS: readonly (readonly [item: RegExp, group: string])[] = [
  [/^(?:컴퓨터|소프트웨어|SW|전산)(?:(?:정보)?(?:공학|과학|학))?$/i, "컴퓨터"],
  [/^[가-힣]{0,6}디자인학?$/, "디자인"],
];

function majorsNamed(text: string): readonly Major[] | null {
  if (isMajor(text)) return [text];
  const subject = SUBJECTS.get(text) ?? SUBJECTS.get(text.replace(/(전공자?|과|부)$/, ""));
  if (subject) return subject;
  const topic = TOPIC_ITEMS.find(([item]) => item.test(text))?.[1];
  const group = GROUPS.find(g =>
    g.byName
      ? [text, text.replace(/열$/, "")].includes(g.pattern.exec(text)?.[0] ?? "")
      : topic && g.pattern.test(topic),
  );
  return group ? group.majors() : null;
}

/** The majors one item of a list stands for: [] when it is only filler ("관련 전공", "1명"), null when it is not known. */
function readItem(item: string): readonly Major[] | null {
  for (let text = item; text; ) {
    const majors = majorsNamed(text);
    if (majors) return majors;
    const shorter = text.replace(ENDING, "");
    if (shorter === text) return null;
    text = shorter;
  }
  return [];
}

/** Seoul major names, longest first, so 컴퓨터소프트웨어학부 is taken out before a shorter name could match in it. */
const WHOLE_NAMES = [...(SEOUL_MAJORS as readonly Major[])]
  .sort((a, b) => b.length - a.length)
  .map(name => ({ name, pattern: new RegExp(`(^|[^가-힣A-Za-z])${name}`, "g") }));
/** Puts a space after each Seoul major name that starts a word or follows another: "독어독문학과국제학부". */
function separateNames(compact: string): string {
  let text = compact;
  for (let before = ""; before !== text; ) {
    before = text;
    for (const { name, pattern } of WHOLE_NAMES)
      text = text.replace(pattern, (_, lead: string) => `${lead} ${SEOUL_MAJORS.indexOf(name)} `);
  }
  return text.replace(/ (\d+) /g, (_, index: string) => ` ${SEOUL_MAJORS[Number(index)]} `);
}

type Reading = { majors: Set<Major>; isWhole: boolean };
/** Reads a list of majors, its parentheses included. isWhole: every item was understood. */
function readList(text: string): Reading {
  const majors = new Set<Major>();
  let isWhole = true;
  for (const item of separateNames(text).split(/[^가-힣A-Za-z]+|및|또는|혹은/)) {
    const read = readItem(item);
    if (read) for (const m of read) majors.add(m);
    else isWhole = false;
  }
  return { majors, isWhole };
}

const compactOf = (line: string): string => distributeGroupWord(line).replaceAll("：", ":");

/** One labelled entry: the text after its label and the lines below it, "전공 : 경영학부," and "컴퓨터소프트웨어학부". */
type Entry = string[];
function splitEntries(input: SourceLines): { own: Entry[]; selection: Entry[]; rest: string[] } {
  const own: Entry[] = [];
  const selection: Entry[] = [];
  const rest: string[] = [];
  for (const text of [input.practiceInfo, input.qualifications]) {
    let entry: Entry | null = null;
    for (const line of text.split("\n").map(compactOf)) {
      const entries = MAJOR_REQUIREMENT_LINE.test(line) ? own : SELECTION_LINE.test(line) ? selection : null;
      if (entries) entries.push((entry = [line.replace(/^[^:]*:/, "")]));
      else {
        if (LABELLED_LINE.test(line)) entry = null;
        if (line) (entry ?? rest).push(line);
      }
    }
  }
  return { own, selection, rest };
}

/**
 * Whether a line apart from the 전공 and 선발대상 entries may let more majors apply. It is not read further: any mention
 * of a major, or a permission that is not plainly about something else, is enough to leave the other majors open.
 */
function mayAllowMore(line: string): boolean {
  const rest = line.replace(OTHER_TERMS, "").replace(TEMPLATE_TERMS, "");
  return PERMITS.test(rest) || namesMajor(rest);
}
const namesMajor = (line: string): boolean =>
  MAJOR_WORD.test(line) || WHOLE_NAMES.some(({ name }) => line.includes(name));

const NOTHING = { required: [], preferred: [], related: [] };
type EntryReading = (PostingMajors & Pick<Reading, "isWhole">) | null;
/** A preference that names no major: "교직 이수자 우대", "관련 경험 우대". */
const PREFERS_NO_MAJOR = /경험|경력|이수|자격|능력|보유|소지|가능자|활용/;
/**
 * The text without the preferences in its parentheses. isWhole: there was nothing beside them, as in "(컴퓨터소프트웨어학부도
 * 지원 가능, 관련 경험 우대)", and they name no major that is not known.
 */
function withoutPreferences(line: string): { text: string; isWhole: boolean } {
  let isWhole = true;
  const text = line.replace(/\(([^)]*(?:우대|선호)[^)]*)\)?/g, (_, aside: string) => {
    const beside = aside.split(/[,;/]/).filter(clause => !PREFERENCE.test(clause));
    const isKnown = PREFERS_NO_MAJOR.test(aside) || readList(aside.replace(/우대|선호/g, "")).isWhole;
    if (beside.length || PERMITS.test(aside) || !isKnown) isWhole = false;
    return beside.length ? `(${beside.join(",")})` : "";
  });
  return { text, isWhole };
}

/** What a labelled entry says about who may apply; null when it says nothing that is understood. */
function readEntry(entries: readonly (readonly string[])[]): EntryReading {
  const first = entries.map(([line]) => line.replace(OTHER_TERMS, ""));
  const all = entries.flat();
  const outside = first.map(line => line.replace(/\([^)]*\)?/g, ""));
  // Preferences are read as for the classification: "전공 무관 [선호 학과] 경영학", "법행정계열 (행정학과 우대)".
  const { preferred } = expandMajorGroups(
    { practiceInfo: "", qualifications: first.map(line => `전공:${line}`).join("\n"), tasks: "" },
    { ...NOTHING, requirement: "any" },
  );
  if (
    outside.some(line => NO_RESTRICTION.test(line)) ||
    all.some(line => isOpenToOthers(line) || OPEN_TO_OTHERS.test(line))
  )
    return { ...NOTHING, requirement: "any", preferred, isWhole: true };
  if (outside.some(line => PREFERENCE.test(line)))
    return preferred.length ? { ...NOTHING, requirement: "unknown", preferred, isWhole: false } : null;

  const required = new Set<Major>();
  let isWhole = true;
  for (const lines of entries)
    lines.forEach((line, i) => {
      const plain = withoutPreferences(line.replace(OTHER_TERMS, "").replace(CLOSED_TO_OTHERS, ""));
      const reading = readList(plain.text);
      // A line below may be about something else, so its majors count only when it is nothing but a list.
      if (REVERSED.test(plain.text) || (i > 0 && !reading.isWhole)) isWhole = false;
      else {
        for (const m of reading.majors) required.add(m);
        isWhole &&= reading.isWhole && plain.isWhole;
      }
    });
  if (!required.size) return null;
  const others = preferred.filter(m => !required.has(m as Major));
  return {
    ...NOTHING,
    requirement: "listed",
    required: [...required],
    preferred: others,
    // A preference for a major outside the list shows that the list is not the whole of it.
    isWhole: isWhole && !others.length,
  };
}

/**
 * The majors of the 전공: line, or of 선발대상: when there is no such line. Null when they do not settle it.
 * isPartial: the posting may take majors that are not in the list, because an item was not understood, or the other of
 * the two lines or any other line may say more. Then a major that is not listed is not called another major's.
 */
export function majorsFromText(input: SourceLines): TextMajors | null {
  const { own, selection, rest } = splitEntries(input);
  const hasOwnLine = own.some(lines => /[가-힣A-Za-z]{2}/.test(lines.join("")));
  const selected = readEntry(selection);
  const reading = hasOwnLine ? readEntry(own) : selected;
  if (!reading) return null;
  const { isWhole, ...majors } = reading;
  const says = selection.flat().join("");
  const selectionAgrees =
    !hasOwnLine ||
    !says ||
    /^자격사항(?:참고|참조)$/.test(says) ||
    (selected?.requirement === "listed" &&
      selected.isWhole &&
      selected.required.every(m => majors.required.includes(m)));
  const allowsMore =
    rest.some(mayAllowMore) ||
    input.tasks
      .split("\n")
      .map(compactOf)
      .some(line => PERMITS.test(line) && namesMajor(line));
  return { ...majors, isPartial: majors.requirement === "listed" && !(isWhole && selectionAgrees && !allowsMore) };
}

/** The posting with textMajors when nothing better says who may apply. */
export function withTextMajors(posting: Posting): Posting {
  if (posting.classification?.majors && !posting.classificationStale) return posting;
  const textMajors = majorsFromText(posting);
  return textMajors ? { ...posting, textMajors } : posting;
}
