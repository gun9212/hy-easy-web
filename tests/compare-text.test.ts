import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareSections, OTHER_LABEL } from "../src/lib/compare-text";

const templated = [
  "*직무명:시스템 관리",
  "*교육목표 :",
  "운영 서버의 배포 절차 이해",
  "- 점검표 작성, 짝 작업",
  "*직무개요 :",
  "흩어진 배포 도구를 한곳으로 모으는 일",
].join("\n");
const otherOrder = ["*직무명 : 백엔드", "*직무 개요 : 외부 시스템 연동", "*운영 / 지도 :", "1주차: 온보딩"].join("\n");
const freeForm = "데이터 분석 보조 업무를 합니다.\n주간 리포트 작성";

describe("compareSections", () => {
  it("puts the same template section of each posting in one row, in reading order", () => {
    const rows = compareSections([templated, otherOrder]);
    assert.deepEqual(
      rows.map(r => r.label),
      ["직무개요", "교육목표", "운영/지도"],
    );
    assert.deepEqual(rows[0].cells, ["흩어진 배포 도구를 한곳으로 모으는 일", "외부 시스템 연동"]);
    assert.deepEqual(rows[1].cells, ["운영 서버의 배포 절차 이해\n• 점검표 작성, 짝 작업", ""]);
    assert.deepEqual(rows[2].cells, ["", "1주차: 온보딩"]);
  });

  it("drops the job title row, which the header already shows", () => {
    assert.ok(!compareSections([templated]).some(r => r.label === "직무명"));
  });

  it("keeps free-form text in a last catch-all row", () => {
    const rows = compareSections([templated, freeForm]);
    const other = rows.at(-1)!;
    assert.equal(other.label, OTHER_LABEL);
    assert.deepEqual(other.cells, ["", "데이터 분석 보조 업무를 합니다.\n주간 리포트 작성"]);
  });

  it("merges spellings of one section and keeps a readable label", () => {
    const rows = compareSections([
      "-학점: 무관\n-외국인 유학생 지원 여부: 가능",
      "*학점/평점 : 3.0 이상\n*유학생 지원 : 불가",
    ]);
    assert.deepEqual(rows, [
      { label: "학점", cells: ["무관", "3.0 이상"] },
      { label: "유학생 지원", cells: ["가능", "불가"] },
    ]);
  });

  it("drops quotes wrapped around a pasted block", () => {
    const [row] = compareSections(['*운영/지도 :\n"1주차: 온보딩\n2주차: 실습"']);
    assert.equal(row.cells[0], "1주차: 온보딩\n2주차: 실습");
  });

  it("calls the only row 원문 when no posting follows the template", () => {
    assert.deepEqual(
      compareSections([freeForm, "다른 업무"]).map(r => r.label),
      ["원문"],
    );
  });

  it("returns no rows for empty texts", () => {
    assert.deepEqual(compareSections(["", ""]), []);
  });
});
