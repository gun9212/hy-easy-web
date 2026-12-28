"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Posting } from "@/lib/domain";
import {
  applyPostingSyncOutcome,
  LIST_REFRESH_GAP_MS,
  parseSyncResponse,
  syncBrowserPostings,
  SyncHttpError,
  type PostingsViewState,
  type SyncResponse,
} from "@/lib/posting-sync";
import { sendRequest, UserError } from "@/lib/user-error";
import { SESSION_CODES } from "@/lib/viewer";
import { clearBrowserPostings } from "./clear-postings";
import { leaveIfSessionEnded } from "./session-end";
import { readStoredPostings, writeStoredPostings } from "./posting-store";
import type { Mode } from "./use-personal";
import { clearLoadedPostingBodies } from "./use-posting-bodies";

/** An open tab checks for changes this often while visible (the collector runs every ten minutes). */
const REFRESH_INTERVAL_MS = 10 * 60_000;
/** Returning to the tab re-checks only if the last check is at least this old (the server caches for a minute). */
const MIN_REFRESH_GAP_MS = 60_000;

export type PostingsState = PostingsViewState;

async function fetchSync(since: string | null, viewerId: string | null): Promise<SyncResponse> {
  const response = await sendRequest(`/api/postings/sync${since ? `?since=${encodeURIComponent(since)}` : ""}`, {
    cache: "no-store",
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    leaveIfSessionEnded(response.status, data);
    throw new SyncHttpError(
      response.status,
      (data as { error?: string } | null)?.error ?? "공고를 불러오지 못했습니다.",
    );
  }
  const reply = parseSyncResponse(data);
  if (!reply) throw new UserError("공고 목록을 제대로 받지 못했습니다. 잠시 후 다시 시도해 주세요.");
  if (viewerId && reply.viewer && reply.viewer !== viewerId) {
    // Someone else signed in from another tab; this page still holds the first student's records.
    leaveIfSessionEnded(409, { code: SESSION_CODES.otherViewer });
    throw new UserError("다른 계정으로 로그인되어 있어 페이지를 다시 불러옵니다.");
  }
  return reply;
}

/**
 * Demo mode uses the postings it was given. Live mode verifies school eligibility with `/api/postings/sync`
 * before rendering any cached postings, clears both screen state and IndexedDB on 401/403, and keeps an open
 * tab current every ten minutes while visible or when the student returns to the tab. `refresh` syncs at once, unless one
 * ran seconds ago; `retry` is for a student who asks again after a failure.
 */
export function usePostings(
  mode: Mode,
  initial: Posting[] | null,
  viewerId: string | null,
): PostingsState & { refresh: () => void; retry: () => void } {
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);
  const retryRef = useRef<() => void>(() => {});
  const retry = useCallback(() => retryRef.current(), []);
  const [state, setState] = useState<PostingsState>({
    postings: initial ?? [],
    ready: mode === "demo" || initial !== null,
    lastCheckedAt: null,
    error: "",
  });
  useEffect(() => {
    if (mode === "demo" || initial !== null) return;
    let cancelled = false;
    let running = false;
    let lastRun = 0;
    const run = () => {
      if (running || cancelled) return;
      running = true;
      lastRun = Date.now();
      syncBrowserPostings({
        readStored: readStoredPostings,
        writeStored: writeStoredPostings,
        clearStored: clearBrowserPostings,
        clearBodies: clearLoadedPostingBodies,
        fetchSync: since => fetchSync(since, viewerId),
      })
        .then(outcome => {
          if (cancelled) return;
          setState(prev => applyPostingSyncOutcome(prev, outcome));
        })
        .finally(() => {
          running = false;
        });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastRun >= MIN_REFRESH_GAP_MS) run();
    };
    refreshRef.current = () => {
      if (Date.now() - lastRun >= LIST_REFRESH_GAP_MS) run();
    };
    retryRef.current = () => {
      if (cancelled) return;
      // Also while a check is already running: its answer is the one the student is waiting for.
      setState(prev => ({ ...prev, ready: prev.postings.length > 0, error: "" }));
      run();
    };
    run();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      refreshRef.current = () => {};
      retryRef.current = () => {};
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [mode, initial, viewerId]);
  return { ...state, refresh, retry };
}
