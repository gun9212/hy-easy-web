import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatDate, type Posting } from "../src/lib/domain";
import { parseDeadline } from "../src/lib/normalize";
import {
  competitionRatio,
  deadlinePhrase,
  deadlineShort,
  deadlineTime,
  isClosingSoon,
  isOpenPosting,
  isUnknownRecruitment,
  matchesWhen,
  openCardNote,
  postedShort,
  safeHywepUrl,
  splitByClosed,
  stipendParts,
} from "../src/lib/posting-format";
import { samplePostings } from "../src/lib/sample";

const NOW = new Date("2026-11-13T02:00:00.000Z"); // 11:00 KST
const base = samplePostings[0];
const at = (date: string, iso: string, id = date): Posting => ({
  ...base,
  id,
  recruitment: "open",
  deadline: { raw: date, at: iso, date, precision: "minute" },
});

describe("isClosingSoon / matchesWhen", () => {
  it("open postings within three Seoul days are closing soon", () => {
    assert.equal(isClosingSoon(at("2026-11-16", "2026-11-16T09:00:00.000Z"), NOW), true);
    assert.equal(isClosingSoon(at("2026-11-17", "2026-11-17T09:00:00.000Z"), NOW), false);
    assert.equal(isClosingSoon(at("2026-11-13", "2026-11-13T01:00:00.000Z"), NOW), false); // already closed
  });

  it("the new shortcut uses the first-seen day", () => {
    const fresh = { ...base, firstSeenAt: "2026-11-13T00:30:00.000Z" };
    const old = { ...base, firstSeenAt: "2026-11-10T00:30:00.000Z" };
    assert.equal(matchesWhen(fresh, "new", NOW), true);
    assert.equal(matchesWhen(old, "new", NOW), false);
    assert.equal(matchesWhen(old, undefined, NOW), true);
  });

  it("splitByClosed keeps unknown-status postings with the open ones and preserves order", () => {
    const open = at("2026-11-16", "2026-11-16T09:00:00.000Z", "open");
    const unknown: Posting = { ...open, id: "unknown", recruitment: "unknown" };
    const ended: Posting = { ...open, id: "ended", recruitment: "closed" };
    const expired = at("2026-11-13", "2026-11-13T01:00:00.000Z", "expired");
    const { open: openRows, closed } = splitByClosed([expired, open, ended, unknown], NOW);
    assert.deepEqual(
      openRows.map(p => p.id),
      [open.id, "unknown"],
    );
    assert.deepEqual(
      closed.map(p => p.id),
      ["expired", "ended"],
    );
  });

  it("open filter excludes closed and recruitment-status-unknown postings, and openCardNote reflects state", () => {
    const confirmedOpen = at("2026-11-16", "2026-11-16T09:00:00.000Z", "open");
    const unknownStatus: Posting = { ...confirmedOpen, id: "unknown", recruitment: "unknown" };
    const closedStatus: Posting = { ...confirmedOpen, id: "closed", recruitment: "closed" };
    const expired = at("2026-11-13", "2026-11-13T01:00:00.000Z", "expired");

    assert.equal(isOpenPosting(confirmedOpen, NOW), true);
    assert.equal(isOpenPosting(unknownStatus, NOW), false);
    assert.equal(isOpenPosting(closedStatus, NOW), false);
    assert.equal(isOpenPosting(expired, NOW), false);

    assert.equal(matchesWhen(confirmedOpen, "open", NOW), true);
    assert.equal(matchesWhen(unknownStatus, "open", NOW), false);
    assert.equal(isUnknownRecruitment(unknownStatus, NOW), true);
    assert.equal(isUnknownRecruitment(closedStatus, NOW), false);

    assert.equal(
      openCardNote({ unknown: 0, activeCompany: null, hasActive: false }),
      "원문에서 모집 중으로 확인된 공고",
    );
    assert.match(openCardNote({ unknown: 3, activeCompany: null, hasActive: false }), /상태 미확인 3건 제외/);
    assert.match(openCardNote({ unknown: 2, activeCompany: "A사", hasActive: true }), /A사 지원 진행 중/);
    assert.match(openCardNote({ unknown: 0, activeCompany: null, hasActive: true }), /새 지원 제한/);
    // Accepted or unconfirmed applications are not released by a rejection, so the note must not promise that.
    const accepted = openCardNote({ unknown: 0, activeCompany: "A사", hasActive: true, activeStatus: "accepted" });
    assert.match(accepted, /A사 합격/);
    assert.doesNotMatch(accepted, /탈락 처리 후/);
    const unconfirmed = openCardNote({ unknown: 0, activeCompany: "A사", hasActive: true, activeStatus: "unknown" });
    assert.match(unconfirmed, /상태 확인 필요/);
    assert.doesNotMatch(unconfirmed, /탈락 처리 후/);
    assert.match(
      openCardNote({ unknown: 0, activeCompany: "A사", hasActive: true, activeStatus: "rejection_pending" }),
      /탈락 처리 후 지원 가능/,
    );
  });
});

describe("stipendParts / competitionRatio", () => {
  it("splits monthly and hourly pay", () => {
    const pay = (amount: number | null, unit: Posting["stipend"]["unit"]): Posting => ({
      ...base,
      stipend: { amount, unit, raw: "" },
    });
    assert.deepEqual(stipendParts(pay(2_236_300, "month")), { prefix: "월", amount: "224", suffix: "만원" });
    assert.deepEqual(stipendParts(pay(10_030, "hour")), { prefix: "시급", amount: "10,030", suffix: "원" });
    assert.equal(stipendParts(pay(null, "month")), null);
    assert.equal(stipendParts(pay(2_000_000, "unknown")), null);
  });

  it("divides applicants by openings", () => {
    assert.equal(competitionRatio({ ...base, applicants: 7, headcount: 2 }), "3.5 : 1");
    assert.equal(competitionRatio({ ...base, applicants: 0, headcount: 3 }), "0.0 : 1");
    assert.equal(competitionRatio({ ...base, applicants: null, headcount: 3 }), "-");
    assert.equal(competitionRatio({ ...base, applicants: 4, headcount: null }), "-");
  });
});

describe("deadlineShort", () => {
  it("shows Seoul time, and 24:00 for a midnight cutoff beside its own date", () => {
    assert.equal(deadlineShort(at("2026-11-13", "2026-11-13T09:00:00.000Z"), NOW), "11.13 18:00");
    assert.equal(deadlineShort(at("2026-11-13", "2026-11-13T15:00:00.000Z"), NOW), "11.13 24:00");
    assert.equal(
      deadlineShort({ ...base, deadline: { raw: "2026-11-20", at: null, date: "2026-11-20", precision: "date" } }, NOW),
      "11.20",
    );
    assert.equal(
      deadlineShort({ ...base, deadline: { raw: "", at: null, date: null, precision: "unknown" } }, NOW),
      "마감 미기재",
    );
  });
  it("writes every form HY-WEP uses the same way, so compared postings line up", () => {
    for (const [raw, shown] of [
      ["2026-10-26 16시까지", "10.26 16:00"],
      ["2026-10-26 24시까지", "10.26 24:00"],
      ["2026-10-26 23시59분까지", "10.26 23:59"],
      ["2026-10-06 오전 9시", "10.6 09:00"],
      ["2026-10-26", "10.26"],
      ["2026년 10월 26일", "10.26"],
      ["2026.10.26.", "10.26"],
      ["2026-10-26 정오까지", "10.26 정오까지"],
      ["2026-10-26 선착순 마감", "10.26 선착순 마감"],
      ["2026-10-26 일부 직무 조기 마감", "10.26 일부 직무 조기 마감"],
      ["2026-10-26 일정 별도 공지", "10.26 일정 별도 공지"],
      ["2026-10-26 일", "10.26"],
      ["2026년 10월 26일 일부 직무 조기 마감", "10.26 일부 직무 조기 마감"],
      ["2026년 10월 26일까지", "10.26 까지"],
      ["2026. 10. 26. 일요일", "10.26 일요일"],
      ["2026.10.26(월) 정오", "10.26 (월) 정오"],
      ["미정", "미정"],
    ])
      assert.equal(deadlineShort({ ...base, deadline: parseDeadline(raw) }, NOW), shown);
  });
});

describe("a date that could be another year's", () => {
  it("names the year when it is more than half a year away, and not for the coming January", () => {
    const deadline = parseDeadline("2026-10-26 18시까지");
    const shown = (now: string) => deadlineShort({ ...base, deadline }, new Date(now));
    assert.equal(shown("2026-06-01T00:00:00Z"), "10.26 18:00");
    assert.equal(shown("2027-01-05T00:00:00Z"), "10.26 18:00");
    assert.equal(shown("2027-10-20T00:00:00Z"), "2026.10.26 18:00");
    const january = { ...base, deadline: parseDeadline("2027-01-08") };
    assert.equal(deadlinePhrase(january, new Date("2026-12-23T00:00:00Z")), "1.8 마감");
    // Counted in Korean calendar days: 183 days away without the year, 184 with it, at any hour of the day.
    for (const time of ["2026-12-22T15:00:00Z", "2026-12-22T23:00:00Z", "2026-12-23T14:59:59Z"])
      for (const [raw, text] of [
        ["2027-06-24", "6.24"],
        ["2027-06-25", "2027.6.25"],
        ["2026-06-23", "6.23"],
        ["2026-06-22", "2026.6.22"],
      ])
        assert.equal(deadlineShort({ ...base, deadline: parseDeadline(raw) }, new Date(time)), text, `${time} ${raw}`);
    const posting = { ...base, firstSeenAt: "2026-11-19T23:30:00.000Z" };
    assert.equal(postedShort(posting, new Date("2027-11-19T00:00:00Z")), "2026.11.20");
    assert.match(formatDate("2026-11-19T23:30:00.000Z", true, new Date("2027-11-19T00:00:00Z")), /^2026\. 11\. 20\./);
    assert.match(formatDate("2026-11-19T23:30:00.000Z", true, NOW), /^11\. 20\./);
  });
});

describe("deadlinePhrase", () => {
  it("says 마감 once, whatever HY-WEP wrote", () => {
    for (const [raw, shown] of [
      ["2026-10-26 16시까지", "10.26 16:00 마감"],
      ["2026-10-26", "10.26 마감"],
      ["2026-10-26 선착순 마감", "10.26 선착순 마감"],
      ["상시모집", "상시모집"],
      ["", "마감 미기재"],
    ])
      assert.equal(deadlinePhrase({ ...base, deadline: parseDeadline(raw) }, NOW), shown);
  });
});

describe("deadlineTime", () => {
  it("gives the closing time only when HY-WEP states one", () => {
    assert.equal(deadlineTime(at("2026-11-13", "2026-11-13T09:00:00.000Z")), "18:00");
    assert.equal(deadlineTime(at("2026-11-13", "2026-11-13T15:00:00.000Z")), "24:00");
    assert.equal(
      deadlineTime({ ...base, deadline: { raw: "2026-11-20", at: null, date: "2026-11-20", precision: "date" } }),
      null,
    );
  });
});

describe("postedShort", () => {
  it("uses the Seoul date of the first-seen time", () => {
    // 23:30 UTC on 11/19 is 08:30 on 11/20 in Seoul.
    assert.equal(postedShort({ ...base, firstSeenAt: "2026-11-19T23:30:00.000Z" }, NOW), "11.20");
  });
  it("is null for postings from the initial sweep", () => {
    assert.equal(postedShort({ ...base, firstSeenAt: "2026-11-10T08:00:00.000Z" }, NOW), null);
  });
});

describe("safeHywepUrl", () => {
  it("allows only credential-free HTTPS URLs on hywep.hanyang.ac.kr", () => {
    assert.equal(
      safeHywepUrl("https://hywep.hanyang.ac.kr/compjoinsearch/view.do?id=42"),
      "https://hywep.hanyang.ac.kr/compjoinsearch/view.do?id=42",
    );
    assert.equal(safeHywepUrl("http://hywep.hanyang.ac.kr/compjoinsearch/view.do?id=42"), null);
    assert.equal(safeHywepUrl("https://evil.example/compjoinsearch/view.do"), null);
    assert.equal(safeHywepUrl("javascript:alert(1)"), null);
    assert.equal(safeHywepUrl("https://user@hywep.hanyang.ac.kr/"), null);
    assert.equal(safeHywepUrl(""), null);
  });
});
