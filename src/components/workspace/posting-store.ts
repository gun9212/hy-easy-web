"use client";
// The browser's copy of the posting list, kept in IndexedDB. Every call fails soft: when storage is blocked
// (private mode) or broken, the page simply loads the full list as if this were the first visit.
import { pickCachedPosting, POSTING_CACHE_VERSION } from "@/lib/posting-cache-fields";
import { isStoredPosting, type StoredPostingRead, type StoredPostingSnapshot } from "@/lib/posting-sync";

const DB_NAME = "hy-easy";
const STORE = "cache";
const KEY = "postings";
const IDB_TIMEOUT_MS = 1_500;

type Record = StoredPostingRead & { version: number };

function withTimeout<T>(promise: Promise<T>, onTimeout?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => {
      onTimeout?.();
      reject(new Error("IndexedDB timed out"));
    }, IDB_TIMEOUT_MS);
    promise.then(
      value => {
        clearTimeout(id);
        resolve(value);
      },
      error => {
        clearTimeout(id);
        reject(error);
      },
    );
  });
}

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
  let settled = false;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onblocked = () => {
      settled = true;
      reject(new Error("IndexedDB open blocked"));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    request.onerror = () => {
      settled = true;
      reject(request.error);
    };
  });
  return withTimeout(opening, () => {
    settled = true;
  });
}

/** Runs `work` in one transaction and returns the value it passed to `done`, once the transaction is complete. */
async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const db = await open();
  try {
    let tx: IDBTransaction | null = null;
    const operation = new Promise<T>((resolve, reject) => {
      let result: T;
      tx = db.transaction(STORE, mode);
      tx.oncomplete = () => resolve(result);
      // A failed request, or an error thrown in its handler, aborts the transaction.
      tx.onabort = () => reject(tx?.error ?? new Error("IndexedDB transaction aborted"));
      work(tx.objectStore(STORE), value => {
        result = value;
      });
    });
    return await withTimeout(operation, () => {
      try {
        tx?.abort();
      } catch {
        // Transaction already finished or inactive.
      }
    });
  } finally {
    db.close();
  }
}

/** Set when this page is being left because the session ended: a sync still on its way must not write again. */
let sealed = false;

/** One broken posting rejects the whole copy, so the next sync loads the full list and replaces it. */
export function isRecord(value: unknown): value is Record {
  const v = value as Partial<Record> | null;
  return Boolean(
    v &&
      v.version === POSTING_CACHE_VERSION &&
      typeof v.revision === "string" &&
      Array.isArray(v.postings) &&
      (typeof v.syncedAt === "string" || (v.syncedAt === null && !v.postings.length)) &&
      v.postings.every(isStoredPosting),
  );
}

export async function readStoredPostings(): Promise<StoredPostingRead | null> {
  try {
    const value = await run<unknown>("readonly", (store, done) => {
      const read = store.get(KEY);
      read.onsuccess = () => done(read.result);
    });
    if (isRecord(value)) return value;
    // A copy from an older version can hold fields that are no longer stored; drop it even if the sync then fails.
    if (value !== undefined) await clearStoredPostings();
    return null;
  } catch {
    return null;
  }
}

/**
 * Saves the list, unless another tab has saved or cleared it since this one read revision `basedOn`: then it returns
 * false. The check and the write are one transaction, so no other tab can write between them.
 */
export async function writeStoredPostings(value: StoredPostingSnapshot, basedOn: string | null): Promise<boolean> {
  try {
    const record: Record = {
      syncedAt: value.syncedAt,
      lastCheckedAt: value.lastCheckedAt,
      postings: value.postings.map(pickCachedPosting),
      version: POSTING_CACHE_VERSION,
      revision: crypto.randomUUID(),
    };
    return await run<boolean>("readwrite", (store, done) => {
      const read = store.get(KEY);
      read.onsuccess = () => {
        const current = isRecord(read.result) ? read.result.revision : null;
        if (sealed) store.delete(KEY);
        else if (current === basedOn) store.put(record, KEY);
        done(sealed || current === basedOn);
      };
    });
  } catch {
    // Not saved, and nobody else's list to give way to: the next visit loads the full list again.
    return true;
  }
}

export async function clearStoredPostings(): Promise<void> {
  try {
    await run<void>("readwrite", store => {
      store.delete(KEY);
    });
  } catch {
    // Nothing stored or storage blocked.
  }
}

/** Clears the copy for good: nothing is stored again until the next full page load. */
export function sealStoredPostings(): Promise<void> {
  sealed = true;
  return clearStoredPostings();
}
