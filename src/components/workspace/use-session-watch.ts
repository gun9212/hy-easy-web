"use client";

import { useEffect } from "react";
import { sealStoredPostings } from "./posting-store";
import type { Mode } from "./use-personal";

// Tabs share one session cookie, but each keeps the favorites and applications it was opened with. These messages
// tell the other tabs when that session ended or changed, so none keeps showing the previous student's records.

const CHANNEL = "hy-easy-session";
type SessionMessage = { viewer: string | null };

function openChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
}

/** This tab is already leaving. It hears its own message too, which must not replace where it is going. */
let isLeaving = false;

/** Called when the session ends: every other tab leaves the workspace. */
export function announceLogout(): void {
  isLeaving = true;
  const channel = openChannel();
  channel?.postMessage({ viewer: null } satisfies SessionMessage);
  channel?.close();
}

/** Live mode: leaves or reloads this tab when another tab signs out or signs in as someone else. */
export function useSessionWatch(mode: Mode, viewerId: string | null): void {
  useEffect(() => {
    if (mode === "demo" || !viewerId) return;
    const channel = openChannel();
    if (channel) {
      channel.onmessage = (event: MessageEvent<SessionMessage>) => {
        if (isLeaving) return;
        const viewer = event.data?.viewer;
        if (viewer === null) {
          document.body.hidden = true;
          void sealStoredPostings().finally(() => window.location.replace("/login"));
        } else if (typeof viewer === "string" && viewer !== viewerId) window.location.reload();
      };
      channel.postMessage({ viewer: viewerId } satisfies SessionMessage);
    }
    // Back after a logout can restore this page from memory exactly as it was; load it again so the server decides.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      channel?.close();
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [mode, viewerId]);
}
