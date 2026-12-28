"use client";

// The sections inside the posting drawer (posting-detail.tsx).
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import {
  formatDate,
  majorFit,
  majorsOf,
  MAJOR_FIT_LABELS,
  postedAt,
  recruitScopeLabel,
  stipendLabel,
  type Posting,
} from "@/lib/domain";
import { periodMonths } from "@/lib/filter-options";
import { competitionRatio, roleLabel } from "@/lib/posting-format";
import type { Major } from "@/lib/majors";
import { MajorFitBadge } from "./posting-row-parts";
import { PostingText } from "./posting-text";

const REQUIREMENT_SHORT = { any: "전공 무관", unknown: "원문 확인 필요" } as const;

/** One line for the facts: the listed majors, "전공 무관", or HY-WEP's own text when nothing was classified. */
function majorsLine(p: Posting): string {
  const known = majorsOf(p);
  if (!known) return p.classificationStale ? "원문 확인 필요" : p.majors || "미기재";
  const m = known.majors;
  if (m.requirement === "any") return REQUIREMENT_SHORT.any;
  if (m.requirement === "unknown" && !known.fromText) return REQUIREMENT_SHORT.unknown;
  return m.required.length ? m.required.join(", ") + (known.isPartial ? " 등" : "") : p.majors || "미기재";
}

/** What decides whether to apply, three to a row; the majors take a line of their own because the list can be long. */
export function Facts({ posting: p, major }: { posting: Posting; major: Major | null }): React.ReactElement {
  const months = periodMonths(p.period);
  const facts: [label: string, value: string, note?: string][] = [
    ["실습지원비", stipendLabel(p)],
    ["지역", p.location || "미기재"],
    ["직군", roleLabel(p)],
    ["경쟁률", competitionRatio(p), `지원 ${p.applicants ?? "-"}명, 모집 ${p.headcount ?? "-"}명`],
    // Dots instead of hyphens, so a narrow column breaks the range at "~" and not inside a date.
    [
      "학기와 기간",
      [p.term, months === null ? "" : `${months}개월`].filter(Boolean).join(", ") || "미기재",
      p.period.replaceAll("-", ".") || undefined,
    ],
    ["모집 범위", recruitScopeLabel(p)],
  ];
  return (
    <dl className="detail-facts">
      {facts.map(([label, value, note]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {note && <dd className="detail-fact-note">{note}</dd>}
        </div>
      ))}
      <div className="detail-fact-wide">
        <dt>지원 가능 전공</dt>
        <dd>
          {majorsLine(p)} <MajorFitBadge posting={p} major={major} />
        </dd>
      </div>
    </dl>
  );
}

const EVIDENCE_FIELDS = {
  practiceInfo: "실습정보",
  qualifications: "자격사항",
  tasks: "실습내용",
  attachment: "첨부 파일",
} as const;

/** Who wrote the summary: an admin can rewrite the AI's, or write one for a posting the AI has not read. */
function summaryNote(source: Posting["classificationSource"]): string {
  switch (source) {
    case "ai":
      return "AI가 원문을 바탕으로 작성, 원문을 꼭 확인하세요";
    case "admin":
      return "관리자가 확인한 요약, 원문을 꼭 확인하세요";
    case "sample":
      return "예시 문구";
    default:
      return "원문을 꼭 확인하세요";
  }
}

/** The one-line summary, with who wrote it. */
export function Summary({ posting: p }: { posting: Posting }): React.ReactElement | null {
  if (!p.classification) return null;
  return (
    <VStack gap={1}>
      <HStack gap={2} align="center" wrap="wrap">
        <Heading level={3}>한 줄 요약</Heading>
        <Text type="supporting">{summaryNote(p.classificationSource)}</Text>
      </HStack>
      <Text as="p">{p.classification.summary}</Text>
    </VStack>
  );
}

/** The quotes the role and summary were based on. */
function Evidence({ posting: p }: { posting: Posting }): React.ReactElement | null {
  const evidence = p.classification?.evidence ?? [];
  if (!evidence.length) return null;
  return (
    <VStack gap={1.5}>
      <Text weight="semibold">분류 근거</Text>
      <ul className="pt-list">
        {evidence.map((e, i) => (
          <li key={i} className="pt-labeled">
            <Text type="supporting">{EVIDENCE_FIELDS[e.field]}</Text>
            <Text size="sm">“{e.quote}”</Text>
          </li>
        ))}
      </ul>
    </VStack>
  );
}

const REQUIREMENT_LABELS = { listed: "지정 전공만 지원", any: "전공 무관", unknown: "원문 확인 필요" } as const;

function Majors({ posting: p, major }: { posting: Posting; major: Major | null }): React.ReactElement | null {
  const known = majorsOf(p);
  // Without anything current, the outdated classification is shown with a warning.
  const m = known?.majors ?? p.classification?.majors;
  if (!m) return null;
  const fit = majorFit(p, major);
  const rows: [string, readonly string[]][] = [
    ["지원 조건", [known?.isPartial ? REQUIREMENT_LABELS.unknown : REQUIREMENT_LABELS[m.requirement]]],
    ["지원 가능 전공", m.required],
    ["우대 전공", m.preferred],
    ["업무와 이어지는 전공", m.related],
  ];
  return (
    <VStack gap={1.5}>
      <HStack gap={2} align="center">
        <Text weight="semibold">전공 상세</Text>
        {!known ? (
          <Badge variant="warning" label={MAJOR_FIT_LABELS.stale} />
        ) : (
          fit !== "none" && <Badge variant={fit === "other" ? "neutral" : "green"} label={MAJOR_FIT_LABELS[fit]} />
        )}
      </HStack>
      {!known && (
        <Text type="supporting">
          분류한 뒤에 원문이 바뀌었습니다. 지원 가능 전공을 자격사항 원문에서 확인해 주세요.
        </Text>
      )}
      {known?.fromText && (
        <Text type="supporting">
          {known.isPartial
            ? "공고의 전공 칸에서 읽은 전공만 정리했어요. 다른 전공도 지원할 수 있으니 자격사항 원문을 확인하세요."
            : "공고의 전공 칸을 읽어 정리한 내용이에요. 지원하기 전에 자격사항 원문도 확인하세요."}
        </Text>
      )}
      {fit === "other" && (
        <Text type="supporting">
          공고가 다른 전공을 지원 대상으로 적었어요. 실제로는 다른 전공 학생도 지원하는 경우가 있으니, 지원할 수 있는지
          자격사항이나 담당자에게 확인하세요.
        </Text>
      )}
      {fit === "adjacent" && (
        <Text type="supporting">
          내 전공과 같은 분야의 전공을 대상으로 하는 공고입니다. 관련 전공으로 지원할 수 있는지 자격사항이나 담당자에게
          확인하세요.
        </Text>
      )}
      <ul className="pt-list">
        {rows
          .filter(([, list]) => list.length > 0)
          .map(([label, list]) => (
            <li key={label} className="pt-labeled">
              <Text type="supporting">{label}</Text>
              <Text>{list.join(", ")}</Text>
            </li>
          ))}
      </ul>
      {p.majors && <Text type="supporting">원문: {p.majors}</Text>}
    </VStack>
  );
}

function Events({ posting: p }: { posting: Posting }): React.ReactElement {
  return (
    <VStack gap={1.5}>
      <ul className="pt-list">
        {p.events.map((e, i) => (
          <li key={i} className="pt-labeled">
            <Text weight="semibold">{e.label}</Text>
            <Text>{e.raw}</Text>
          </li>
        ))}
      </ul>
      <Text type="supporting">결과 발표일과 HY-WEP 탈락 처리 완료 시각은 다를 수 있습니다.</Text>
    </VStack>
  );
}

function Records({ posting: p }: { posting: Posting }): React.ReactElement {
  const posted = postedAt(p);
  const rows: [label: string, value: string][] = [
    ["실습 유형", p.programType || "미기재"],
    // Left out, not "미확인", for postings that predate tracking.
    ...(posted ? [["등록", formatDate(posted, true)] as [string, string]] : []),
    ["최근 변경", formatDate(p.updatedAt, true)],
    ["최근 확인", formatDate(p.lastCheckedAt, true)],
  ];
  return (
    <ul className="pt-list">
      {rows.map(([label, value]) => (
        <li key={label} className="pt-labeled">
          <Text type="supporting">{label}</Text>
          <Text>{value}</Text>
        </li>
      ))}
    </ul>
  );
}

/** HY-WEP's own texts on the work and who can apply, laid out by the template parser (lib/posting-text.ts). */
export function MainTexts({ posting: p }: { posting: Posting }): React.ReactElement {
  const sections: [string, string][] = [
    ["실습내용", p.tasks],
    ["자격사항", p.qualifications],
  ];
  return (
    <VStack gap={4}>
      {sections.map(([label, value]) => (
        <VStack key={label} gap={1}>
          <Heading level={3}>{label}</Heading>
          {value ? <PostingText text={value} /> : <Text type="supporting">원문 미기재</Text>}
          {label === "실습내용" && p.attachment && <AttachmentText attachment={p.attachment} />}
        </VStack>
      ))}
    </VStack>
  );
}

/** Everything else, one tap away. The source texts join once they have loaded; an empty section is left out. */
export function MoreSections({
  posting: p,
  major,
  hasBody,
}: {
  posting: Posting;
  major: Major | null;
  hasBody: boolean;
}): React.ReactElement {
  const sections: [label: string, content: React.ReactNode][] = [];
  if (hasBody && p.practiceInfo) sections.push(["실습정보", <PostingText key="info" text={p.practiceInfo} />]);
  if (hasBody && p.benefits) sections.push(["근무 조건", <PostingText key="benefits" text={p.benefits} />]);
  if (p.events.length) sections.push(["선발 일정", <Events key="events" posting={p} />]);
  if (p.classification || p.textMajors)
    sections.push([
      p.classification ? "전공 상세와 분류 근거" : "전공 상세",
      <VStack key="majors" gap={3}>
        <Majors posting={p} major={major} />
        <Evidence posting={p} />
      </VStack>,
    ]);
  sections.push(["공고 기록", <Records key="records" posting={p} />]);
  return (
    <div className="detail-folds">
      {sections.map(([label, content]) => (
        <Collapsible key={label} defaultIsOpen={false} trigger={<Text weight="semibold">{label}</Text>}>
          <VStack paddingBlockStart={2}>{content}</VStack>
        </Collapsible>
      ))}
    </div>
  );
}

/** Text pulled out of the attached PDF (worker/attachments.ts) for postings whose tasks only point to the file. */
function AttachmentText({ attachment: a }: { attachment: NonNullable<Posting["attachment"]> }): React.ReactElement {
  return (
    <Card>
      <VStack gap={2}>
        <Heading level={4}>첨부 파일에서 읽은 내용</Heading>
        <Text type="supporting">
          {/* The time stands still while the file cannot be read again: the text from before is kept (attachments.ts). */}
          {a.fileName} · {a.pages}쪽 · {formatDate(a.extractedAt, true)}에 읽음. 첨부 PDF에서 자동으로 꺼낸 글자라 표
          순서가 섞이거나 그림은 빠질 수 있어요. 그 뒤에 바뀐 내용과 정확한 내용은 HY-WEP의 원문 파일에서 확인하세요.
        </Text>
        <PostingText text={a.text} />
        {a.truncated && <Text type="supporting">내용이 길어 앞부분만 보여 줍니다.</Text>}
      </VStack>
    </Card>
  );
}
