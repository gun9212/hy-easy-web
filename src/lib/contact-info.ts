// Apart from normalize.ts (which needs node:crypto) so the admin editor can use it in the browser.
// The part before the sign is at most 64 characters, which also keeps long dashed lines from being slow to scan.
const EMAIL_CONTACT = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SEPARATED_PHONE_CONTACT =
  /(?<!\d)(?:\+?82[-\s.]?0?(?:1[016789]|2|[3-6]\d|70|50\d|80)[-\s.]|\(0\d{1,2}\)\s*|0(?:1[016789]|2|[3-6]\d|70|50\d|80)[-\s.])\d{3,4}[-\s.]\d{4}(?!\d)/g;
const COMPACT_MOBILE_CONTACT = /(?<!\d)01[016789]\d{7,8}(?!\d)/g;
const REPRESENTATIVE_PHONE_CONTACT = /(?<!\d)1(?:5|6|8)\d{2}-\d{4}(?!\d)/g;
export const CONTACT_REDACTED = "[연락처 제외]";

/**
 * Removes display-only recruiter/staff contact details (emails and Korean phone numbers) before text is sent to the
 * external AI classifier, while leaving dates, stipends, and ordinary posting text byte-for-byte unchanged.
 */
export function stripContactInfo(text: string): string {
  return text
    .replace(EMAIL_CONTACT, CONTACT_REDACTED)
    .replace(SEPARATED_PHONE_CONTACT, CONTACT_REDACTED)
    .replace(COMPACT_MOBILE_CONTACT, CONTACT_REDACTED)
    .replace(REPRESENTATIVE_PHONE_CONTACT, CONTACT_REDACTED);
}

// ---- Outbound text (what leaves for the AI model) ----
// Stricter than stripContactInfo, which also feeds the classification hash: a new rule there would mark postings as
// changed. Text from PDFs breaks numbers and addresses with spaces, line breaks and brackets.
const GAP = String.raw`[\s().\-\u2010-\u2015\u2212/·]{0,3}`;
const LOOSE_EMAIL =
  /[A-Za-z0-9._%+-]{1,64}\s*(?:@|＠|\(at\)|\[at\]|골뱅이)\s*(?:[A-Za-z0-9-]+\s*(?:\.|\(dot\)|\[dot\])\s*){1,4}(?:com|net|org|edu|gov|info|biz|kr|io|ai|dev|app|co|me)(?![A-Za-z0-9])/gi;
const AREA = String.raw`(?:1[016789]|2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|70|50\d?|80)`;
const LOOSE_PHONE = new RegExp(String.raw`(?<!\d)(?:\+?82${GAP}0?|0)${AREA}${GAP}\d{3,4}${GAP}\d{4}(?!\d)`, "g");
/** "담당자: 홍길동 대리": the name after the label, up to the next separator. */
const CONTACT_PERSON =
  /((?:채용|인사|실습|교육)?\s?담당자(?:명|\s?성함)?\s*[:：]\s*)(?=\S)(?:\[연락처 제외\]|[^\n/|,·;([]){1,30}/g;
const CHAT_CONTACT = /(?:https?:\/\/)?open\.kakao\.com\/\S*|카카오톡?\s?(?:ID|아이디)\s*[:：]?\s*[A-Za-z0-9._-]+/gi;
const CONTACT_HOST = String.raw`(?:wa\.me|wa\.link|(?:[a-z]+\.)?whatsapp\.com|t\.me|telegram\.me|(?:[a-z]+\.)?line\.me|pf\.kakao\.com|viber\.com|signal\.me)`;
const URL_CHARS = String.raw`[\w.~/?=&%#:+@,;!*'()-]`;
/** Links that open a call or a chat: wa.me/12025550100, tel:0221234567. The whole link goes, whatever is in it. */
const CONTACT_LINK = new RegExp(
  String.raw`(?:https?://)?(?<![\w.-])(?:www\.)?${CONTACT_HOST}(?::\d+)?[/?#]${URL_CHARS}*|(?<![\w])(?:(?:tel|sms|callto|facetime):(?=[+\d(%])|(?:whatsapp|viber|tg|sgnl)://)${URL_CHARS}*`,
  "gi",
);
/**
 * "(@company_official)": a social account. Text right before the sign ("hr.kim @internal") may be the first half of an
 * address, even on the line above (PDF text wraps anywhere), so that is left for mayHoldContact to hold.
 */
const SOCIAL_HANDLE = /(?<=(?:^|[([{,:：/가-힣])\s*)[@＠][A-Za-z0-9_][A-Za-z0-9_.]{1,29}(?![A-Za-z0-9_.@＠])/g;

// Numbers read digit by digit, so a break anywhere ("02-00 00-0000", "01 0-0000-0000") does not hide one.
const DIGIT_GAP = /^[\s().\-\u2010-\u2015\u2212/·•_*\u200b\u2060]{0,4}(?=\d)/;
/**
 * Wider, to hold a posting rather than to remove text: any sign, but a comma not before a thousands group ("100,000"),
 * and a colon or tilde only before a whole group ("010:1234:5678"), as they also stand in times and ranges.
 */
const WIDE_DIGIT_GAP =
  /^(?:[^\dA-Za-z가-힣~∼〜:,]{0,4}(?=\d)|\s?,\s?(?=\d)(?!\d{3}(?!\d))|\s?[:~∼〜]\s?(?=\d{3,4}(?!\d)))/;
const NUMBER_START = /(?<!\d)(?:\+\s?[1-9]|82|[01])/g;
const DOMESTIC = /^0(?:1[016789]\d{7,8}|2\d{7,8}|[3-6][1-5]\d{7,8}|70\d{7,8}|80\d{7,8}|50\d{8,9})$/;
/** 1588-0000 and the like. */
const REPRESENTATIVE =
  /^1(?:5(?:22|33|44|55|66|77|88|99)|6(?:00|11|22|33|44|55|61|66|68|70|77|88|99)|8(?:00|11|33|44|55|66|77|99))\d{4}$/;
/** After a "+": country code and number (E.164 allows 15 digits in all). */
const INTERNATIONAL = /^[1-9]\d{7,14}$/;
const MAX_PHONE_DIGITS = 15;
const MONTH = "(?:0?[1-9]|1[0-2])";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const YEAR = "(?:19|20)\\d{2}";
/** Digit groups that read as dates from end to end: "02.28 2026.03", "01 06 2027 02 28". */
const DATE_GROUPS = new RegExp(`^(?:(?:${YEAR} ${MONTH} ${DAY}|${YEAR} ${MONTH}|${YEAR}|${MONTH} ${DAY})(?: |$))+$`);
/** The start of a date just before a number, so "2026.02.03 1234 5678" is not read from its month. */
const DATE_BEFORE = /(?:^|\D)(?:19|20)?\d{2}\s?[./-]\s?(?:\d{1,2}\s?[./-]\s?)?$/;

/** "02) 2027.02.27": a numbered line that opens with a date. */
const NUMBERED_DATE = /^0\d[).]\s{0,2}(?:19|20)\d{2}[./-]\s?(?:0?[1-9]|1[0-2])[./-]/;

/** Whether digits read in these groups are a phone number and not dates. */
function isPhone(digits: string, groups: string, hasPlus: boolean): boolean {
  if (DATE_GROUPS.test(groups)) return false;
  const local = digits.startsWith("82") ? `0${digits.slice(2).replace(/^0/, "")}` : digits;
  if (DOMESTIC.test(local) || REPRESENTATIVE.test(digits)) return true;
  // "+3 2026.12.31" is a bonus point and a date.
  return hasPlus && INTERNATIONAL.test(digits) && !DATE_GROUPS.test(groups.replace(/^\d+ /, ""));
}

/** Where the phone number starting at `start` ends, or null if there is none. */
function phoneEnd(text: string, start: number, gap: RegExp): number | null {
  if (NUMBERED_DATE.test(text.slice(start, start + 16))) return null;
  const hasPlus = text[start] === "+";
  let at = hasPlus ? start + 1 : start;
  while (/\s/.test(text[at] ?? "")) at += 1;
  let digits = "";
  let groups = "";
  let end: number | null = null;
  while (digits.length < MAX_PHONE_DIGITS && /\d/.test(text[at] ?? "")) {
    digits += text[at];
    groups += text[at];
    at += 1;
    if (/\d/.test(text[at] ?? "")) continue;
    if (isPhone(digits, groups, hasPlus)) end = at;
    const between = gap.exec(text.slice(at, at + 5));
    if (!between) break;
    at += between[0].length;
    groups += " ";
  }
  return end;
}

function stripNumbers(text: string, gap: RegExp): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(NUMBER_START)) {
    if (match.index < last || DATE_BEFORE.test(text.slice(Math.max(last, match.index - 12), match.index))) continue;
    const end = phoneEnd(text, match.index, gap);
    if (end === null) continue;
    // "+10000000원" is a raise, not a country code. Written as one number: "+1 202 555 0100" is never an amount.
    if (/^\+\s?\d+$/.test(text.slice(match.index, end)) && AMOUNT.test(text.slice(end))) continue;
    out += text.slice(last, match.index) + CONTACT_REDACTED;
    last = end;
  }
  return out + text.slice(last);
}

/** Contact details in any spelling we know, removed from text that is about to leave for the AI model. */
export function stripOutboundContacts(text: string): string {
  return keepingPostingIds(stripContactInfo(text), stripLooseContacts);
}

function stripLooseContacts(text: string): string {
  const known = text
    .replace(LOOSE_EMAIL, CONTACT_REDACTED)
    .replace(LOOSE_PHONE, CONTACT_REDACTED)
    .replace(CHAT_CONTACT, CONTACT_REDACTED)
    .replace(CONTACT_LINK, CONTACT_REDACTED)
    .replace(SOCIAL_HANDLE, CONTACT_REDACTED)
    .replace(CONTACT_PERSON, `$1${CONTACT_REDACTED}`);
  return stripMarkedLocal(stripNumbers(known, DIGIT_GAP));
}

/** A mark or word that means a phone number follows. Single letters only as labels: "T. ", "F) ". */
const PHONE_MARK =
  "(?:☎|☏|✆|📞|📱|📠|전화(?:번호)?|유선|무선|팩스|연락처|휴대폰|핸드폰|대표번호|직통|콜센터|" +
  "(?<![A-Za-z])(?:fax|tel|phone|mobile|cell|h\\.?p)(?![A-Za-z])|(?<![A-Za-z])[tfmph]\\s?[.:)])";
/**
 * "2400-3000만원", "100-2000명": an amount, not a number to call. Kept narrow, because ordinary words start like units:
 * "234-5678만 이용" (only), "5678 회사", "5678 원서 접수". So 만 needs its 원, and a unit must end there.
 */
const AMOUNT =
  /^(?:\s?(?:백만|천만|만|천|억)\s?원|원|명|시간|%|퍼센트)(?:(?![가-힣])|(?=이상|이하|내외|정도|까지|규모))/;
/** "☎ 234-5678": a number without its area code, after a mark. */
const MARKED_LOCAL = new RegExp(
  `(${PHONE_MARK}[^\\dA-Za-z가-힣]{0,4})(\\d{3,4})(\\)?[\\s.\\-\\u2010-\\u2015·]{0,3})(\\d{4})(?!\\d)`,
  "gi",
);
const YEAR_ONLY = /^(?:19|20)\d{2}$/;
const MONTH_DAY = /^(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;

/** After a mark only an amount or a date written as one number ("전화 20261222까지") is left. */
function stripMarkedLocal(text: string): string {
  return text.replace(
    MARKED_LOCAL,
    (all: string, mark: string, first: string, gap: string, last: string, at: number) => {
      const isDate = gap === "" && YEAR_ONLY.test(first) && MONTH_DAY.test(last);
      return isDate || AMOUNT.test(text.slice(at + all.length)) ? all : mark + CONTACT_REDACTED;
    },
  );
}

// ---- Numbers nobody can explain ----
// Phone numbers are spelled in endless ways, and so are the words around them. So this does not look for them: any
// number of seven digits or more, in whatever groups, counts as a contact unless it reads as one of the things below.
const MIN_PHONE_DIGITS = 7;
/** Digits with signs between them, or "2345국의 6789". */
const LONG_NUMBER = /\d+(?:(?:[^\dA-Za-z가-힣]{1,4}|\s?(?:국의|국|의|에)\s?)\d+)*/g;
/** Stands in for an explained number. A Hangul letter, so the numbers on its two sides are not read as one. */
const EXPLAINED = "가";
const DATE_SIGN = String.raw`\s?[./-]\s?`;
const COMPACT_DATE = String.raw`${YEAR}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])`;
const WEB_ADDRESS = /https?:\/\/[\w.~/?=&%#:+-]+/gi;
/** Inside a longer name too ("contactPhone", "officeTel"), but not hotel, hostel, intel or php. */
const CONTACT_NAME = "(?:phone|(?<!o|os|in)tel|mobile|cell|fax|(?<!p)hp|sms|call|contact|whatsapp|msisdn)";
/** "telNo", "phone_number", "contact-us" */
const NUMBER_WORD = "(?:[_-]?(?:no|num|number|us))?";
/** Seven digits or more with signs between them. */
const LONG_VALUE = String.raw`\d(?:[^\dA-Za-z가-힣&=]{0,3}\d){6,}`;
const HAS_LONG_VALUE = new RegExp(LONG_VALUE);
/** "contactPhone=...", "tel_no=...": the name says what the number is, even one that reads as a date. */
const CONTACT_FIELD = new RegExp(String.raw`${CONTACT_NAME}[\w-]{0,12}\s?=["'\s]{0,2}[+(]{0,2}${LONG_VALUE}`, "i");
/** "/officeTel-23456789", "/mobile/23456789" */
const NAME_THEN_NUMBER = new RegExp(String.raw`${CONTACT_NAME}${NUMBER_WORD}[/_:-]?[+(]{0,2}${LONG_VALUE}`, "i");
/** In a path, every long number after one of these is a contact: "/sms/v2/send/...". */
const CONTACT_SECTION = new RegExp(String.raw`(?!mobile)${CONTACT_NAME}${NUMBER_WORD}[/_-]`, "i");
/** "/mobile/send/...": a contact as well, but for the id of a posting ("/mobile/v2/jobs/..."). */
const MOBILE_SECTION = new RegExp(String.raw`(?<![a-z])mobile${NUMBER_WORD}[/_-]`, "i");
/** The part of a path that lists postings or pages; the number right after it is an id. */
const POSTING_SECTION =
  "/(?:jobs?|positions?|openings?|postings?|recruits?|recruitments?|careers?|notices?|articles?|boards?|views?|details?)/";
const POSTING_ID_PART = new RegExp(String.raw`${POSTING_SECTION}\d+(?![^/?#&])`, "gi");
const CHAT_OR_PLUS = new RegExp(String.raw`\+\s?\d{7}|(?<![\w.-])${CONTACT_HOST}[/?#]`, "i");
/** Parameters that name a posting or a page: postingId, rec_idx, articleNo, date. */
const ID_NAME = /(?:id|no|seq|idx|srl|sn|code|key|date|page)$|^utm_/i;

/** Percent signs read as what they stand for; twice, for an address carried inside another one. */
function decoded(text: string): string {
  const once = (t: string) =>
    t.replace(/(?:%[0-9a-f]{2})+/gi, part => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  return once(once(text));
}

function isContactPath(address: string): boolean {
  const path = address.replace(/^https?:\/\/[^/]*/i, "");
  const section = path.search(CONTACT_SECTION);
  if (section >= 0 && HAS_LONG_VALUE.test(path.slice(section))) return true;
  const mobile = path.search(MOBILE_SECTION);
  return mobile >= 0 && HAS_LONG_VALUE.test(path.slice(mobile).replace(POSTING_ID_PART, "/id"));
}

/**
 * The number in a job link is an id, unless the link is a way to reach someone. A long number in the path passes
 * without a contact word before it; one in a parameter passes only if the parameter is named like an id.
 */
function isContactAddress(address: string): boolean {
  const plain = decoded(address);
  if (CONTACT_FIELD.test(plain) || NAME_THEN_NUMBER.test(plain) || CHAT_OR_PLUS.test(plain)) return true;
  const [target, ...parameters] = plain.split(/[?&#;]/);
  if (isContactPath(target)) return true;
  return parameters.some(part => {
    // Without a name ("?/jobs/1", "#/jobs/1") it is a path. So is "u=https://...", whose parameters are among these.
    const [name, value] = part.includes("=") ? [part.split("=", 1)[0], part.slice(part.indexOf("=") + 1)] : ["", part];
    if (isContactPath(value)) return true;
    return name !== "" && !/^https?:/i.test(value) && HAS_LONG_VALUE.test(value) && !ID_NAME.test(name);
  });
}

/**
 * "공고 https://www.example.org/jobs/0212345678": a line that ends with a posting's link, whose id may have the shape of a
 * phone number. Nothing may follow it, not even a number on the next line.
 */
const POSTING_LINK_LINE = new RegExp(
  String.raw`^([^\n]*https?://(?:[\w-]+\.)+[a-z]{2,}(?::\d{1,5})?(?:/[a-z][a-z_-]*|/v\d{1,2})*${POSTING_SECTION})(\d{7,})(?=/?[.)\]]{0,2}[ \t]*$)(?![^\dA-Za-z가-힣]*\d)`,
  "gim",
);
const CONTACT_WORD = new RegExp(
  `${PHONE_MARK}|${CONTACT_NAME}|연락|문의|담당|통화|회신|상담|문자|번호로|휴대|카톡|카카오|톡방`,
  "i",
);
/** Stand-ins for such ids: private characters that no font or PDF uses. */
const ID_MARK = 0xf0000;
const ID_MARKS = /[\u{f0000}-\u{ffffd}]/gu;

/** Runs a filter with those ids out of sight; everything else in the text, the rest of the link too, goes through it. */
function keepingPostingIds(text: string, filter: (text: string) => string): string {
  if (text.search(ID_MARKS) >= 0) return filter(text);
  const ids: string[] = [];
  const hidden = text.replace(POSTING_LINK_LINE, (line: string, before: string, id: string) => {
    // With a short id in its place, the line must have nothing else that is taken out: no chat link, no number.
    const plain = `${before}1`;
    const isPlain = !CONTACT_WORD.test(before) && stripLooseContacts(plain) === plain;
    return isPlain ? before + String.fromCodePoint(ID_MARK + ids.push(id) - 1) : line;
  });
  return filter(hidden).replace(ID_MARKS, mark => ids[(mark.codePointAt(0) ?? ID_MARK) - ID_MARK]);
}

const ORDINARY_NUMBERS = [
  // 20270102-20270227
  String.raw`(?<!\d)${COMPACT_DATE}\s?[-\u2010-\u2015~∼〜]\s?${COMPACT_DATE}(?!\d)`,
  // 2027.01.02, 2027 01 02, 2027.01
  String.raw`(?<!\d)${YEAR}(?:${DATE_SIGN}| )${MONTH}(?:(?:${DATE_SIGN}| )${DAY})?(?!\d)`,
  // 27.01.02 and 1.2, but no part of "23-10-12-34", "2.22.1234" or "2406. 12. 24"
  String.raw`(?<!\d|\d[./-]|\d{2}[./-]\s)(?:\d{2}[./-]\s?)?${MONTH}[./-]\s?${DAY}(?![./-]?\d|[./-]\s\d{2}(?!\d))`,
  // 26.12.~27.02.
  String.raw`(?<!\d|\d[./-])\d{2}\.\s?${MONTH}\.?\s?[~∼〜]\s?\d{2}\.\s?${MONTH}(?![./-]?\d)`,
  // 09:00, 09:00:30
  String.raw`(?<!\d|\d:)(?:[01]?\d|2[0-4])\s?:\s?[0-5]\d(?::[0-5]\d)?(?!:?\d)`,
  // 1,620,000
  String.raw`(?<![\d,.])\d{1,3}(?:,\d{3})+(?![\d,])`,
  // 2400-3000만원
  String.raw`(?<!\d)\d+(?:\s?[-~∼〜]\s?\d+)?(?=${AMOUNT.source.slice(1)})`,
  // 2100000 원, but not the end of "2345 67890 원"
  String.raw`(?<!\d|\d[^\dA-Za-z가-힣]{1,3})[1-9]\d{4,}\s원(?![가-힣])`,
  // 302호, 6개월
  String.raw`(?<!\d)\d{1,3}(?:호|층|개월|주|일|회|건|개)(?![가-힣])`,
  // A business registration number, also with the spaces a PDF puts in.
  String.raw`(?<!\d)\d{3}(?:\s?[-\u2010-\u2015]\s?| )\d{2}(?:\s?[-\u2010-\u2015]\s?| )\d{5}(?!\d)`,
].map(source => new RegExp(source, "g"));
/** Two groups of four that can be a local number as well: 2026-2027, 2026-1222, 0900-1800, 09 00 18 00. */
const FOUR_AND_FOUR =
  /(?<!\d|\d{2}[^\dA-Za-z가-힣]{1,3})(\d{2} ?\d{2})(\s?[\s.\-\u2010-\u2015/~∼〜]\s?|)(\d{2} ?\d{2})(?![\s.\-\u2010-\u2015]{0,3}\d)/g;
const HOUR_MINUTE = /^(?:[01]\d|2[0-4]) ?[0-5][05]$/;
const HOURS_BEFORE = /(?:시간|시각|근무)(?:은|는)?[^\dA-Za-z가-힣]{0,4}$/;
/** "월~금", "평일", "주 5일" (its "5일" is already explained). */
const DAYS_BEFORE = new RegExp(
  String.raw`(?:평일|주말|매일|[월화수목금토일](?:요일)?\s?[-~∼〜]\s?[월화수목금토일](?:요일)?|(?<![가-힣])주\s?${EXPLAINED})[^\dA-Za-z가-힣]{0,4}$`,
);
const CONTACT_BEFORE = new RegExp(
  String.raw`(?:(?:${PHONE_MARK}|문의|내선)[^\d]{0,12}|(?:사무실|대표|담당자?|연락|[가-힣](?:팀|부서|센터))[^\dA-Za-z가-힣]{0,4})(?:\d[^\dA-Za-z가-힣]{1,3})?$`,
  "i",
);
const CONTACT_AFTER = /^\s?(?:번\s?)?(?:으로|로)?\s?(?:연락|문의|전화|통화|회신)/;

/** Whether two groups of four are years, a date or working hours, and nothing around them speaks of a contact. */
function isYearsOrHours(first: string, gap: string, last: string, before: string, after: string): boolean {
  if (CONTACT_AFTER.test(after)) return false;
  const isHours = HOUR_MINUTE.test(first) && HOUR_MINUTE.test(last);
  if (isHours && (HOURS_BEFORE.test(before) || /^\s?근무/.test(after))) return true;
  if (isHours && DAYS_BEFORE.test(before) && !CONTACT_BEFORE.test(before)) return true;
  if (!YEAR_ONLY.test(first)) return false;
  // "문의 기간 20261222까지" is a date all the same.
  if (gap === "") return MONTH_DAY.test(last);
  return (YEAR_ONLY.test(last) || MONTH_DAY.test(last)) && !CONTACT_BEFORE.test(before);
}

function hasUnexplainedNumber(text: string): boolean {
  const spaced = text.replace(/\s+/g, " ");
  if (CONTACT_FIELD.test(decoded(spaced))) return true;
  if ((spaced.match(WEB_ADDRESS) ?? []).some(isContactAddress)) return true;
  const oneLine = spaced.replace(WEB_ADDRESS, EXPLAINED);
  const known = ORDINARY_NUMBERS.reduce((rest, ordinary) => rest.replace(ordinary, EXPLAINED), oneLine);
  const unknown = known.replace(FOUR_AND_FOUR, (all: string, first: string, gap: string, last: string, at: number) =>
    isYearsOrHours(first, gap, last, known.slice(Math.max(0, at - 24), at), known.slice(at + all.length))
      ? EXPLAINED
      : all,
  );
  return [...unknown.matchAll(LONG_NUMBER)].some(([number]) => {
    const groups = number.replace(/\D+/g, " ");
    if (groups.replaceAll(" ", "").length < MIN_PHONE_DIGITS) return false;
    // "02.28 2026", "05 06 07 08"; two groups of four were judged above.
    return !DATE_GROUPS.test(groups) || /\d{4} \d{4}/.test(groups);
  });
}

/** Seven or more digits written out in Korean: "공이 이이이이 일이삼사". */
const KOREAN_DIGITS = /(?:[공영일이삼사오육칠팔구][\s\-.]{0,2}){7,}/;
/** Whether text that went through stripOutboundContacts may still hold a contact detail. When unsure, it says yes. */
export function mayHoldContact(text: string): boolean {
  // Full-width digits and signs (０１０, ＠) read as their plain forms.
  const plain = text.normalize("NFKC");
  if (/@|골뱅이|\(at\)|\[at\]|공\s*[일1]\s*공/i.test(plain)) return true;
  if (KOREAN_DIGITS.test(plain) || hasUnexplainedNumber(plain)) return true;
  if (keepingPostingIds(plain, hidden => stripNumbers(hidden, WIDE_DIGIT_GAP)) !== plain) return true;
  return stripOutboundContacts(plain) !== plain;
}
