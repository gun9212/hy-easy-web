"use client";

// The pieces of a posting row (posting-rows.tsx); the detail reuses the deadline.
import { Bookmark } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { eligibility, majorFit, MAJOR_FIT_LABELS, remainingDays, type Application, type Posting } from "@/lib/domain";
import type { Major } from "@/lib/majors";
import { deadlineTime, stipendParts } from "@/lib/posting-format";

/** What a row adds under the pay, matching the sort: applicants per opening, or the registration date. */
export type SortFact = "competition" | "posted";

export type RowProps = {
  postings: Posting[];
  applications: Application[];
  favoriteIds: string[];
  compared: string[];
  now: Date;
  major: Major | null;
  hideBookmark?: boolean;
  /** Compare checkboxes in front of the rows. */
  isPicking?: boolean;
  sortFact?: SortFact;
  /** Name the term, for a list that mixes several. */
  showTerm?: boolean;
  onCompare: (id: string) => void;
  onOpen: (p: Posting) => void;
  onFavorite: (id: string) => void;
};

/** The deadline as a figure: orange only inside three days, so the eye finds what closes first. */
function DayMark({ tone, label }: { tone: "soon" | "plain" | "closed"; label: string }): React.ReactElement {
  return (
    <span className="day-mark" data-tone={tone}>
      {label}
    </span>
  );
}

/** Same wording as before: 마감, 확인 필요, 오늘 마감, D-n (orange within three days). */
export function DeadlineBadge({
  posting,
  applications,
  now,
  hasTimeToday = false,
}: {
  posting: Posting;
  applications: Application[];
  now: Date;
  /** "오늘 18:00" instead of "오늘 마감", where the exact time is not shown beside it. */
  hasTimeToday?: boolean;
}) {
  if (eligibility(posting, applications, now).status === "closed") return <DayMark tone="closed" label="마감" />;
  const days = remainingDays(posting, now);
  if (days === null) return <DayMark tone="closed" label="확인 필요" />;
  if (days <= 0) {
    const time = hasTimeToday ? deadlineTime(posting) : null;
    return <DayMark tone="soon" label={time ? `오늘 ${time}` : "오늘 마감"} />;
  }
  return <DayMark tone={days <= 3 ? "soon" : "plain"} label={`D-${days}`} />;
}

export function MajorFitBadge({ posting, major }: { posting: Posting; major: Major | null }) {
  const fit = majorFit(posting, major);
  if (fit === "none") return null;
  const variant =
    fit === "stale"
      ? "warning"
      : fit === "other"
        ? "neutral"
        : fit === "required" || fit === "preferred"
          ? "green"
          : "teal";
  return <Badge variant={variant} label={MAJOR_FIT_LABELS[fit]} />;
}

/**
 * The compare checkbox and bookmark sit above the row's stretched link (see .row-link in globals.css), so they keep
 * their own clicks.
 */
export function CompareBox({
  posting,
  checked,
  onCompare,
}: {
  posting: Posting;
  checked: boolean;
  onCompare: RowProps["onCompare"];
}) {
  return (
    <span className="row-control">
      <CheckboxInput
        label={`${posting.company} ${posting.title} 비교 선택`}
        isLabelHidden
        value={checked}
        onChange={() => onCompare(posting.id)}
      />
    </span>
  );
}

export function BookmarkButton({
  posting,
  saved,
  onFavorite,
}: {
  posting: Posting;
  saved: boolean;
  onFavorite: RowProps["onFavorite"];
}) {
  return (
    <span className="row-control">
      <IconButton
        variant="ghost"
        size="sm"
        label={`${posting.company} ${posting.title} ${saved ? "관심 해제" : "관심 저장"}`}
        icon={<Bookmark size={18} fill={saved ? "currentColor" : "none"} />}
        onClick={() => onFavorite(posting.id)}
      />
    </span>
  );
}

/** "월 **224** 만원" with the amount large; the source text, dimmed and named, when the amount or unit is unknown. */
export function StipendAmount({ posting }: { posting: Posting }) {
  const parts = stipendParts(posting);
  if (!parts)
    return (
      <Text type="supporting" maxLines={1}>
        지원비 {!posting.stipend.raw || posting.stipend.raw.includes("미기재") ? "미기재" : posting.stipend.raw}
      </Text>
    );
  return (
    <HStack gap={0.5} align="end" justify="end">
      <Text type="supporting">{parts.prefix}</Text>
      <Text weight="bold" size="lg" hasTabularNumbers>
        {parts.amount}
      </Text>
      <Text type="supporting">{parts.suffix}</Text>
    </HStack>
  );
}
