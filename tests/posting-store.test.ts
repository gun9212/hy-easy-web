import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Posting } from "../src/lib/domain";
import { CACHED_POSTING_FIELDS, pickCachedPosting } from "../src/lib/posting-cache-fields";
import { samplePostings } from "../src/lib/sample";

describe("browser posting cache field allowlist", () => {
  it("keeps only declared Posting fields and drops unknown extras", () => {
    const base = samplePostings[0];
    const noisy = {
      ...base,
      changedAt: "2026-11-24T01:00:00Z",
      attachment: {
        fileName: "plan.pdf",
        fileHash: "abc123",
        pages: 2,
        text: "업무 내용 안내",
        truncated: false,
        extractedAt: "2026-11-24T01:00:00Z",
        unexpectedAttachmentField: "drop-me",
      },
      textMajors: { requirement: "any", required: [], preferred: [], related: [], isPartial: false },
      unexpectedUserField: "student@hanyang.ac.kr",
    } as Posting & { unexpectedUserField: string };

    const cached = pickCachedPosting(noisy);
    assert.deepEqual(Object.keys(cached).sort(), [...CACHED_POSTING_FIELDS].sort());
    assert.equal("unexpectedUserField" in cached, false);
    // Only list copies are stored: source texts, attachment text and evidence quotes never reach IndexedDB.
    assert.equal(cached.tasks, "");
    assert.equal("attachment" in cached, false);
    assert.equal(cached.qualifications, "");
    assert.equal(cached.bodyOmitted, true);
    assert.equal(cached.classification?.summary, base.classification?.summary);
  });

  it("omits attachment, changedAt and textMajors when absent", () => {
    const base = { ...samplePostings[0], attachment: undefined, changedAt: undefined };
    const cached = pickCachedPosting(base);
    assert.equal("attachment" in cached, false);
    assert.equal("changedAt" in cached, false);
    assert.equal("textMajors" in cached, false);
  });

  it("privacy policy accurately describes cached source/attachment fields and contact scope", () => {
    const privacy = readFileSync(path.join(process.cwd(), "src", "app", "privacy", "page.tsx"), "utf8");
    assert.doesNotMatch(privacy, /여기에는 개인정보가 들어가지\s*않습니다/);
    assert.match(privacy, /IndexedDB/);
    assert.match(privacy, /담당자\s*연락처/);
    assert.match(privacy, /브라우저 저장소에 저장하지\s*않습니다/);
    assert.doesNotMatch(privacy, /첨부\s*파일에서 추출한 텍스트 포함\)를 이용자의 브라우저 저장소/);
    assert.match(privacy, /로그아웃할 때\s*자동으로 지워집니다/);
  });
});
