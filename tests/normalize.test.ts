import { deadlineShort } from "../src/lib/posting-format";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classificationInput,
  combineDeadline,
  CONTACT_REDACTED,
  parseCount,
  stableHash,
  stripContactInfo,
  parseSelectionInfo,
  parseStipend,
  sourceHash,
  splitInstitution,
} from "../src/lib/normalize";
import { samplePostings } from "../src/lib/sample";

describe("HY-WEP 실측 형식", () => {
  it("목록 지원금 '월/1,620,000' (원 없음)", () => {
    assert.deepEqual(parseStipend("월/1,620,000"), { raw: "월/1,620,000", amount: 1_620_000, unit: "month" });
  });
  it("상세 지원금 '월 1,620,000 원'", () => assert.equal(parseStipend("월 1,620,000 원").amount, 1_620_000));
  it("숫자가 여러 개면 확정 금액으로 보지 않음", () => assert.equal(parseStipend("월 100만원, 식대 10").amount, null));
  it("0원은 확정 금액이 아님", () => assert.equal(parseStipend("월/0").amount, null));
  it("날짜·시간 컬럼 결합 '24시까지'", () => {
    const deadline = combineDeadline("2026-10-26", "24시까지");
    assert.equal(deadline.at, "2026-10-26T15:00:00.000Z");
    assert.equal(deadline.precision, "minute");
  });
  it("오전과 오후, 낮과 밤을 구분", () => {
    for (const [time, hour] of [
      ["오후 3시", 15],
      ["오후 6시까지", 18],
      ["오후6시 30분까지", 18.5],
      ["오후 12시까지", 12],
      ["오후 18시까지", 18],
      ["낮 12시", 12],
      ["낮 1시", 13],
      ["저녁 7시", 19],
      ["밤 11시", 23],
      ["밤 12시까지", 24],
      ["새벽 2시", 2],
      ["6:00 PM", 18],
      ["pm 6:00", 18],
      ["(오후 5시)", 17],
      ["오후 12시 30분", 12.5],
      ["오후 3시 반", 15.5],
      ["낮 11시", 11],
      // 범위는 끝 시각
      ["오전10시~오후6시", 18],
      ["오전 10시 ~ 오후 6시", 18],
      ["오전 10시부터 오후 6시까지", 18],
      ["10:00 ~ 18:00", 18],
      ["09시-18시", 18],
      ["10시부터 24시까지", 24],
      ["10시부터18시까지", 18],
      ["10:00부터18:00까지", 18],
      ["10시에서18시까지", 18],
      ["10시부터 ~ 18시", 18],
      ["(오전 10시)~(오후 6시)", 18],
      ["18시까지 이메일 접수", 18],
      ["(월) 18시", 18],
      ["10:00 AM - 6:00 PM", 18],
      // 운영 공고에 있는 표기
      ["오전 9시", 9],
      ["18시까지", 18],
      ["23시59분까지", 23 + 59 / 60],
    ] as const) {
      const { at, precision } = combineDeadline("2026-10-26", time);
      assert.equal(precision, "minute", time);
      assert.equal(Date.parse(at!), Date.parse("2026-10-26T00:00:00+09:00") + Math.round(hour * 60) * 60_000, time);
    }
    // 어느 시각인지 분명하지 않으면 날짜만 두고, 화면에는 적힌 말을 그대로 보여 준다.
    for (const time of [
      "밤 1시",
      "낮 6시",
      "오전 12시까지",
      "오전 12시 30분",
      "12:30 AM",
      "오후 1시~6시",
      "오후 1시부터6시까지",
      "오전10시~정오",
      "10시부터 자정까지",
      "10시부터",
      "10시 이후",
      "10시 18시",
      "오전 10시 오후 6시",
      "10시, 18시",
      "10시/18시",
      "18시 30",
      "10/27 18시",
      "오전 10시~6시",
      "9시~6시",
      "1차 10시, 2차 18시",
      "10시, 14시, 18시",
      "25시까지",
      "24시 30분",
      "오후 늦게",
      "선착순 마감",
    ]) {
      const deadline = combineDeadline("2026-10-26", time);
      assert.equal(deadline.precision, "date", time);
      assert.equal(deadlineShort({ ...samplePostings[0], deadline }, new Date("2026-10-20")), `10.26 ${time}`);
    }
  });
  it("시간 컬럼이 비면 날짜 정밀도", () => assert.equal(combineDeadline("2026-10-26", "").precision, "date"));
  it("선발정보 문자열 분해", () => {
    const info = parseSelectionInfo("2 명 / 학년무관 / 접수마감 : 2026-10-26 / 시간 : 24시까지");
    assert.equal(info.headcount, 2);
    assert.equal(info.grade, "학년무관");
    assert.equal(info.deadline.at, "2026-10-26T15:00:00.000Z");
  });
  it("선발정보에 마감이 없으면 미확인", () =>
    assert.equal(parseSelectionInfo("2 명 / 학년무관").deadline.precision, "unknown"));
  it("시간 칸의 빗금에서 자르지 않고, 뒤에 오는 다른 항목은 시각으로 읽지 않음", () => {
    const read = (rest: string) => parseSelectionInfo(`2 명 / 접수마감 : 2026-10-26 / ${rest}`);
    const at = (hour: number) => new Date(Date.UTC(2026, 9, 26, hour - 9)).toISOString();
    for (const time of [
      "10시/18시",
      "10시 / 18시",
      "10:00 / 18:00",
      "오전 10시 / 오후 6시",
      "오전 10시 / (오후 6시)",
      "오전 10시 / (오후) 6시",
      "10시부터 / 18시까지",
      "10시 / 18시 이전",
      "미정 / 18시",
    ]) {
      const { deadline, grade, headcount } = read(`시간 : ${time} / 3학년`);
      assert.deepEqual([deadline.at, deadline.date, grade, headcount], [null, "2026-10-26", "3학년", 2], time);
      assert.equal(deadline.raw, `2026-10-26 ${time.replace(/ ?\/ ?/, "/")}`);
    }
    // An interview time is not the deadline, and a grade does not make a clear time unclear.
    assert.deepEqual(
      [read("시간 : 미정 / 면접 : 오후 3시").deadline.at, read("시간 : 미정 / 면접 : 오후 3시").grade],
      [null, ""],
    );
    assert.deepEqual(
      [read("시간 : 14시까지 / 3학년").deadline.at, read("시간 : 14시까지 / 3학년").grade],
      [at(14), "3학년"],
    );
    const interview = parseSelectionInfo("2 명 / 학년무관 / 접수마감 : 2026-10-26 / 시간 : 미정 / 15시 면접");
    assert.deepEqual(
      [interview.deadline.at, interview.deadline.raw, interview.grade],
      [null, "2026-10-26 미정", "학년무관"],
    );
    assert.equal(read("시간 : 14시까지 / 15시 면접").deadline.at, at(14));
    // The grade is found wherever it stands, and an interview or a stray time is never one.
    for (const [rest, grade] of [
      ["시간 : 14시까지 / 15시 면접 / 3학년", "3학년"],
      ["15시 면접 / 학년무관 / 시간 : 14시까지", "학년무관"],
      ["서류전형 후 면접 / 시간 : 14시까지", ""],
      ["15시 / 시간 : 14시까지", ""],
      ["석사 과정 / 시간 : 14시까지", "석사 과정"],
      ["대학원생 / 전공무관 / 시간 : 14시까지", "대학원생"],
      ["전공무관 / 대학원생 / 시간 : 14시까지", "대학원생"],
      ["전공무관 / 시간 : 14시까지", ""],
      ["면접 여부 무관 / 4학년 / 시간 : 14시까지", "4학년"],
      ["정오 / 석사 과정 / 시간 : 14시까지", "석사 과정"],
      ["무관 / 시간 : 14시까지", "무관"],
      ["대학원 면접 15시 / 4학년 / 시간 : 14시까지", "4학년"],
      ["무관 / 4학년 면접 15시 / 시간 : 14시까지", "무관"],
      ["4학년 면접 / 시간 : 14시까지", ""],
      ["대학원 발표 정오 / 시간 : 14시까지", ""],
      ["4학년 (전공 무관) / 시간 : 14시까지", "4학년 (전공 무관)"],
    ])
      assert.deepEqual([read(rest).grade, read(rest).deadline.at], [grade, at(14)], rest);
    // "정오" and a full-width colon after the slash belong to the time as well.
    for (const time of ["10시 / 정오", "10시 / 정오까지", "10：00 / 18：00", "정오 / 자정"]) {
      const { deadline, grade } = read(`시간 : ${time} / 3학년`);
      assert.deepEqual([deadline.at, deadline.date, grade], [null, "2026-10-26", "3학년"], time);
      assert.equal(deadline.raw, `2026-10-26 ${time.replace(" / ", "/")}`.replaceAll("：", ":"));
    }
    assert.equal(combineDeadline("2026-10-26", "18：00").at, at(18));
    assert.equal(read("학년무관 / 시간 : 24시까지 / 면접 : 10시").deadline.at, at(24));
    assert.equal(parseSelectionInfo("접수마감 : 2026-10-26 / 시간 : 14시 / 3 명").headcount, 3);
  });
  it("인원 수", () => {
    assert.equal(parseCount("2"), 2);
    assert.equal(parseCount("12 명"), 12);
    assert.equal(parseCount("-"), null);
  });
  it("기관명 / 부서명 분리, 배지 제거, 띄어쓰기 없는 '/'는 기관명 일부", () => {
    assert.deepEqual(splitInstitution("가상테크(주) / 개발팀 신규모집"), {
      company: "가상테크(주)",
      department: "개발팀",
    });
    assert.deepEqual(splitInstitution("가상A/가상B센터 / 기획팀"), {
      company: "가상A/가상B센터",
      department: "기획팀",
    });
    assert.deepEqual(splitInstitution("가상테크(주)"), { company: "가상테크(주)", department: "" });
  });
  it("지원인원 변동은 변경 이력 해시에 영향 없음", () => {
    const p = samplePostings[0];
    assert.equal(sourceHash(p), sourceHash({ ...p, applicants: 99 }));
  });
});

describe("첨부 파일과 분류 입력", () => {
  const p = samplePostings[0];
  const attachment = {
    fileName: "a.pdf",
    fileHash: "h1",
    pages: 2,
    text: "첨부 본문",
    truncated: false,
    extractedAt: "2026-11-15T00:00:00Z",
  };
  it("첨부가 없는 공고는 세 필드 그대로라 분류 해시가 바뀌지 않음", () => {
    const input = classificationInput(p);
    assert.deepEqual(Object.keys(input), ["practiceInfo", "qualifications", "tasks"]);
    assert.equal(
      stableHash(input),
      stableHash({ practiceInfo: p.practiceInfo, qualifications: p.qualifications, tasks: p.tasks }),
    );
  });
  it("첨부가 있으면 첨부 글자와 부서명을 함께 넘김", () => {
    const input = classificationInput({ ...p, attachment });
    assert.equal(input.attachment, "첨부 본문");
    assert.equal(input.department, p.department);
  });
  it("추출 시각만 바뀐 첨부는 변경으로 치지 않고, 파일이 바뀌면 변경", () => {
    const base = sourceHash({ ...p, attachment });
    assert.equal(base, sourceHash({ ...p, attachment: { ...attachment, extractedAt: "2026-11-16T00:00:00Z" } }));
    assert.notEqual(base, sourceHash({ ...p, attachment: { ...attachment, fileHash: "h2" } }));
  });
  it("업무·자격·첨부 본문의 담당자 이메일·전화번호는 분류 입력에서 제외하고 날짜·지원금은 보존", () => {
    const withContacts = {
      ...p,
      tasks: "백엔드 API 개발 (문의: recruit.team@example.co.kr / 02-2220-1234, 2026-11-25 마감, 월 1,620,000원)",
      qualifications: "Python 가능자 · 담당자 010-9876-5432 또는 01012345678, 대표번호 1588-1234",
      attachment: {
        ...attachment,
        text: "부서 안내 +82-10-1111-2222 / (031) 777-8888 / hr@corp.kr · 근무시간 09:00 ~ 18:00",
      },
      department: "개발팀 (dev@corp.kr)",
    };
    const input = classificationInput(withContacts);
    const serialized = JSON.stringify(input);
    for (const secret of [
      "recruit.team@example.co.kr",
      "02-2220-1234",
      "010-9876-5432",
      "01012345678",
      "1588-1234",
      "+82-10-1111-2222",
      "777-8888",
      "hr@corp.kr",
      "dev@corp.kr",
    ]) {
      assert.equal(serialized.includes(secret), false, `expected ${secret} to be stripped`);
    }
    assert.match(input.tasks, /2026-11-25 마감/);
    assert.match(input.tasks, /월 1,620,000원/);
    assert.match(input.attachment!, /근무시간 09:00 ~ 18:00/);
    assert.ok(input.tasks.includes(CONTACT_REDACTED));
    // Display sourceHash still tracks raw source changes.
    assert.notEqual(
      sourceHash(withContacts),
      sourceHash({
        ...withContacts,
        qualifications: withContacts.qualifications.replace("010-9876-5432", "010-0000-0000"),
      }),
    );
    assert.equal(stripContactInfo("일반 업무 설명 2026.01.01 ~ 2026.02.28"), "일반 업무 설명 2026.01.01 ~ 2026.02.28");
  });
});
