"use client";

import { memo } from "react";
import type { ApplicationStatus, Filters } from "@/lib/domain";
import type { When, WhenCounts } from "@/lib/posting-query";

/** What the note under the tabs needs: an application in progress limits applying, unconfirmed postings are left out. */
export type Stats = {
  unknown: number;
  activeCompany: string | null;
  activeStatus: ApplicationStatus | null;
  hasActive: boolean;
};

const TABS: readonly { when: When; label: string }[] = [
  { when: "", label: "전체" },
  { when: "open", label: "모집 중" },
  { when: "soon", label: "마감 임박" },
  { when: "new", label: "신규" },
];

type Props = {
  counts: WhenCounts;
  when: Filters["when"];
  onSelect: (when: When) => void;
};

/** One line of counts above the list; each opens its list and keeps the search and filters above it. */
export const StatusTabs = memo(function StatusTabs({ counts, when, onSelect }: Props): React.ReactElement {
  return (
    <div className="status-tabs" role="group" aria-label="모집 상태">
      {TABS.map(tab => (
        <button
          key={tab.when}
          type="button"
          className="status-tab"
          aria-pressed={(when ?? "") === tab.when}
          onClick={() => onSelect(tab.when)}
        >
          {tab.label}{" "}
          <span className="status-count" data-urgent={tab.when === "soon" && counts.soon > 0 ? "" : undefined}>
            {counts[tab.when]}
          </span>
        </button>
      ))}
    </div>
  );
});
