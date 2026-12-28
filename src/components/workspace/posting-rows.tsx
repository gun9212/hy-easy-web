"use client";

import { memo } from "react";
import { Text } from "@astryxdesign/core/Text";
import { eligibility, isNewPosting, type Posting } from "@/lib/domain";
import { periodMonths } from "@/lib/filter-options";
import { competitionRatio, postedShort, roleLabel } from "@/lib/posting-format";
import {
  BookmarkButton,
  CompareBox,
  DeadlineBadge,
  MajorFitBadge,
  StipendAmount,
  type RowProps,
  type SortFact,
} from "./posting-row-parts";

type ItemProps = Omit<RowProps, "postings" | "compared" | "favoriteIds"> & {
  posting: Posting;
  checked: boolean;
  saved: boolean;
};

/** The figure the list is sorted by, so the order explains itself; nothing for the other sorts. */
function sortFactLine(posting: Posting, fact: SortFact | undefined, now: Date): string | null {
  if (fact === "competition") return `${competitionRatio(posting)}, 지원 ${posting.applicants ?? "-"}명`;
  if (fact === "posted") {
    const posted = postedShort(posting, now);
    return posted && `${posted} 등록`;
  }
  return null;
}

const PostingRow = memo(function PostingRow({ posting: p, ...props }: ItemProps): React.ReactElement {
  const closed = eligibility(p, props.applications, props.now).status === "closed";
  const months = periodMonths(p.period);
  const sortFact = sortFactLine(p, props.sortFact, props.now);
  const meta = [
    p.recruitment === "unknown" && !closed ? "모집 확인 필요" : "",
    roleLabel(p),
    props.showTerm ? p.term : "",
    months === null ? "" : `${months}개월`,
    p.location || "지역 미기재",
  ].filter(Boolean);
  return (
    <li className="posting-row" data-closed={closed ? "" : undefined}>
      {props.isPicking && <CompareBox posting={p} checked={props.checked} onCompare={props.onCompare} />}
      <span className="posting-row-mark">
        <DeadlineBadge posting={p} applications={props.applications} now={props.now} hasTimeToday />
      </span>
      <div className="posting-row-main">
        <div className="posting-row-title">
          <button type="button" className="row-link" onClick={() => props.onOpen(p)}>
            {p.title}
          </button>
          {isNewPosting(p, props.now) && <span className="new-mark">신규</span>}
          <MajorFitBadge posting={p} major={props.major} />
        </div>
        <div className="posting-row-meta">
          <b>{p.company}</b>
          {meta.map((value, i) => (
            <span key={i}>{value}</span>
          ))}
        </div>
        {p.classification?.summary && (
          <Text size="sm" color="secondary" maxLines={1}>
            {p.classification.summary}
          </Text>
        )}
      </div>
      <div className="posting-row-aside">
        <StipendAmount posting={p} />
        {sortFact && <span className="posting-row-fact">{sortFact}</span>}
      </div>
      {!props.hideBookmark && <BookmarkButton posting={p} saved={props.saved} onFavorite={props.onFavorite} />}
    </li>
  );
});

/** One row per posting for every width; CSS moves the deadline and the pay above the title where the list is narrow. */
export function PostingRows({ postings, compared, favoriteIds, ...props }: RowProps): React.ReactElement {
  return (
    <ul className="posting-rows" data-picking={props.isPicking ? "" : undefined}>
      {postings.map(p => (
        <PostingRow
          key={p.id}
          {...props}
          posting={p}
          checked={compared.includes(p.id)}
          saved={favoriteIds.includes(p.id)}
        />
      ))}
    </ul>
  );
}
