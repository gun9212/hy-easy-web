"use client";

import { memo, startTransition, useCallback, useMemo, useRef, useState } from "react";
import { GitCompareArrows } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { type Application, type Filters, type Posting } from "@/lib/domain";
import { betweenRounds, sanitizeFiltersForPostings } from "@/lib/filter-options";
import { openCardNote } from "@/lib/posting-format";
import { DEFAULT_POSTING_SORT, countByWhen, countUnclassified, queryPostings, type When } from "@/lib/posting-query";
import type { StartStep } from "@/lib/getting-started";
import type { Major } from "@/lib/majors";
import { DeadlineGroups } from "./deadline-groups";
import { GettingStarted } from "./getting-started";
import { currentTab, holdFocus } from "./hold-focus";
import { ListFilters } from "./list-filters";
import { PostingResults } from "./posting-results";
import type { RowProps, SortFact } from "./posting-row-parts";
import { StatusTabs, type Stats } from "./status-tabs";
import type { BodySearch } from "./use-body-search";

const SORT_FACTS: Partial<Record<string, SortFact>> = {
  latest: "posted",
  "competition-high": "competition",
  "competition-low": "competition",
  "applicants-high": "competition",
  "applicants-low": "competition",
};

type Props = {
  postings: Posting[];
  /** Server matches on source texts for the search box. */
  bodySearch: BodySearch;
  filters: Filters;
  major: Major | null;
  onMajor: (major: Major | null) => void;
  updateFilters: (patch: Filters) => void;
  clearFilters: () => void;
  /** Also shows closed postings again. */
  resetFilters: () => void;
  favoriteIds: string[];
  applications: Application[];
  compared: string[];
  now: Date;
  stats: Stats;
  onCompare: (id: string) => void;
  onResetCompare: () => void;
  onOpen: (p: Posting) => void;
  /** Settles once it is saved or has failed. */
  onFavorite: (id: string) => Promise<void>;
  onPlanner: () => void;
};

/** Takes the eye and the keyboard to the first bookmark in the list; false when no row is on screen. */
function pointAtBookmark(): boolean {
  // Not checkVisibility(): Safari before 17.4 does not have it.
  const button = [...document.querySelectorAll<HTMLElement>(".posting-row > .row-control:last-child button")].find(
    el => el.getClientRects().length > 0,
  );
  if (!button) return false;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  button.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  button.focus({ preventScroll: true });
  const ring = "2px solid var(--focus-ring-color)";
  button.animate([{ outline: ring }, { outline: ring }], { duration: 2_500 });
  return true;
}

/** For the buttons of the empty list, which go away once postings are back. */
function andFocusTab(action: () => void): () => void {
  return () => {
    const returnFocus = holdFocus();
    action();
    returnFocus(currentTab);
  };
}

/** Taking a posting out of the saved list removes its row: the focus goes to the bookmark that takes its place. */
async function focusNextBookmark(save: () => Promise<void>): Promise<void> {
  const bookmarks = () => [...document.querySelectorAll<HTMLElement>(".posting-row > .row-control:last-child button")];
  const index = bookmarks().findIndex(b => b === document.activeElement);
  const returnFocus = holdFocus();
  // The row goes only once the server has answered, however long that takes.
  await save();
  if (index < 0) return;
  returnFocus(() => {
    const left = bookmarks();
    return left[Math.min(index, left.length - 1)] ?? currentTab();
  });
}

export const PostingsView = memo(function PostingsView(props: Props): React.ReactElement {
  const { postings, favoriteIds, now, bodySearch, updateFilters, major, filters: rawFilters } = props;
  const textMatchIds = bodySearch.ids;
  // Ignore URL filter values absent from the loaded options, and default to deadline order as in the demo.
  const filters = useMemo<Filters>(() => {
    const sanitized = sanitizeFiltersForPostings(rawFilters, postings);
    return { ...sanitized, sort: sanitized.sort || DEFAULT_POSTING_SORT };
  }, [rawFilters, postings]);
  const resetKey = JSON.stringify(filters);
  const pause = useMemo(() => betweenRounds(postings, now), [postings, now]);
  const handleSelectWhen = useCallback((when: When) => startTransition(() => updateFilters({ when })), [updateFilters]);
  const filtered = useMemo(
    () => queryPostings(postings, filters, { favoriteIds, major, now, textMatchIds }),
    [postings, filters, favoriteIds, major, now, textMatchIds],
  );
  const whenCounts = useMemo(
    () => countByWhen(postings, filters, { favoriteIds, major, now, textMatchIds }),
    [postings, filters, favoriteIds, major, now, textMatchIds],
  );
  // Closed postings that would be here. Between rounds that is all of them, and the empty list has to say why.
  const hiddenClosed = useMemo(
    () =>
      filters.closed !== "hide" || filtered.length > 0
        ? 0
        : queryPostings(postings, { ...filters, closed: "" }, { favoriteIds, major, now, textMatchIds }).length,
    [postings, filters, filtered.length, favoriteIds, major, now, textMatchIds],
  );
  const unclassified = useMemo(
    () => countUnclassified(postings, filters, { favoriteIds, major, now, textMatchIds }),
    [postings, filters, favoriteIds, major, now, textMatchIds],
  );
  // With a major chosen and other-major postings hidden, show how many there are in all, and the narrower count.
  const majorCounts = useMemo(() => {
    if (!major) return null;
    const options = { favoriteIds, major, now, textMatchIds };
    return {
      all: queryPostings(postings, { ...filters, mine: "", others: "" }, options).length,
      related: queryPostings(postings, { ...filters, mine: "true", others: "" }, options).length,
    };
  }, [postings, filters, favoriteIds, major, now, textMatchIds]);
  // Checkboxes stay out of the rows until asked for; a selection made earlier keeps them.
  const [pickingAsked, setPickingAsked] = useState(false);
  const isPicking = pickingAsked || props.compared.length > 0;
  const togglePicking = () => {
    setPickingAsked(!isPicking);
    if (isPicking) props.onResetCompare();
  };
  const showTerm = useMemo(() => new Set(filtered.map(p => p.term)).size > 1, [filtered]);
  const savedView = filters.saved === "true";
  const rowProps: RowProps = {
    isPicking,
    showTerm,
    sortFact: SORT_FACTS[filters.sort ?? ""],
    postings: filtered,
    applications: props.applications,
    favoriteIds,
    compared: props.compared,
    now,
    major: props.major,
    onCompare: props.onCompare,
    onOpen: props.onOpen,
    onFavorite: id => {
      if (savedView) void focusNextBookmark(() => props.onFavorite(id));
      else void props.onFavorite(id);
    },
  };
  const majorRef = useRef<HTMLButtonElement>(null);
  const handleStep = (step: StartStep) => {
    if (step === "rules") props.onPlanner();
    else if (step === "favorite") {
      // Filters can leave the list without a bookmark. The student did not ask to see closed postings, so those stay
      // hidden; when they are all there is, the empty list offers them.
      if (!pointAtBookmark()) props.clearFilters();
    } else {
      majorRef.current?.focus();
      majorRef.current?.click();
    }
  };
  const savedEmpty = savedView && favoriteIds.length === 0;
  const savedFiltered = savedView && favoriteIds.length > 0;
  const hasSearchOrFilter = Boolean(
    filters.q ||
      filters.when ||
      filters.role ||
      filters.term ||
      filters.location ||
      filters.scope ||
      filters.duration ||
      filters.stipend ||
      filters.closed === "hide" ||
      filters.mine === "true",
  );
  const hiddenByMajorOnly = savedFiltered && !hasSearchOrFilter && Boolean(props.major) && filters.others === "hide";
  // An application in progress always matters; what "모집 중" leaves out matters only while that tab is open.
  const showNote = props.stats.hasActive || (filters.when === "open" && props.stats.unknown > 0);
  return (
    <VStack gap={4}>
      {!savedView && (
        <GettingStarted
          hasMajor={Boolean(major)}
          hasFavorite={favoriteIds.length > 0}
          hasApplication={props.applications.length > 0}
          onStep={handleStep}
        />
      )}
      {/* With nothing saved yet the counts and filters have nothing to act on, so the empty state comes first. */}
      {/* Between rounds every posting has closed; say so, so an all-closed list does not look broken. */}
      {pause && !savedView && (
        <Banner
          status="info"
          title="지금은 모집 중인 회차가 없어요"
          description={`${pause.lastTerm} 모집이 모두 끝났어요. 다음 회차 공고가 HY-WEP에 올라오면 확인해서 이곳에 모아 둘게요.${filters.closed === "hide" ? "" : " 지난 공고는 아래에서 계속 볼 수 있어요."}`}
          collapsible={false}
        />
      )}
      {!savedEmpty && (
        <>
          <ListFilters
            postings={postings}
            filters={filters}
            updateFilters={props.updateFilters}
            major={props.major}
            onMajor={props.onMajor}
            majorCounts={majorCounts}
            favoriteIds={favoriteIds}
            majorRef={majorRef}
            now={now}
          />
          <VStack gap={2}>
            <div className="status-bar">
              <StatusTabs counts={whenCounts} when={filters.when} onSelect={handleSelectWhen} />
              {bodySearch.status === "searching" && filtered.length > 0 && (
                <span className="search-pending" role="status">
                  원문 검색 중
                </span>
              )}
              <button type="button" className="picking-toggle" onClick={togglePicking}>
                <GitCompareArrows size={16} aria-hidden="true" />
                <span>{isPicking ? "비교 끝내기" : "비교하기"}</span>
              </button>
            </div>
            {showNote && <Text type="supporting">{openCardNote(props.stats)}</Text>}
            {unclassified > 0 && (
              <Text type="supporting">분류를 확인 중인 공고 {unclassified}건은 이 조건에서 빠져 있어요.</Text>
            )}
            {(bodySearch.status === "failed" || bodySearch.status === "stale") && (
              <HStack gap={2} align="center" wrap="wrap" role="alert">
                <Text type="supporting">
                  {bodySearch.status === "stale"
                    ? "원문 검색 결과가 최신이 아니라서 빠진 공고가 있을 수 있어요."
                    : "원문 검색에 실패해 회사명, 공고명, 부서명에서만 찾았어요."}
                </Text>
                <Button variant="secondary" size="sm" label="다시 시도" onClick={bodySearch.retry} />
              </HStack>
            )}
          </VStack>
        </>
      )}
      {filtered.length === 0 && bodySearch.status === "searching" ? (
        <Text type="supporting" role="status">
          공고 원문에서 찾는 중…
        </Text>
      ) : filtered.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={
            hiddenClosed
              ? "마감된 공고만 있어 숨겼어요"
              : savedEmpty
                ? "저장한 관심 공고가 없어요"
                : savedFiltered
                  ? "조건에 맞는 관심 공고가 없어요"
                  : postings.length
                    ? "조건에 맞는 공고가 없어요"
                    : "아직 모인 공고가 없어요"
          }
          description={
            hiddenClosed
              ? `"마감된 공고 숨기기"가 켜져 있어 ${hiddenClosed}건이 보이지 않아요.`
              : savedEmpty
                ? "마음에 드는 공고의 북마크를 눌러 모아보세요."
                : hiddenByMajorOnly
                  ? "선택한 전공 대상에 해당하지 않는 관심 공고가 숨겨져 있어요."
                  : savedFiltered
                    ? "검색어나 필터를 초기화하면 저장한 관심 공고를 다시 볼 수 있어요."
                    : postings.length
                      ? "검색어나 필터를 바꿔 다시 찾아보세요."
                      : "HY-WEP에 공고가 올라오면 확인해서 이곳에 모아 둘게요."
          }
          actions={
            hiddenClosed ? (
              <Button
                variant="secondary"
                label="마감된 공고도 보기"
                onClick={andFocusTab(() => props.updateFilters({ closed: "" }))}
              />
            ) : hiddenByMajorOnly ? (
              <Button
                variant="secondary"
                label="다른 전공 대상도 보기"
                onClick={andFocusTab(() => props.updateFilters({ others: "" }))}
              />
            ) : savedFiltered ? (
              <Button
                variant="secondary"
                label="필터 초기화"
                onClick={andFocusTab(() =>
                  props.updateFilters({
                    q: "",
                    when: "",
                    role: "",
                    term: "",
                    location: "",
                    scope: "",
                    duration: "",
                    stipend: "",
                    mine: "",
                    others: "",
                    closed: "",
                  }),
                )}
              />
            ) : savedView || postings.length ? (
              <Button variant="secondary" label="전체 공고 보기" onClick={andFocusTab(props.resetFilters)} />
            ) : undefined
          }
        />
      ) : filters.sort === "deadline" ? (
        <DeadlineGroups {...rowProps} />
      ) : (
        // Reset "더 보기" back to 20 whenever filters change without unmounting existing card/row fibers.
        <PostingResults resetKey={resetKey} {...rowProps} />
      )}
      <Text type="supporting">
        지원 전 원문의 모집 상태와 자격사항을 꼭 확인해 주세요. 일정상 지원 가능 여부는 실제 지원을 보장하지 않습니다.
      </Text>
    </VStack>
  );
});
