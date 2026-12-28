"use client";

import { useSyncExternalStore } from "react";

// "마감된 공고 숨기기" is a standing preference, not part of one view: it stays through tabs, Back and new visits. It is
// kept in this browser only and is not in the URL, so a shared link never hides postings from someone else.
const STORAGE_KEY = "hy-easy-hide-closed";
const CHANGE_EVENT = "hy-easy-hide-closed-change";
/** Kept for the visit when the browser does not let the page save. */
let unsaved: boolean | null = null;

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function readHideClosed(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveHideClosed(isHidden: boolean): void {
  if (isHidden === readHideClosed()) return;
  try {
    if (isHidden) localStorage.setItem(STORAGE_KEY, "true");
    else localStorage.removeItem(STORAGE_KEY);
    unsaved = null;
  } catch {
    unsaved = isHidden;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Off in the server's HTML; the browser puts its own value in before the postings have loaded. */
export function useHideClosed(): boolean {
  return useSyncExternalStore(subscribe, readHideClosed, () => false);
}
