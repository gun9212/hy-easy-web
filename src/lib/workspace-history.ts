import type { Filters } from "./domain";

export type WorkspaceView = "postings" | "saved" | "planner";

export function viewOfFilters(filters: Filters): WorkspaceView {
  if (filters.saved === "planner") return "planner";
  return filters.saved === "true" ? "saved" : "postings";
}

/**
 * The filters as a URL. The search text stays out: URLs end up in history, shared links and request logs. So does
 * hiding closed postings, which the browser remembers by itself (use-hide-closed.ts).
 */
export function searchOfFilters(filters: Filters): string {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value && key !== "q" && key !== "closed") params.set(key, value);
  });
  return params.size ? `?${params}` : "";
}

/**
 * Primary view transitions (postings <-> saved <-> planner), opening a posting detail and top-level "when" shortcuts push a browser
 * history entry so Back returns to the previous screen; incremental search typing and filter tweaks replace
 * the current entry instead of flooding the history stack.
 */
export function shouldPushHistory(prev: Filters, next: Filters): boolean {
  if (viewOfFilters(prev) !== viewOfFilters(next)) return true;
  // Opening a posting detail is a step Back should undo; closing it goes back instead (see Workspace).
  if (!prev.open && next.open) return true;
  if ((prev.q ?? "") !== (next.q ?? "")) return false;
  if ((prev.when ?? "") !== (next.when ?? "")) return true;
  return false;
}
