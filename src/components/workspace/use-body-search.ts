"use client";

import { useCallback, useEffect, useState } from "react";
import { SEARCH_RULE, searchQuery } from "@/lib/domain";
import { MAX_SEARCH_QUERY_CHARS } from "@/lib/posting-body";
import { LIST_REFRESH_GAP_MS } from "@/lib/posting-sync";
import { leaveIfSessionEnded } from "./session-end";
import type { Mode } from "./use-personal";

/** Wait this long after the last keystroke before asking the server. */
const SEARCH_DEBOUNCE_MS = 250;
/** After an answer about other source texts than the list on screen: ask again once the list may sync again. */
const RECHECK_DELAY_MS = LIST_REFRESH_GAP_MS + 500;
const MAX_RECHECKS = 2;

export type BodySearch = {
  /** Ids the server matched; null in demo mode, with no query, and until (or unless) the answer arrives. */
  ids: ReadonlySet<string> | null;
  /** "stale": the server answered about other source texts than the list on screen, or by an older search rule. */
  status: "idle" | "searching" | "done" | "stale" | "failed";
  retry: () => void;
};

/** One answer. Without `key` it is provisional: its ids are shown while the question is asked again. */
type Result = { query: string; key?: string; ids: ReadonlySet<string> | null; isStale?: boolean };

/**
 * Ids of postings whose source texts or attachment text match the search box, from the server (the synced list has
 * no source texts). Company, title and department still match in the browser at once; these ids are added when the
 * answer arrives. A failed request is reported, so a short result list is not taken for the whole answer.
 *
 * `version` (textVersionOf) names the source texts on screen: when a sync changes them the same words are searched
 * again, with the earlier ids shown until then. The server names the version it searched. If that is another one, the
 * list is behind: `refreshList` brings it up to date, which searches again, and the question is repeated a few times in
 * case it does not.
 */
export function useBodySearch(mode: Mode, q: string | undefined, version: string, refreshList: () => void): BodySearch {
  const query = mode === "demo" ? "" : searchQuery(q).slice(0, MAX_SEARCH_QUERY_CHARS);
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt}|${version}|${query}`;

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const ask = async (recheck: number): Promise<void> => {
      let response: Response;
      let data: { ids?: unknown; version?: unknown; rule?: unknown } | null;
      try {
        response = await fetch("/api/postings/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: query }),
          cache: "no-store",
          signal: controller.signal,
        });
        data = (await response.json().catch(() => null)) as typeof data;
      } catch {
        // Aborted by the next keystroke (nothing to report), or offline.
        if (!controller.signal.aborted) setResult({ query, key, ids: null });
        return;
      }
      if (controller.signal.aborted) return;
      if (!response.ok && leaveIfSessionEnded(response.status, data)) return;
      if (!response.ok || !Array.isArray(data?.ids)) return setResult({ query, key, ids: null });
      const ids = new Set(data.ids.map(String));
      // While a deploy is under way an older version may answer, which can miss postings that this one would find.
      if (data.rule !== SEARCH_RULE) return setResult({ query, key, ids, isStale: true });
      if (typeof data.version !== "string" || data.version === version) return setResult({ query, key, ids });
      if (recheck === MAX_RECHECKS) return setResult({ query, key, ids, isStale: true });
      setResult({ query, ids });
      // Once the list is up to date `version` changes and this starts over. Asked each time: right after a sync the
      // first request is skipped, and the next one comes late enough to run.
      refreshList();
      timer = setTimeout(() => void ask(recheck + 1), RECHECK_DELAY_MS);
    };
    timer = setTimeout(() => void ask(0), SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, version, key, refreshList]);

  const retry = useCallback(() => setAttempt(a => a + 1), []);
  const answer = result && result.query === query ? result : null;
  return { ids: query ? (answer?.ids ?? null) : null, status: statusOf(query, key, answer), retry };
}

function statusOf(query: string, key: string, answer: Result | null): BodySearch["status"] {
  if (!query) return "idle";
  if (answer?.key !== key) return "searching";
  if (!answer.ids) return "failed";
  return answer.isStale ? "stale" : "done";
}
