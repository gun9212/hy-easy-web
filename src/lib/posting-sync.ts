// Incremental posting sync. The browser keeps a copy of the posting list; the server sends only postings changed
// since that copy (list copies without the long texts, see posting-body.ts), plus the live fields that change without a content change (applicant counts) and the id list
// that tells the browser which postings are gone.
import type { Posting } from "./domain";
import { toListPosting } from "./posting-body";
import { UserError, userMessage } from "./user-error";

/** Changes are re-sent from a little before the browser's copy, so a write racing the last sync is not missed. */
export const SYNC_OVERLAP_MS = 5 * 60_000;
/** A search that finds the list on screen behind has it synced, at most this often. */
export const LIST_REFRESH_GAP_MS = 5_000;

/** [posting id, live applicant count, per-posting lastCheckedAt], in display order (newest first). */
export type LiveRow = [string, number | null, string?];
export type SyncResponse = {
  full: boolean;
  postings: Posting[];
  live: LiveRow[];
  syncedAt: string | null;
  lastCheckedAt: string | null;
  /** textVersionOf the server's postings: the browser's copy must come to the same, or it missed a change. */
  version?: string;
  /** Whose session answered, so a tab opened for another account notices (added by the route). */
  viewer?: string;
};

const hasId = (value: unknown): value is { id: string } =>
  typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string";

/** Whether a stored posting is intact: every copy pickCachedPosting writes has these fields. */
export function isStoredPosting(value: unknown): value is Posting {
  if (!hasId(value)) return false;
  const p = value as { [K in keyof Posting]?: unknown };
  return [p.stipend, p.deadline].every(v => typeof v === "object" && v !== null) && Array.isArray(p.events);
}

/** mergeSync writes these values into the list. JSON turns a missing check time into null, which keeps the old one. */
function isLiveRow(row: unknown): boolean {
  if (!Array.isArray(row)) return false;
  const [id, applicants, lastCheckedAt] = row as unknown[];
  return (
    typeof id === "string" &&
    (applicants === null || typeof applicants === "number") &&
    (lastCheckedAt === undefined || lastCheckedAt === null || typeof lastCheckedAt === "string")
  );
}

/**
 * The sync reply, or null if it is not one (a cut-off body, or a page from something in between). Postings only need
 * an id here: one odd field in one posting must not stop the list for everyone.
 */
export function parseSyncResponse(value: unknown): SyncResponse | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as { [K in keyof SyncResponse | "complete"]?: unknown };
  const textOrNull = (v: unknown) => v === null || typeof v === "string";
  const valid =
    typeof reply.full === "boolean" &&
    // The list always comes whole. One that says it is not would empty or shorten the saved list.
    reply.complete !== false &&
    Array.isArray(reply.postings) &&
    reply.postings.every(hasId) &&
    Array.isArray(reply.live) &&
    reply.live.every(isLiveRow) &&
    textOrNull(reply.syncedAt) &&
    textOrNull(reply.lastCheckedAt) &&
    (reply.version === undefined || typeof reply.version === "string");
  return valid ? (value as SyncResponse) : null;
}

const changedAtOf = (p: Posting): string => p.changedAt ?? p.updatedAt;

/**
 * Names the source texts of a set of postings: it changes when any posting is added, removed or edited, whatever the
 * order the edits arrive in, and not with applicant counts or check times. The browser and the search route compute it
 * the same way, so each can tell whether the other is looking at the same texts.
 */
export function textVersionOf(postings: readonly Posting[]): string {
  // FNV-1a over the sorted lines, twice with different seeds: 64 bits, enough to tell versions apart.
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (const line of postings.map(p => `${p.id}|${changedAtOf(p)}`).sort()) {
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193);
      b = Math.imul(b ^ code, 0x01000193);
    }
  }
  return `${postings.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

function latest(values: string[]): string | null {
  return values.reduce<string | null>((max, v) => (max === null || v > max ? v : max), null);
}

/** Builds the reply for a browser whose copy is as of `since` (null or invalid: send everything). */
export function buildSync(all: Posting[], since: string | null): SyncResponse {
  const sinceMs = since ? Date.parse(since) : NaN;
  const full = Number.isNaN(sinceMs);
  const changed = full ? all : all.filter(p => Date.parse(changedAtOf(p)) > sinceMs - SYNC_OVERLAP_MS);
  // List copies only: the long texts are fetched per posting when a detail or comparison opens.
  const postings = changed.map(toListPosting);
  return {
    full,
    postings,
    live: all.map(p => [p.id, p.applicants, p.lastCheckedAt]),
    syncedAt: latest(all.map(changedAtOf)),
    lastCheckedAt: latest(all.map(p => p.lastCheckedAt)),
    version: textVersionOf(all),
  };
}

/**
 * Applies a sync reply to the browser's copy. Returns null when the copy cannot be repaired from the reply
 * (a posting the browser never had and the reply did not include), so the caller asks for everything instead.
 */
export function mergeSync(cached: Posting[], reply: SyncResponse): Posting[] | null {
  const byId = new Map(cached.map(p => [p.id, p]));
  reply.postings.forEach(p => byId.set(p.id, p));
  const merged: Posting[] = [];
  for (const [id, applicants, lastCheckedAt] of reply.live) {
    const posting = byId.get(id);
    if (!posting) return null;
    const nextCheckedAt = lastCheckedAt ?? posting.lastCheckedAt;
    const updated =
      posting.applicants === applicants && posting.lastCheckedAt === nextCheckedAt
        ? posting
        : { ...posting, applicants, lastCheckedAt: nextCheckedAt };
    merged.push(updated);
  }
  return merged;
}

/** A posting this far behind the newest check was missing from HY-WEP's list, or could not be read. */
export const POSTING_LAG_MS = 3 * 3_600_000;
/** Longer than a weekend without collection (Friday 18:00 to Monday 09:00 is 63 hours). */
export const COLLECTOR_SILENT_MS = 72 * 3_600_000;

/**
 * For the screen only: a posting last seen open too long ago is shown as unconfirmed, not as open. Returns the same
 * array when nothing is stale, so memoized lists do not re-render.
 */
export function withFreshness(postings: Posting[], lastCheckedAt: string | null, now: Date): Posting[] {
  const newest = lastCheckedAt ? Date.parse(lastCheckedAt) : NaN;
  if (Number.isNaN(newest)) return postings;
  const silent = now.getTime() - newest > COLLECTOR_SILENT_MS;
  const isStale = (p: Posting) =>
    p.recruitment === "open" && (silent || !(newest - Date.parse(p.lastCheckedAt) <= POSTING_LAG_MS));
  if (!postings.some(isStale)) return postings;
  return postings.map(p => (isStale(p) ? { ...p, recruitment: "unknown" } : p));
}

export class SyncHttpError extends UserError {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function isAuthDeniedError(error: unknown): boolean {
  return error instanceof SyncHttpError && (error.status === 401 || error.status === 403);
}

/** `syncedAt` is null for an empty list, which is saved too: other tabs must notice that the postings are gone. */
export type StoredPostingSnapshot = { syncedAt: string | null; lastCheckedAt: string | null; postings: Posting[] };

/** A saved list as a tab read it. Every save gets a new `revision`, so the tab can tell whether another one followed. */
export type StoredPostingRead = StoredPostingSnapshot & { revision: string };

export type BrowserSyncDeps = {
  readStored: () => Promise<StoredPostingRead | null>;
  /** Saves only while the stored list is still the one with revision `basedOn` (null: none). False if it is not. */
  writeStored: (value: StoredPostingSnapshot, basedOn: string | null) => Promise<boolean>;
  clearStored: () => Promise<void>;
  /** Drops the source texts this tab holds in memory, and those still on their way. */
  clearBodies: () => void;
  fetchSync: (since: string | null) => Promise<SyncResponse>;
};

export type BrowserSyncOutcome =
  /** `notice`: shown with the list when it may not be the newest. */
  | { ok: true; postings: Posting[]; lastCheckedAt: string | null; notice?: string }
  | { ok: false; authDenied: boolean; error: string };

export type PostingsViewState = {
  postings: Posting[];
  ready: boolean;
  lastCheckedAt: string | null;
  error: string;
};

/** Applies a sync outcome to the screen state, wiping displayed postings when school access is denied (401/403). */
export function applyPostingSyncOutcome(prev: PostingsViewState, outcome: BrowserSyncOutcome): PostingsViewState {
  if (outcome.ok) {
    return {
      postings: outcome.postings,
      ready: true,
      lastCheckedAt: outcome.lastCheckedAt,
      error: outcome.notice ?? "",
    };
  }
  if (outcome.authDenied) {
    return { postings: [], ready: true, lastCheckedAt: null, error: outcome.error };
  }
  return { ...prev, ready: true, error: outcome.error };
}

/**
 * A change recorded more than SYNC_OVERLAP_MS before the browser's copy is not among the ones sent, and only the
 * version shows it. The server answers from the database as it is now (posting-cache.ts), so its version is right even
 * when its newest change time is older than the browser's: then the newest posting was removed.
 */
function missedChange(reply: SyncResponse, postings: Posting[]): boolean {
  if (reply.full || !reply.version) return false;
  return textVersionOf(postings) !== reply.version;
}

const LIST_DELAYED = "다른 탭에서도 목록을 갱신하고 있어 최신 공고가 아직 보이지 않을 수 있습니다.";

/** One round: read the saved list, ask for what changed since, save the result. */
async function syncOnce(deps: BrowserSyncDeps) {
  const stored = await deps.readStored();
  let reply = await deps.fetchSync(stored?.syncedAt ?? null);
  let postings = reply.full ? reply.postings : mergeSync(stored?.postings ?? [], reply);
  if (!postings || missedChange(reply, postings)) {
    reply = await deps.fetchSync(null);
    postings = reply.postings;
  }
  const { syncedAt, lastCheckedAt } = reply;
  // An empty list is saved as such.
  const canSave = syncedAt !== null || !postings.length;
  const saved = !canSave || (await deps.writeStored({ syncedAt, lastCheckedAt, postings }, stored?.revision ?? null));
  return { postings, lastCheckedAt, saved, isEmpty: !postings.length };
}

/**
 * Verifies school eligibility via the sync endpoint before returning any cached postings.
 * When the server denies access (401 or 403), clears IndexedDB so stale postings never remain in the browser.
 */
export async function syncBrowserPostings(deps: BrowserSyncDeps): Promise<BrowserSyncOutcome> {
  try {
    let result = await syncOnce(deps);
    // Another tab saved a list while this reply was on its way. Which of the two is newer cannot be told (removing the
    // newest posting makes the change time go back), so this one is dropped and the server asked once more.
    if (!result.saved) result = await syncOnce(deps);
    if (!result.saved) {
      // Overtaken again: show what the other tab saved, and say that it may be behind.
      const kept = await deps.readStored();
      if (!kept) throw new UserError(LIST_DELAYED);
      if (!kept.postings.length) deps.clearBodies();
      return { ok: true, postings: kept.postings, lastCheckedAt: kept.lastCheckedAt, notice: LIST_DELAYED };
    }
    // The saved list keeps its revision (other tabs compare it), so only the texts in memory go.
    if (result.isEmpty) deps.clearBodies();
    return { ok: true, postings: result.postings, lastCheckedAt: result.lastCheckedAt };
  } catch (error: unknown) {
    const authDenied = isAuthDeniedError(error);
    if (authDenied) await deps.clearStored();
    return { ok: false, authDenied, error: userMessage(error, "공고를 불러오지 못했습니다.") };
  }
}
