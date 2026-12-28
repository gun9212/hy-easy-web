"use client";

import { startTransition, useEffect, useState } from "react";
import { ArrowUpRight, Bookmark } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { eligibility, type Application, type Decision, type Posting } from "@/lib/domain";
import { deadlinePhrase, safeHywepUrl } from "@/lib/posting-format";
import type { Major } from "@/lib/majors";
import { BodyStatus } from "./body-status";
import { Facts, MainTexts, MoreSections, Summary } from "./posting-detail-sections";
import { DeadlineBadge } from "./posting-row-parts";
import { DetailFrame } from "./detail-frame";
import { useIsNarrow } from "./layout-context";
import { usePostingBodies } from "./use-posting-bodies";

// The posting page itself has no apply action; students apply from HY-WEP's search list.
const HYWEP_HOME_URL = "https://hywep.hanyang.ac.kr/";
const HYWEP_APPLY_URL = "https://hywep.hanyang.ac.kr/compjoinsearch/list.do";

type Props = {
  posting: Posting;
  major: Major | null;
  applications: Application[];
  now: Date;
  saved: boolean;
  onFavorite: () => void;
  close: () => void;
  onPlan: () => void;
};

/** When it closes and whether the schedule allows applying; the reason only when something stands in the way. */
function StatusLine({ posting: p, decision, props }: { posting: Posting; decision: Decision; props: Props }) {
  const hasReason = decision.status === "blocked" || decision.status === "unknown";
  return (
    <VStack gap={1}>
      <HStack gap={3} wrap="wrap" align="center">
        <span className="detail-deadline">
          <DeadlineBadge posting={p} applications={props.applications} now={props.now} />
          <Text>{deadlinePhrase(p, props.now)}</Text>
        </span>
        {decision.status !== "closed" && (
          <span className="detail-decision" data-status={decision.status}>
            {decision.label}
          </span>
        )}
        <button type="button" className="detail-plan" onClick={props.onPlan}>
          지원 일정 보기
        </button>
      </HStack>
      {hasReason && <Text type="supporting">{decision.reason}</Text>}
    </VStack>
  );
}

/** The posting in a centered dialog (a drawer on a phone), in reading order: when, the facts, what the work is, who can apply; the rest is folded. */
export function PostingDetail(props: Props) {
  const { saved, onFavorite, close } = props;
  // The list copy opens at once; the source texts and evidence quotes arrive with the full posting.
  const body = usePostingBodies([props.posting]);
  const p = body.postings[0];
  // Paint the dialog/drawer shell, AI summary, and key facts on the click frame so INP stays low on mobile CPUs,
  // then mount the below-the-fold template-parsed HY-WEP sections on the next animation frame.
  const [sectionsReadyForId, setSectionsReadyForId] = useState<string | null>(null);
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      startTransition(() => setSectionsReadyForId(p.id));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [p.id]);
  const sectionsReady = sectionsReadyForId === p.id;
  const decision = eligibility(p, props.applications, props.now);
  const closed = decision.status === "closed";
  // A made-up posting (landing page, demo) has no source page and nothing to apply to.
  const isSample = p.classificationSource === "sample";
  const sourceHref = isSample ? null : safeHywepUrl(p.sourceUrl);
  const narrow = useIsNarrow();
  const fill = narrow ? "100%" : undefined;
  const sourceButton = sourceHref && (
    <Button
      variant="ghost"
      label="원문 보기"
      icon={<ArrowUpRight size={16} />}
      href={sourceHref}
      target="_blank"
      rel="noreferrer"
      width={fill}
    />
  );
  const saveButton = (
    <Button
      variant="secondary"
      label={saved ? "저장됨" : "관심 저장"}
      icon={<Bookmark size={16} fill={saved ? "currentColor" : "none"} />}
      onClick={onFavorite}
      width={fill}
    />
  );
  const applyButton = (
    <Button
      variant="primary"
      label={isSample ? "HY-WEP 홈페이지 열기" : closed ? "마감됨" : "HY-WEP 지원"}
      isDisabled={closed && !isSample}
      href={isSample ? HYWEP_HOME_URL : HYWEP_APPLY_URL}
      target="_blank"
      rel="noreferrer"
      width={fill}
    />
  );
  return (
    <DetailFrame
      label={`${p.company} 공고 상세`}
      title={p.title}
      subtitle={p.department ? `${p.company} · ${p.department}` : p.company}
      close={close}
      render={header => (
        <Layout
          header={
            <LayoutHeader hasDivider padding={4}>
              {header}
            </LayoutHeader>
          }
          footer={
            <LayoutFooter hasDivider padding={4}>
              {narrow ? (
                // A phone fits three buttons only on two uneven lines; the apply action gets a line of its own.
                <VStack gap={2}>
                  {applyButton}
                  <HStack gap={2}>
                    {sourceButton}
                    {saveButton}
                  </HStack>
                </VStack>
              ) : (
                <HStack gap={2} justify="end" wrap="wrap">
                  {sourceButton}
                  {saveButton}
                  {applyButton}
                </HStack>
              )}
            </LayoutFooter>
          }
        >
          <LayoutContent padding={5}>
            <VStack gap={4}>
              {isSample && <Text type="supporting">이 공고는 화면을 보여 주기 위해 만든 가상 예시예요.</Text>}
              <StatusLine posting={p} decision={decision} props={props} />
              {(p.classification?.needsReview || p.classificationStale) && (
                <Banner
                  status="warning"
                  title="직군 분류 확인 필요"
                  description="원문과 분류가 다를 수 있어 관리자가 검토 중입니다."
                  collapsible={false}
                />
              )}
              <Facts posting={p} major={props.major} />
              <Summary posting={p} />
              {sectionsReady && (
                <>
                  {body.status === "ready" ? (
                    <MainTexts posting={p} />
                  ) : (
                    <BodyStatus status={body.status} retry={body.retry} />
                  )}
                  <MoreSections posting={p} major={props.major} hasBody={body.status === "ready"} />
                </>
              )}
            </VStack>
          </LayoutContent>
        </Layout>
      )}
    />
  );
}
