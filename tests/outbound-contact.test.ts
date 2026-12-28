import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { classify, ContactSuspectedError, modelPayload } from "../src/lib/classifier";
import { CONTACT_REDACTED, mayHoldContact, stripOutboundContacts } from "../src/lib/contact-info";
import type { ClassificationInput } from "../src/lib/domain";

// Every value here is made up.
const FIELDS = ["practiceInfo", "qualifications", "tasks", "attachment", "department"] as const;
const WORK = "데이터를 정리하고 보고서를 작성합니다.";
const base: ClassificationInput = {
  practiceInfo: WORK,
  qualifications: WORK,
  tasks: WORK,
  attachment: WORK,
  department: "운영팀",
};

const REMOVED: [name: string, contact: string][] = [
  ["email", "hr.kim@example.co.kr"],
  ["mobile with hyphens", "010-1234-5678"],
  ["Seoul number with hyphens", "02-2220-1234"],
  ["compact 02 number", "0222201234"],
  ["compact 031 number", "0317778888"],
  ["mobile with brackets", "(010) 1234-5678"],
  ["mobile with a stray bracket", "010)1234-5678"],
  ["email with spaces", "hr.kim @ example.co.kr"],
  ["email broken over lines", "hr.kim@example\n.co.kr"],
  ["mobile broken over lines", "010-1234-\n5678"],
  ["mobile with an en dash", "010–1234–5678"],
  ["international mobile", "+82 10 1234 5678"],
  ["representative number with a space", "1588 1234"],
  ["email spelled with (at)", "hr.kim(at)example.com"],
  ["open chat link", "https://open.kakao.com/o/abcd1234"],
  ["Seoul number broken inside a group", "02-00 00-0000"],
  ["Seoul number broken in the last group", "02-0000-00\n00"],
  ["Seoul number in small groups", "02 000 00 00"],
  ["international Seoul number with (0)", "+82 (0)2-0000-0000"],
  ["internet phone broken at the end", "070-0000-00 00"],
  ["mobile broken in the prefix", "01 0-0000-0000"],
  ["area number broken in the prefix", "0 31) 77 78-88 88"],
  ["two numbers with a slash", "02-111-22 22/02-111-22 23"],
  ["mobile spelled digit by digit", "0 1 0 - 1 2 3 4 - 5 6 7 8"],
  ["representative number with a bracket", "1588)0000"],
  ["representative number broken in the last group", "1588-00 00"],
  ["representative number broken in the prefix", "15 88-0000"],
  ["US number", "+1 (202) 555-0100"],
  ["Japanese number", "+81-3-0000-0000"],
  ["local number after a phone sign", "☎ 234-5678"],
  ["local number after T.", "T. 2345-6789"],
  ["local number after F.", "F. 2345-6789"],
  ["local number after 유선", "유선 2345-6789"],
  ["local number after 전화", "전화 234-5678"],
  ["local number after Tel.", "Tel. 2345-6789"],
  ["local number after TEL with brackets", "TEL) 2345 6789"],
  ["social account", "(@sample_official)"],
  ["WhatsApp link", "https://wa.me/12025550100"],
  ["WhatsApp link without a scheme", "wa.me/12025550100?text=hello"],
  ["WhatsApp send link", "https://api.whatsapp.com/send?phone=12025550100"],
  ["Telegram link", "https://t.me/sample_recruiter"],
  ["tel link", "tel:+1-202-555-0100"],
  ["named contact person", "담당자: 홍길동 대리"],
];
const BLOCKED: [name: string, contact: string][] = [
  ["full-width mobile", "０１０－１２３４－５６７８"],
  ["mobile with commas", "010,1234,5678"],
  ["mobile with colons", "010:1234:5678"],
  ["local number with no mark", "234-5678"],
  ["local number in a sentence", "2345-6789로 연락"],
  ["overseas number without a plus", "(202) 555-0100"],
  ["overseas number with an exit code", "001-1-202-555-0100"],
  ["mobile without its zero", "10-1234-5678"],
  ["Seoul number with unusual signs", "02=2220=1234"],
  ["Seoul number in Korean digits", "공이 이이이공 일이삼사"],
  ["mobile in Korean digits", "공일공 일이삼사 오육칠팔"],
  ["local number in Korean digits", "이삼사 오육칠팔"],
  ["local number with an underscore", "2345_6789"],
  ["local number in pairs", "23 45 67 89"],
  ["local number with 국", "2345국의 6789"],
  ["a number in one piece", "23456789"],
  ["phone parameter", "https://example.org/apply?phone=12025550100"],
  ["phone parameter with an encoded plus", "https://example.org/a?to=%2B12025550100"],
  ["contact path", "https://example.org/contact/2345-6789"],
  ["phone in a compound parameter", "https://example.org/jobs/12345678?contactPhone=12025550100"],
  ["tel in a compound parameter", "https://example.org/apply?officeTel=12025550100"],
  ["contact path with a place", "https://example.org/contact/seoul/23456789"],
  ["sms path", "https://example.org/sms/send/12025550100"],
  ["call path", "https://example.org/call/user/12025550100"],
  ["sms path with a version", "https://example.org/sms/v2/send/12025550100"],
  ["call path with a version", "https://example.org/call/v1/user/12025550100"],
  ["the same inside another address", "https://example.org/go?u=https%3A%2F%2Fexample.org%2Fsms%2Fv2%2F12025550100"],
  ["telno path with a version", "https://example.org/telno/v2/12025550100"],
  ["hp path with a version", "https://example.org/hp/v2/12025550100"],
  ["a contact path after the hash", "https://example.org/#/sms/v2/send/12025550100"],
  ["a contact path after the question mark", "https://example.org/x?phone/v2/12025550100"],
  ["a long contact path", `https://example.org/contact/${"office-3/".repeat(12)}23456789`],
  ["contact path with several places", "https://example.org/contact/department/seoul/office/23456789"],
  ["mobile right before a number", "https://example.org/mobile/12025550100"],
  ["mobile path to a person", "https://example.org/mobile/send/12025550100"],
  ["mobile path to a person with a version", "https://example.org/mobile/v2/user/23456789"],
  ["mobile path that goes on after the number", "https://example.org/mobile/send/12025550100/view/1"],
  ["mobile path after the hash", "https://example.org/#/mobile/send/12025550100"],
  ["tel in a compound path", "https://example.org/officeTel/12025550100"],
  ["phone parameter that reads as a date", "https://example.org/apply?phone=20261222"],
  ["the same with no scheme", "example.org/apply?recruiter_phone_no=2026-1222"],
  ["the same inside another address", "https://example.org/go?u=https%3A%2F%2Fexample.org%2Fa%3FphoneNo%3D20261222"],
  ["parameter with an unknown name", "https://example.org/apply?to=12025550100"],
  ["chat link inside another link", "https://example.org/go?u=https%3A%2F%2Fwa.me%2F12025550100"],
  ["email without a known ending", "hr.kim@internal"],
  ["email without a known ending, with a space", "hr.kim @internal"],
  ["email without a known ending, wrapped before the sign", "hr.kim\n@internal"],
  ["the same with a blank line", "hr.kim \n\n @internal"],
];

describe("contact details never leave for the AI model", () => {
  const realFetch = globalThis.fetch;
  const realKey = process.env.ANTHROPIC_API_KEY;
  const realSwitch = process.env.AI_CLASSIFICATION_ENABLED;
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = realKey;
    if (realSwitch === undefined) delete process.env.AI_CLASSIFICATION_ENABLED;
    else process.env.AI_CLASSIFICATION_ENABLED = realSwitch;
  });

  for (const [name, contact] of REMOVED) {
    it(`removes: ${name}`, () => {
      for (const field of FIELDS) {
        const payload = JSON.stringify(
          modelPayload("anthropic", { ...base, [field]: `${WORK} 문의 ${contact}\n${WORK}` }),
        );
        const secret = contact.replace("담당자: ", "").split("\n");
        for (const part of secret.filter(p => p.length > 5)) assert.equal(payload.includes(part), false, field);
        assert.ok(payload.includes(CONTACT_REDACTED), field);
        assert.ok(payload.includes("보고서를 작성합니다"), field);
      }
    });
  }

  it("sends nothing at all when a contact detail may be left", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("{}");
    }) as typeof fetch;
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.AI_CLASSIFICATION_ENABLED = "true";
    for (const [name, contact] of BLOCKED) {
      for (const field of FIELDS) {
        const input = { ...base, [field]: `${WORK} 문의 ${contact}` };
        await assert.rejects(classify(input, "anthropic"), ContactSuspectedError, `${name} in ${field}`);
        for (const provider of ["claude", "gemini"] as const)
          assert.throws(() => modelPayload(provider, input), ContactSuspectedError);
      }
    }
    assert.equal(calls, 0);
  });

  it("sends nothing while AI classification is switched off, whoever asks", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("{}");
    }) as typeof fetch;
    process.env.ANTHROPIC_API_KEY = "test-key";
    for (const value of [undefined, "false"]) {
      if (value === undefined) delete process.env.AI_CLASSIFICATION_ENABLED;
      else process.env.AI_CLASSIFICATION_ENABLED = value;
      await assert.rejects(classify(base, "anthropic"), /AI_CLASSIFICATION_DISABLED/);
    }
    assert.equal(calls, 0);
  });

  it("sends only the five fields the model reads", () => {
    const input = { ...base, studentMajor: "가상 전공", email: "student" } as ClassificationInput;
    const payload = JSON.stringify(modelPayload("anthropic", input));
    assert.equal(payload.includes("가상 전공") || payload.includes("studentMajor"), false);
  });

  it("does not take the word after a number for a unit", () => {
    const words = [
      "만 이용",
      "만",
      " 만 가능",
      "원서 접수",
      " 원서 접수",
      "회사",
      " 회사로",
      " 개인",
      " 명의 변경",
      "명의",
      " 점심",
      " 건물",
      " 천안",
      "번으로",
      "로 연락",
    ];
    for (const [lead, number, secret] of [
      ["문의", "+1 (202) 555-0100", "0100"],
      ["해외", "+12025550100", "550100"],
      ["전화", "234-5678", "5678"],
      ["☎", "2345-6789", "6789"],
      ["☎", "2026-1222", "1222"],
      ["대표", "234-5678", "5678"],
      ["문의", "2-2220-1234", "1234"],
    ]) {
      for (const word of words) {
        const text = `${WORK} ${lead} ${number}${word}`;
        const clean = stripOutboundContacts(text);
        assert.ok(!clean.includes(secret) || mayHoldContact(clean), text);
      }
    }
  });

  it("leaves dates, pay, hours and ordinary sentences as they are", () => {
    for (const text of [
      "실습 기간 2027.01.02 ~ 2027.02.27, 월 1,620,000원",
      "02.28 2026.3.1 발표, 02.28 2026.10.31 종료",
      "2027-02-28 09 00 18 00 근무",
      "0 / 100,000,000원, 01) 2027.01.02 02) 2027.02.27",
      "기타 문의 20261222까지, 중식비 +10000000원",
      "연봉 2400-3000만원, 2500-3000 만 원, 규모 100-2000명, 인원 100-2000명 이상, 2026-2027년, 2026-1222 기준",
      "시급 +12000000원 이상, 연 2000-2500시간",
      "https://example.org/1234-5678 참고, 공학관 1234 567호",
      "근무시간 0900-1800, 업무시간 1000-1900, 근무시간은 0900 ~ 1800",
      "평일 0900-1800 근무",
      "주 5일 0900-1800 (점심 1시간)",
      "월~금 0900-1800, 월 2100000 원 지급",
      "https://www.example.org/jobs/view/12025550100?postingId=20261222123 참고",
      "https://start.me/p/123456789, https://example.org/hotel/12345678",
      "https://example.org/view?rec_idx=12025550100&GI_No=48123456&hotelId=12345678&date=20261222#section-2",
      "https://example.org/go?url=https%3A%2F%2Fexample.org%2Fjobs%2F12345678%3FpostingId%3D12025550100",
      "https://example.org/mobile/jobs/12345678, https://example.org/index.php/12345678?id=12345678",
      "https://example.org/#/jobs/12345678, https://example.org/view?12345678",
      "https://example.org/mobile/v2/jobs/12345678, https://contact-center.example.org/v2/jobs/12345678",
      "https://example.org/view/1\nhttps://example.org/jobs/0212345678\n공고: https://www.example.org/v2/job-list/view/15881234/",
      "https://example.org/mobile/notice/12345678 참고, https://example.org/automobile/news/12345678",
      "https://example.org/contact/2, https://example.org/a?phone=yes&page=3",
      "실습기간 20270102-20270227, 실습기간 20270102 ~ 20270227",
      "사업자등록번호 123 45 67890, 사업자등록번호 123 - 45\n- 67890",
      "27.01.02.~27.02.27., 26.12.~27.02., 1. 12.22 ~ 12.31, 1차 12/22(월) 14:00",
      "가산점 +3 2026.12.31 기준, 매출 +10,000,000원",
      "문의 기간 2026.12.24 ~ 2026.12.31, 전화 면접 2027-01-05 10:00 ~ 12:00",
      "문의는 사업자등록번호 123-45-67890 기업으로, 고객 문의 월 1,500건 대응",
      "Hotel 2027 0101 코드",
      "공고 번호 20261222, 급여 1600만원 2027년 기준",
      "코드 02-1234",
      "05 06 07 08 과정",
      "01.06 ~ 2027.02 근무 09:00 ~ 18:00",
      "2027-01-02 ~ 2027-02-27 (8주, 320시간)",
      "02.28 2026년 결과 발표",
      "1500 ~ 2000만원 규모 캠페인, 매출 1,800억",
      "Python 3.12, Node 22.1.0, ISO 27001 이해",
      "담당 업무: 데이터 분석 / 담당자 지원 업무",
      "모집 인원 2명, 사업자등록번호 123-45-67890",
    ]) {
      assert.equal(stripOutboundContacts(text), text);
      assert.equal(mayHoldContact(text), false, text);
    }
  });

  it("keeps a posting id in the shape of a phone number only in a link that ends its line", () => {
    const area = "03112345678"; // made up, in the shape of a number with an area code
    const other = "12025550100";
    const link = `https://example.org/jobs/${area}`;
    for (const text of [
      link,
      `${link}/`,
      `${link}.`,
      `공고(${link})`,
      `${link}\n문의 02-9876-5432`,
      `${link}  \n업무`,
    ]) {
      const clean = stripOutboundContacts(text);
      assert.ok(clean.includes(link) && !clean.includes("9876"), text);
      assert.equal(mayHoldContact(clean), false, text);
    }
    for (const text of [
      ...["/call", `/send/${other}`, `?to=${other}`, ";type=phone", "?type=phone", "#call"].map(end => link + end),
      ...["로 전화 주세요", "로 바로 연락", " 문의", " (전화 문의)", ", 문의", "\n1234", "\n(02) 123"].map(
        end => link + end,
      ),
      ...["전화 ", "문의: ", "담당자 ", "☎ ", "연락처(내선) "].map(start => start + link),
      `https://jobs/${area}`,
      `https://example.org/${area}`,
      `https://example.org/team/${area}`,
      `https://example.org/?phoneId=/jobs/${area}`,
      `https://example.org/call/jobs/${area}`,
      `https://example.org/jobs?phone=${area}`,
      `https://wa.me/jobs/${area}`,
      `https://${area}.example.org/jobs/12345678`,
      `https://example-${area}.org/jobs/12345678`,
      `https://${area}.example.org/jobs/${area}`,
      `https://example.org/mobile/jobs/${area}/mobile/send/${other}`,
      `https://example.org/mobile/jobs/12345678/send/${other}`,
      `example.org/jobs/${area}`,
      `/jobs/${area}`,
      ...["/", " ", "-", "\n", ". "].map(gap => `https://example.org/jobs/${area.slice(0, 7)}${gap}${area.slice(7)}`),
    ]) {
      const clean = stripOutboundContacts(text);
      assert.ok(!clean.replace(/\D/g, "").includes(area) || mayHoldContact(clean), text);
      assert.ok(!clean.includes(other) || mayHoldContact(clean), text);
    }
    for (const chat of ["open.kakao.com", "www.wa.me", "wa.me:443", "t.me"])
      for (const id of ["12345678", area]) {
        const clean = stripOutboundContacts(`https://${chat}/jobs/${id}`);
        assert.ok(!clean.includes(id), `${chat} ${clean}`);
      }
    // A text that already holds one of the stand-ins is filtered as it is.
    assert.equal(stripOutboundContacts("\u{f0000} 업무"), "\u{f0000} 업무");
    assert.ok(!stripOutboundContacts(`\u{f0000} ${link}`).includes(area));
  });

  it("holds a local number whatever the words around it and the signs in it", () => {
    // The words are not a list the filter knows: any place, team or sentence has to do.
    const before = [
      "사무실",
      "인사팀",
      "대표",
      "총무과",
      "본사 2층",
      "성동구 왕십리로",
      "교육 신청은",
      "업무시간 문의",
      "",
    ];
    const after = ["로 연락 바랍니다", "번으로 신청", " 김 대리", ", 점심시간 제외", " (평일 10:00 ~ 17:00)", ""];
    const signs = [".", " ", "  ", "-", " - ", "\u2013", "·", "/", ",", ")", "_", "\n", ". "];
    for (const lead of before)
      for (const tail of after)
        for (const sign of signs)
          for (const [first, last] of [
            ["2345", "6789"],
            ["234", "5678"],
            ["2000", "2200"],
          ]) {
            const text = `${WORK} ${lead} ${first}${sign}${last}${tail}`;
            const clean = stripOutboundContacts(text);
            assert.ok(!clean.includes(last) || mayHoldContact(clean), text);
            if (!clean.includes(last)) continue;
            for (const field of FIELDS)
              assert.throws(() => modelPayload("anthropic", { ...base, [field]: text }), ContactSuspectedError);
          }
  });

  it("does not read working hours or years next to a request to call as such", () => {
    for (const text of [
      "업무시간 1000-1900로 연락 바랍니다",
      "업무시간 문의 2000-2200",
      "사무실 2020-2024",
      "인사팀 2026.1222",
      "2026-2027로 문의",
      "평일 2000-2200로 연락",
      "문의 평일 2000-2200",
      "월~금 2345-6789",
      "주 5일 사무실 2000-2200",
      "사무실 2345 67890 원",
    ])
      assert.equal(mayHoldContact(text), true, text);
  });

  it("holds, but does not cut, a long number that reads as nothing else", () => {
    for (const text of ["모델 AB-1234-5678", "Intel 12345678", "원주율 314.1592", "2026.02.03 1234 5678"]) {
      assert.equal(stripOutboundContacts(text), text);
      assert.equal(mayHoldContact(text), true, text);
    }
  });

  it("stays quick on long hostile text", () => {
    for (const unit of [
      "1",
      "1 ",
      "0-",
      "2026-",
      "2026 1222 ",
      "09 00 ",
      "1,234,",
      "12:",
      "1의 ",
      "23.10.",
      "100명",
      "문의 1 ",
    ]) {
      const text = unit.repeat(40_000 / unit.length);
      const start = performance.now();
      mayHoldContact(text);
      assert.ok(performance.now() - start < 2_000, unit);
    }
  });

  it("does not change text that was already cleaned", () => {
    for (const [, contact] of REMOVED) {
      const once = stripOutboundContacts(`${WORK} 문의 ${contact} / ${WORK}`);
      assert.equal(stripOutboundContacts(once), once);
      assert.equal(mayHoldContact(once), false, once);
    }
  });
});
