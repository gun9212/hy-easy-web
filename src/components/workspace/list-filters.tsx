"use client";

// Search, filter selects, the major checkboxes and the sort control above the postings.
import { ListFilter } from "lucide-react";
import { memo, startTransition, useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  MAX_SEARCH_QUERY_CHARS,
  POSTING_SORT_KEYS,
  RECRUIT_SCOPE_LABELS,
  type Filters,
  type Posting,
} from "@/lib/domain";
import { ALL_TERMS, filterMenus, roleOptions, termMenu, type Option } from "@/lib/filter-options";
import { queryPostings } from "@/lib/posting-query";
import { SEOUL_COLLEGES, isMajor, type Major } from "@/lib/majors";

/** Counts behind the major options: without the major restriction, and with "내 전공 관련만". */
export type MajorCounts = { all: number; related: number };

type Props = {
  postings: Posting[];
  filters: Filters;
  updateFilters: (patch: Filters) => void;
  major: Major | null;
  onMajor: (major: Major | null) => void;
  majorCounts: MajorCounts | null;
  favoriteIds: string[];
  /** The major selector, so the first-steps guide can open it. */
  majorRef: React.Ref<HTMLButtonElement>;
  now: Date;
};

const SORT_LABELS: Record<(typeof POSTING_SORT_KEYS)[number], string> = {
  deadline: "마감순",
  stipend: "실습지원비순",
  latest: "최신순",
  "competition-high": "경쟁률 높은순",
  "competition-low": "경쟁률 낮은순",
  "applicants-high": "지원자 많은순",
  "applicants-low": "지원자 적은순",
};
const SORT_OPTIONS = POSTING_SORT_KEYS.map(value => ({ value, label: SORT_LABELS[value] }));
const SCOPE_OPTIONS = (["hanyang", "others"] as const).map(s => [s, RECRUIT_SCOPE_LABELS[s]] as const);
const MAJOR_OPTIONS = SEOUL_COLLEGES.map(c => ({
  type: "section" as const,
  title: c.college,
  options: c.majors.map(m => ({ value: m, label: m })),
}));

function toOptions(options: readonly Option[]): { value: string; label: string }[] {
  return options.map(([value, label]) => ({ value, label }));
}

function Filter(props: {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (v: string) => void;
  /** What the empty choice means, when it is not "all". */
  placeholder?: string;
}) {
  return (
    <Selector
      label={props.label}
      isLabelHidden
      placeholder={props.placeholder ?? `${props.label} 전체`}
      options={toOptions(props.options)}
      value={props.value || null}
      onChange={v => props.onChange(v ?? "")}
      hasClear
    />
  );
}

function Checks({ filters, updateFilters, majorCounts }: Pick<Props, "filters" | "updateFilters" | "majorCounts">) {
  if (!majorCounts) return null;
  return (
    <HStack gap={3} align="center" wrap="wrap">
      <CheckboxInput
        label={`내 전공 관련만 (${majorCounts.related})`}
        value={filters.mine === "true"}
        onChange={checked => updateFilters({ mine: checked ? "true" : "" })}
      />
      <CheckboxInput
        label="다른 전공 대상 숨기기"
        value={filters.others === "hide"}
        onChange={checked => updateFilters({ others: checked ? "hide" : "" })}
      />
    </HStack>
  );
}

/** Filters behind "필터": how many are set, so the button can say so. */
function extraCount(filters: Filters): number {
  return (
    [filters.term, filters.location, filters.scope, filters.duration, filters.stipend].filter(Boolean).length +
    (filters.mine === "true" ? 1 : 0) +
    (filters.others === "hide" ? 1 : 0) +
    (filters.closed === "hide" ? 1 : 0)
  );
}

/** One row (search, major, role, sort); the rest opens under "필터". */
export const ListFilters = memo(function ListFilters(props: Props): React.ReactElement {
  const { postings, filters, updateFilters, majorCounts, major, onMajor, majorRef, favoriteIds, now } = props;
  const { term, saved, closed, location, duration, stipend } = filters;
  const terms = useMemo(
    () => termMenu(queryPostings(postings, { term: ALL_TERMS, saved, closed }, { favoriteIds, now }), term),
    [postings, term, saved, closed, favoriteIds, now],
  );
  // Past rounds stay in the list data, so the menus count only the postings the list draws from.
  const listed = useMemo(
    () => queryPostings(postings, { term, saved, closed }, { favoriteIds, now }),
    [postings, term, saved, closed, favoriteIds, now],
  );
  const roles = useMemo(() => roleOptions(listed), [listed]);
  const menus = useMemo(
    () => filterMenus(listed, { location, duration, stipend }),
    [listed, location, duration, stipend],
  );
  const active = extraCount(filters);
  // Hiding closed postings is a standing preference, so on its own it does not unfold the panel on every visit.
  const [isOpen, setIsOpen] = useState(active > (filters.closed === "hide" ? 1 : 0));
  const currentSort = filters.sort || "deadline";
  const [pendingSort, setPendingSort] = useState<string | null>(null);
  if (pendingSort !== null && pendingSort === currentSort) {
    setPendingSort(null);
  }
  return (
    <VStack gap={3}>
      <div className="list-filters">
        <TextInput
          type="search"
          htmlName="q"
          autoComplete="off"
          ref={el => {
            if (el) el.maxLength = MAX_SEARCH_QUERY_CHARS;
          }}
          label="회사, 공고명, 업무로 검색"
          isLabelHidden
          placeholder="회사, 공고명, 업무로 검색"
          value={(filters.q ?? "").slice(0, MAX_SEARCH_QUERY_CHARS)}
          onChange={q => updateFilters({ q: q.slice(0, MAX_SEARCH_QUERY_CHARS) })}
          hasClear
          containerClassName="list-search"
        />
        <Selector
          ref={majorRef}
          label="내 전공"
          isLabelHidden
          placeholder="내 전공"
          options={MAJOR_OPTIONS}
          value={major ?? null}
          onChange={v => onMajor(isMajor(v) ? v : null)}
          hasSearch
          searchPlaceholder="전공 검색"
          hasClear
        />
        <Filter
          label="직군"
          value={filters.role ?? ""}
          options={roles}
          placeholder="직군"
          onChange={role => startTransition(() => updateFilters({ role }))}
        />
        <Selector
          label="공고 정렬"
          isLabelHidden
          options={SORT_OPTIONS}
          value={pendingSort ?? currentSort}
          onChange={sort => {
            if (!sort) return;
            setPendingSort(sort);
            startTransition(() => updateFilters({ sort }));
          }}
        />
        <Button
          variant="secondary"
          icon={<ListFilter size={16} className="filter-icon" />}
          label={active ? `필터 (${active})` : "필터"}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(open => !open)}
        />
      </div>
      {isOpen && (
        <HStack gap={2} align="center" wrap="wrap">
          <Filter
            label="학기"
            value={filters.term ?? ""}
            options={terms}
            // Saved postings of every round are listed.
            placeholder={saved === "true" ? undefined : "현재 모집 회차"}
            onChange={term => startTransition(() => updateFilters({ term }))}
          />
          <Filter
            label="지역"
            value={filters.location ?? ""}
            options={menus.regions}
            onChange={location => startTransition(() => updateFilters({ location }))}
          />
          <Filter
            label="모집 범위"
            value={filters.scope ?? ""}
            options={SCOPE_OPTIONS}
            onChange={scope => startTransition(() => updateFilters({ scope }))}
          />
          <Filter
            label="실습 기간"
            value={filters.duration ?? ""}
            options={menus.durations}
            onChange={duration => startTransition(() => updateFilters({ duration }))}
          />
          <Filter
            label="실습지원비"
            value={filters.stipend ?? ""}
            options={menus.stipends}
            onChange={stipend => startTransition(() => updateFilters({ stipend }))}
          />
          <CheckboxInput
            label="마감된 공고 숨기기"
            value={filters.closed === "hide"}
            onChange={checked => startTransition(() => updateFilters({ closed: checked ? "hide" : "" }))}
          />
          <Checks filters={filters} updateFilters={updateFilters} majorCounts={majorCounts} />
        </HStack>
      )}
    </VStack>
  );
});
