// The posting list the browser syncs leaves out what only the detail and comparison screens show: HY-WEP's source
// texts, the attachment, the selection events (interview notes can name a person or a phone number) and the
// classification evidence quotes. They were about two thirds of the list (2026-11-25: 1.29 MB of 2.06 MB for 417
// postings). Those screens fetch one posting from /api/postings/[id]; search over the texts runs on the server
// (/api/postings/search).
import { mayHoldContact, stripOutboundContacts } from "./contact-info";
import { MAJOR_REQUIREMENTS, MAX_SEARCH_QUERY_CHARS, recruitScopeOf, type Posting, type TextMajors } from "./domain";
import { isMajor } from "./majors";

export { MAX_SEARCH_QUERY_CHARS };

/** Shown in the list in place of a text that may still hold a contact detail. */
export const HIDDEN_LIST_TEXT = "원문 확인 필요";

/**
 * A text for the list. Companies type freely into HY-WEP, so any of them can hold a contact detail: it is taken out,
 * and a text that may still hold one is left to the detail.
 */
function listText(text: string): string {
  const clean = stripOutboundContacts(text);
  return mayHoldContact(clean) ? HIDDEN_LIST_TEXT : clean;
}

/** The classification without its quotes; the summary was written by the model from the source text. */
function listClassification(classification: Posting["classification"]): Posting["classification"] {
  if (!classification) return null;
  const { primaryRole, secondaryRoles, summary, needsReview, majors } = classification;
  return {
    primaryRole,
    secondaryRoles,
    summary: listText(summary),
    evidence: [],
    needsReview,
    ...(majors && { majors }),
  };
}

/** Only names of the major list, whatever the reply held. */
function knownMajors(majors: TextMajors): TextMajors {
  const names = (list: unknown): string[] => (Array.isArray(list) ? list.filter(isMajor) : []);
  const required = names(majors.required);
  return {
    requirement: MAJOR_REQUIREMENTS.find(r => r === majors.requirement) ?? "unknown",
    required,
    preferred: names(majors.preferred),
    related: names(majors.related),
    // A name that was dropped, or a list without any, leaves open who else may apply.
    isPartial:
      majors.isPartial !== false ||
      (majors.requirement === "listed" && (!required.length || required.length !== majors.required.length)),
  };
}

/**
 * The list copy of a posting: everything the list, filters, cards and planner use, without the long texts. Fields are
 * named one by one, so a new one stays on the server until it is added here; every text a company or the model wrote
 * goes through listText (tests/posting-body.test.ts checks them all).
 */
export function toListPosting(posting: Posting): Posting {
  const { stipend, deadline } = posting;
  return {
    id: posting.id,
    sourceId: posting.sourceId,
    sourceUrl: posting.sourceUrl,
    company: listText(posting.company),
    department: listText(posting.department),
    title: listText(posting.title),
    term: listText(posting.term),
    location: listText(posting.location),
    period: listText(posting.period),
    headcount: posting.headcount,
    applicants: posting.applicants,
    programType: listText(posting.programType),
    majors: listText(posting.majors),
    stipend: { amount: stipend.amount, unit: stipend.unit, raw: listText(stipend.raw) },
    deadline: { raw: listText(deadline.raw), at: deadline.at, date: deadline.date, precision: deadline.precision },
    recruitment: posting.recruitment,
    practiceInfo: "",
    qualifications: "",
    tasks: "",
    benefits: "",
    events: [],
    firstSeenAt: posting.firstSeenAt,
    updatedAt: posting.updatedAt,
    lastCheckedAt: posting.lastCheckedAt,
    ...(posting.changedAt !== undefined && { changedAt: posting.changedAt }),
    classification: listClassification(posting.classification),
    classificationSource: posting.classificationSource,
    classificationStale: posting.classificationStale,
    ...(posting.textMajors && { textMajors: knownMajors(posting.textMajors) }),
    recruitScope: recruitScopeOf(posting),
    bodyOmitted: true,
  };
}

/** Which texts of a list copy are hidden, for scripts/check-outbound.ts. */
export function hiddenListTexts(list: Posting): string[] {
  const { stipend, deadline, classification, ...rest } = list;
  const texts = { ...rest, stipend: stipend.raw, deadline: deadline.raw, summary: classification?.summary };
  return Object.entries(texts).flatMap(([key, text]) => (text === HIDDEN_LIST_TEXT ? [key] : []));
}
