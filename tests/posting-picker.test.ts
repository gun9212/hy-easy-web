import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { postingOptionLabel, searchPostings } from "../src/lib/posting-picker";
import type { Posting } from "../src/lib/domain";
import { samplePostings } from "../src/lib/sample";

const base = samplePostings[0];
const now = new Date("2026-11-10T04:00:00Z");
const make = (id: string, company: string, title: string, department: string): Posting => ({
  ...base,
  id,
  company,
  title,
  department,
  deadline: { raw: "2026-11-20", at: null, date: "2026-11-20", precision: "date" },
});

describe("postingOptionLabel", () => {
  it("adds the team and deadline so same-titled postings differ", () => {
    const a = postingOptionLabel(make("a", "가상에듀", "가상 홈페이지 점검", "가온팀"), now);
    const b = postingOptionLabel(make("b", "가상에듀", "가상 홈페이지 점검", "나래팀"), now);
    assert.notEqual(a, b);
    assert.equal(a, "가상에듀 · 가상 홈페이지 점검 (가온팀) · 11.20 마감");
  });

  it("writes a '24시까지' deadline as 24:00 of its own day, as the list does", () => {
    const p = {
      ...make("d", "가상서점", "Planning Intern", "기획/행사"),
      deadline: { raw: "2026-11-16", at: "2026-11-16T15:00:00.000Z", date: "2026-11-16", precision: "minute" as const },
    };
    assert.equal(postingOptionLabel(p, now), "가상서점 · Planning Intern (기획/행사) · 11.16 24:00 마감");
  });

  it("leaves the team out when it repeats the title", () => {
    assert.equal(
      postingOptionLabel(make("c", "가상구청", "가상정책과", "가상정책과"), now),
      "가상구청 · 가상정책과 · 11.20 마감",
    );
  });
});

describe("searchPostings", () => {
  const list = [make("a", "가상에듀", "콘텐츠 제작", "마케팅팀"), make("b", "가상금속", "채용 보조", "인사팀")];

  it("returns everything for an empty query", () => {
    assert.equal(searchPostings(list, "  ").length, 2);
  });

  it("matches every word across company, title and team, ignoring case", () => {
    assert.deepEqual(
      searchPostings(list, "가상에듀 마케팅").map(p => p.id),
      ["a"],
    );
    assert.deepEqual(
      searchPostings(list, "인사팀").map(p => p.id),
      ["b"],
    );
    assert.equal(searchPostings([make("c", "가상 CNS", "백엔드 개발", "")], "가상cns 개발").length, 1);
    assert.deepEqual(
      searchPostings(list, "가상에듀 인사").map(p => p.id),
      [],
    );
  });
});
