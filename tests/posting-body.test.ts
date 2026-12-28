import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterPostings, type Posting } from "../src/lib/domain";
import { modelPayload } from "../src/lib/classifier";
import { classificationInput } from "../src/lib/normalize";
import { hiddenListTexts, toListPosting } from "../src/lib/posting-body";
import { pickCachedPosting } from "../src/lib/posting-cache-fields";
import { buildSync } from "../src/lib/posting-sync";
import { samplePostings } from "../src/lib/sample";

const withAttachment: Posting = {
  ...samplePostings[0],
  attachment: {
    fileName: "plan.pdf",
    fileHash: "abc",
    pages: 3,
    text: "첨부에만 있는 쿠버네티스 업무",
    truncated: false,
    extractedAt: "2026-11-24T00:00:00Z",
  },
};

describe("list copies for the browser sync", () => {
  it("leaves out source texts, attachment text and evidence quotes, and marks the copy", () => {
    const list = toListPosting(withAttachment);
    assert.equal(list.bodyOmitted, true);
    for (const field of ["practiceInfo", "qualifications", "tasks", "benefits"] as const) assert.equal(list[field], "");
    assert.equal("attachment" in list, false);
    assert.deepEqual(list.classification?.evidence, []);
    // What the list, cards, filters and planner use stays.
    assert.equal(list.title, withAttachment.title);
    assert.equal(list.classification?.summary, withAttachment.classification?.summary);
    assert.deepEqual(list.events, []);
    assert.deepEqual(list.deadline, withAttachment.deadline);
  });

  it("keeps who the openings are for, read from the qualifications it empties", () => {
    const list = toListPosting({ ...withAttachment, qualifications: "*인원 : 2명 (타대학 포함)" });
    assert.equal(list.qualifications, "");
    assert.equal(list.recruitScope, "others");
    assert.equal(toListPosting({ ...withAttachment, qualifications: "*인원: 1명" }).recruitScope, null);
  });

  it("keeps only known majors of those read from the text", () => {
    const strange = { requirement: "x", required: ["경영학부", "staff@example.org"], preferred: "a", related: [1] };
    const list = toListPosting({ ...withAttachment, textMajors: strange as unknown as Posting["textMajors"] });
    const known = { requirement: "unknown", required: ["경영학부"], preferred: [], related: [], isPartial: true };
    assert.deepEqual(list.textMajors, known);
    // A list whose names were all dropped must not read as "no major may apply".
    const dropped = { requirement: "listed", required: ["없는학과"], preferred: [], related: [], isPartial: false };
    const cut = toListPosting({ ...withAttachment, textMajors: dropped as Posting["textMajors"] });
    assert.equal(cut.textMajors?.isPartial, true);
  });

  it("does not change the full posting it was given", () => {
    const before = structuredClone(withAttachment);
    toListPosting(withAttachment);
    assert.deepEqual(withAttachment, before);
  });

  it("sync replies carry list copies only, for full and incremental replies", () => {
    const full = buildSync([withAttachment, ...samplePostings.slice(1)], null);
    assert.equal(full.postings.length, samplePostings.length);
    assert.ok(full.postings.every(p => p.bodyOmitted && p.tasks === "" && p.qualifications === ""));
    const changed = buildSync([{ ...withAttachment, changedAt: "2030-01-01T00:00:00Z" }], "2029-12-31T00:00:00Z");
    assert.equal(changed.postings.length, 1);
    assert.equal("attachment" in changed.postings[0], false);
  });
});

describe("search over list copies", () => {
  const list = samplePostings.map(toListPosting);
  const target = list.find(p => p.id === withAttachment.id)!;

  it("still matches company and title in the browser", () => {
    const ids = filterPostings(list, { q: target.company }, []).map(p => p.id);
    assert.ok(ids.includes(target.id));
  });

  it("matches body-only words through the server's ids and not without them", () => {
    const word = "쿠버네티스";
    assert.equal(filterPostings(list, { q: word }, []).length, 0);
    const ids = filterPostings(list, { q: word }, [], null, new Set([target.id])).map(p => p.id);
    assert.deepEqual(ids, [target.id]);
  });

  it("gives the same result as the full-text search when the server ids come from the full postings", () => {
    const fullPostings = [withAttachment, ...samplePostings.slice(1)];
    for (const q of ["쿠버네티스", "인턴", `${target.company} 쿠버네티스`, samplePostings[1].tasks.slice(0, 6)]) {
      const expected = filterPostings(fullPostings, { q }, []).map(p => p.id);
      const serverIds = new Set(expected);
      const actual = filterPostings(fullPostings.map(toListPosting), { q }, [], null, serverIds).map(p => p.id);
      assert.deepEqual(actual, expected, q);
    }
  });
});

describe("POST /api/postings/search", () => {
  it("rejects cross-origin requests before reading the session", async () => {
    const { POST } = await import("../src/app/api/postings/search/route");
    const response = await POST(
      new Request("https://example.com/api/postings/search", {
        method: "POST",
        headers: { origin: "https://attacker.invalid", "content-type": "application/json" },
        body: JSON.stringify({ q: "인턴" }),
      }),
    );
    assert.equal(response.status, 403);
  });
});

describe("contact details in the short texts of a list copy", () => {
  it("takes them out of the majors, pay and deadline, and leaves an unsure text to the detail", () => {
    const contact = "staff@example.org";
    const posting: Posting = {
      ...withAttachment,
      majors: `전공 무관, 문의 ${contact}`,
      stipend: { amount: null, unit: "unknown", raw: `협의 (02-00 00-0000)` },
      deadline: { ...withAttachment.deadline, raw: "별도 공지 staff@internal" },
    };
    const list = toListPosting(posting);
    assert.equal(list.majors, "전공 무관, 문의 [연락처 제외]");
    assert.equal(list.stipend.raw.includes("0000"), false);
    assert.equal(list.deadline.raw, "원문 확인 필요");
    assert.equal(list.deadline.at, withAttachment.deadline.at);
    for (const p of samplePostings) {
      const { title, period, majors, stipend, deadline } = toListPosting(p);
      assert.deepEqual(
        { title, period, majors, stipend, deadline },
        { title: p.title, period: p.period, majors: p.majors, stipend: p.stipend, deadline: p.deadline },
      );
    }
  });
});

describe("hidden list texts, as scripts/check-outbound.ts counts them", () => {
  it("counts a summary on its own, apart from the AI input", () => {
    const classification = { ...withAttachment.classification!, summary: "인사팀 2345 6789로 연락 바랍니다" };
    const posting: Posting = { ...withAttachment, classification };
    assert.deepEqual(hiddenListTexts(toListPosting(posting)), ["summary"]);
    assert.doesNotThrow(() => modelPayload("anthropic", classificationInput(posting)));
    assert.deepEqual(hiddenListTexts(toListPosting(withAttachment)), []);
  });
});

describe("every text of a posting that reaches the browser's list or storage", () => {
  // Not typed by a company or the model: ids, links to HY-WEP, times, hashes and fixed choices.
  const FIXED = new Set(
    [
      "id",
      "sourceId",
      "sourceUrl",
      "firstSeenAt",
      "updatedAt",
      "lastCheckedAt",
      "changedAt",
      "at",
      "date",
      "unit",
    ].concat(
      ["precision", "recruitment", "primaryRole", "secondaryRoles", "requirement", "required", "preferred", "related"],
      ["classificationSource", "recruitScope", "field", "fileHash", "extractedAt"],
    ),
  );
  /**
   * A posting with every field there is, optional ones too. A field added to Posting (or inside it) fails the type
   * check here until this sample has it, and then the tests below until toListPosting filters it or leaves it out.
   */
  type Full<T> = T extends readonly (infer U)[]
    ? Full<U>[]
    : T extends object
      ? { [K in keyof T]-?: Full<NonNullable<T[K]>> }
      : T;
  const COMPLETE: Full<Posting> = {
    id: "p-1",
    sourceId: "1",
    sourceUrl: "https://hywep.hanyang.ac.kr/",
    company: "가상 회사",
    department: "가상 부서",
    title: "가상 업무",
    term: "2026-겨울",
    location: "서울 성동구",
    period: "2027-01-02 ~ 2027-02-27",
    headcount: 1,
    applicants: 2,
    programType: "단기",
    majors: "전공 무관",
    stipend: { amount: 1_620_000, unit: "month", raw: "월 1,620,000원" },
    deadline: { raw: "2026-12-26 18:00", at: "2026-12-26T18:00:00+09:00", date: "2026-12-26", precision: "minute" },
    recruitment: "open",
    practiceInfo: "가상 실습정보",
    qualifications: "가상 자격",
    tasks: "가상 실습내용",
    benefits: "가상 근무 조건",
    events: [{ label: "면접", raw: "별도 안내" }],
    attachment: {
      fileName: "plan.pdf",
      fileHash: "abc",
      pages: 1,
      text: "가상 첨부",
      truncated: false,
      extractedAt: "2026-12-22T00:00:00Z",
    },
    firstSeenAt: "2026-12-22T00:00:00Z",
    updatedAt: "2026-12-22T00:00:00Z",
    lastCheckedAt: "2026-12-22T00:00:00Z",
    changedAt: "2026-12-22T00:00:00Z",
    classification: {
      primaryRole: "개발",
      secondaryRoles: ["디자인"],
      summary: "가상 요약",
      evidence: [{ field: "tasks", quote: "가상 인용" }],
      needsReview: false,
      majors: { requirement: "any", required: [], preferred: [], related: [] },
    },
    classificationSource: "ai",
    classificationStale: false,
    textMajors: { requirement: "listed", required: ["경영학부"], preferred: [], related: [], isPartial: false },
    recruitScope: "hanyang",
    bodyOmitted: true,
  };
  /** The same posting with `contact` added to every other text, however deep. */
  function withContact(value: unknown, contact: string, key = ""): unknown {
    if (FIXED.has(key)) return value;
    if (typeof value === "string") return `${value} ${contact}`;
    if (Array.isArray(value)) return value.map(v => withContact(v, contact, key));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withContact(v, contact, k)]));
    return value;
  }

  for (const [contact, secret] of [
    ["staff@example.org", "example.org"],
    ["010-1234-5678", "5678"],
    ["02-00 00-0000", "00-0000"],
    ["０１０－１２３４－５６７８", "５６７８"],
    ["staff@internal", "staff"],
    ["대표전화 1588)0001", "0001"],
    ["대표전화 1588-00 00", "00 00"],
    ["해외지사 문의 +1 (202) 555-0100", "555"],
    ["해외지사 문의 (202) 555-0100", "555"],
    ["☎ 234-5678", "5678"],
    ["T. 2345-6789", "6789"],
    ["234-5678", "5678"],
    ["사무실 2345.6789로 연락 바랍니다", "6789"],
    ["인사팀 2345 6789로 연락 바랍니다", "6789"],
    ["총무과 23456789", "6789"],
    ["해외 문의 https://wa.me/12025550100", "0100"],
    ["https://api.whatsapp.com/send?phone=12025550100", "0100"],
    ["https://example.org/jobs/12345678?contactPhone=12025550100", "0100"],
    ["https://example.org/apply?phone=20261222", "1222"],
  ] as const) {
    it(`holds no ${contact}`, () => {
      const posting = withContact(COMPLETE, contact) as Posting;
      assert.ok(posting.department.includes(secret) && posting.classification?.summary.includes(secret));
      assert.ok(posting.attachment?.fileName.includes(secret));
      for (const copy of [toListPosting(posting), pickCachedPosting(posting), buildSync([posting], null)])
        assert.equal(JSON.stringify(copy).includes(secret), false);
    });
  }

  it("keeps the texts of ordinary postings as they are", () => {
    for (const p of [...samplePostings, COMPLETE as Posting]) {
      const list = toListPosting(p);
      for (const key of [
        "company",
        "department",
        "title",
        "term",
        "location",
        "period",
        "programType",
        "majors",
      ] as const)
        assert.equal(list[key], p[key]);
      assert.equal(list.classification?.summary, p.classification?.summary);
    }
  });
});
