import { test } from "node:test";
import assert from "node:assert/strict";
import { samplePostings } from "../src/lib/sample";
import {
  applyPostingSyncOutcome,
  buildSync,
  mergeSync,
  parseSyncResponse,
  SYNC_OVERLAP_MS,
  syncBrowserPostings,
  SyncHttpError,
  textVersionOf,
  withFreshness,
  type StoredPostingSnapshot,
} from "../src/lib/posting-sync";
import type { Posting } from "../src/lib/domain";
import { cachedPostings, createPostingCache, POSTING_CACHE_TTL_MS } from "../src/lib/posting-cache";

const at = (ms: number) => new Date(ms).toISOString();
const base = Date.parse("2026-11-12T00:00:00Z");
const postings: Posting[] = samplePostings.slice(0, 3).map((p, i) => ({
  ...p,
  changedAt: at(base + i * 60 * 60_000),
  lastCheckedAt: at(base + 10 * 60 * 60_000 + i),
}));

test("sends everything without a valid since, with the newest change and check times", () => {
  for (const since of [null, "not-a-date"]) {
    const reply = buildSync(postings, since);
    assert.equal(reply.full, true);
    assert.equal(reply.postings.length, 3);
    assert.equal(reply.syncedAt, postings[2].changedAt);
    assert.equal(reply.lastCheckedAt, postings[2].lastCheckedAt);
    assert.deepEqual(
      reply.live.map(([id]) => id),
      postings.map(p => p.id),
    );
  }
});

test("sends only postings changed after since, minus the overlap", () => {
  const since = at(base + 2 * 60 * 60_000 + SYNC_OVERLAP_MS - 1);
  const reply = buildSync(postings, since);
  assert.equal(reply.full, false);
  assert.deepEqual(
    reply.postings.map(p => p.id),
    [postings[2].id],
  );
  assert.equal(buildSync(postings, at(base + 3 * 60 * 60_000)).postings.length, 0);
});

test("merges changed postings, live applicant counts, per-posting lastCheckedAt, and removals in server order", () => {
  const changed = { ...postings[1], title: "새 제목" };
  const fresherCheck = at(base + 24 * 60 * 60_000);
  const merged = mergeSync(postings, {
    full: false,
    postings: [changed],
    live: [
      [postings[1].id, 42, fresherCheck],
      [postings[0].id, postings[0].applicants, postings[0].lastCheckedAt],
      [postings[2].id, postings[2].applicants, fresherCheck],
    ],
    syncedAt: null,
    lastCheckedAt: fresherCheck,
  });
  assert.ok(merged);
  assert.deepEqual(
    merged.map(p => p.id),
    [postings[1].id, postings[0].id, postings[2].id],
  );
  assert.equal(merged[0].title, "새 제목");
  assert.equal(merged[0].applicants, 42);
  assert.equal(merged[0].lastCheckedAt, fresherCheck);
  // Neither applicants nor lastCheckedAt changed: original reference is kept.
  assert.equal(merged[1], postings[0]);
  // Unchanged content with unchanged applicants still receives the fresher per-posting check timestamp.
  assert.equal(merged[2].lastCheckedAt, fresherCheck);
  assert.equal(merged[2].applicants, postings[2].applicants);

  // buildSync emits per-posting lastCheckedAt in live rows even when postings[] is empty.
  const quiet = buildSync(
    postings.map(p => ({ ...p, lastCheckedAt: fresherCheck })),
    at(base + 3 * 60 * 60_000),
  );
  assert.equal(quiet.full, false);
  assert.equal(quiet.postings.length, 0);
  assert.deepEqual(quiet.live[0], [postings[0].id, postings[0].applicants, fresherCheck]);
});

test("asks for a full reload when a listed posting is missing from both copies", () => {
  const reply = {
    full: false,
    postings: [],
    live: [["unknown", null]] as [string, null][],
    syncedAt: null,
    lastCheckedAt: null,
  };
  assert.equal(mergeSync(postings, reply), null);
});

/**
 * A database for the server's copy: `rows` is what it holds now, `reads` counts full reads. The version is made here
 * from ids and change times, as public.posting_list_version does (tests/database-policies.sql checks that one).
 */
function fakeDatabase(rows: Posting[]) {
  const state = { rows, reads: 0, delayMs: 0 };
  const client = (isSchool: boolean) =>
    ({
      rpc: async (name: string) => {
        assert.equal(name, "posting_list_version");
        const version = state.rows.map(p => `${p.id}|${p.changedAt}`).sort();
        return { data: isSchool ? version.join(",") : null, error: null };
      },
      from: () => ({
        select: () => ({
          order: () => ({
            order: () => ({
              range: async (from: number, to: number) => {
                state.reads += 1;
                const seen = state.rows;
                if (state.delayMs) await new Promise(resolve => setTimeout(resolve, state.delayMs));
                const documents = seen.map(document => ({ document }));
                return { data: documents.slice(from, to + 1), count: documents.length, error: null };
              },
            }),
          }),
        }),
      }),
    }) as unknown as Parameters<typeof cachedPostings>[0];
  return { state, school: client(true), other: client(false) };
}

test("a server reads once per version and minute, and checks every user with the database", async () => {
  const { state, school, other } = fakeDatabase(postings);
  state.delayMs = 15;
  const postingsFor = createPostingCache();
  const now = Date.now();
  // Not a school account: refused before anything is read, and again while the copy is warm or being read.
  await assert.rejects(() => postingsFor(other, now), { status: 403, code: "NOT_SCHOOL_ACCOUNT" });
  assert.equal(state.reads, 0);
  const [a, b] = await Promise.all([
    postingsFor(school, now),
    postingsFor(school, now),
    assert.rejects(() => postingsFor(other, now), { status: 403 }),
  ]);
  assert.equal(state.reads, 1);
  assert.equal(a, b);
  assert.equal(await postingsFor(school, now + 1000), a);
  await assert.rejects(() => postingsFor(other, now + 1000), { status: 403 });
  assert.equal(state.reads, 1);
  // Applicant counts are not in the version, so the copy still expires.
  await postingsFor(school, Date.now() + POSTING_CACHE_TTL_MS + 1);
  assert.equal(state.reads, 2);
  // A failed check fails closed even when the copy is warm.
  const broken = { rpc: async () => ({ data: null, error: { message: "rpc unavailable" } }) };
  await assert.rejects(() => postingsFor(broken as unknown as typeof school), /rpc unavailable/);
});

test("a read that started before an edit is not given to a request that already saw the edit", async () => {
  const { state, school } = fakeDatabase(postings.slice(0, 2));
  const postingsFor = createPostingCache();
  state.delayMs = 40;
  const before = postingsFor(school);
  await new Promise(resolve => setTimeout(resolve, 10));
  state.rows = postings;
  state.delayMs = 5;
  assert.equal((await postingsFor(school)).length, 3);
  assert.equal((await before).length, 2);
  // The slow, older read finished last; it must not have replaced the newer copy.
  assert.equal((await postingsFor(school)).length, 3);
  assert.equal(state.reads, 2);
});

/** The browser's store as posting-store.ts keeps it, for any number of tabs: every save gets a new revision. */
function browserStore(initial: StoredPostingSnapshot | null = null) {
  let revision = 0;
  const store = {
    value: initial && { ...initial, revision: "0" },
    writes: 0,
    cleared: 0,
    bodiesCleared: 0,
    deps: {
      readStored: async () => store.value,
      writeStored: async (next: StoredPostingSnapshot, basedOn: string | null) => {
        if ((store.value?.revision ?? null) !== basedOn) return false;
        store.value = { ...next, revision: String(++revision) };
        store.writes += 1;
        return true;
      },
      clearStored: async () => {
        store.value = null;
        store.cleared += 1;
      },
      clearBodies: () => {
        store.bodiesCleared += 1;
      },
    },
  };
  return store;
}

test("two servers with their own copies show the browser one list, whichever answers", async () => {
  const at30 = (p: Posting, minutes: number, title = p.title): Posting => ({
    ...p,
    title,
    changedAt: at(base + minutes * 60_000),
  });
  const two = [at30(postings[0], 29), at30(postings[1], 30)];
  const { state, school } = fakeDatabase(two);
  const servers = { a: createPostingCache(), b: createPostingCache() };
  const store = browserStore();
  /** Reloads the page: the browser's stored copy, and each request answered by the next server in the list. */
  const reload = async (...order: (keyof typeof servers)[]) => {
    const outcome = await syncBrowserPostings({
      ...store.deps,
      fetchSync: async since => buildSync(await servers[order.length > 1 ? order.shift()! : order[0]](school), since),
    });
    assert.ok(outcome.ok);
    assert.deepEqual(
      store.value?.postings.map(p => p.title),
      outcome.postings.map(p => p.title),
    );
    return outcome.postings.map(p => p.title);
  };
  const titles = (rows: Posting[]) => rows.map(p => p.title);

  // B has read two postings; a third appears and A shows it. Reloading through B must not lose it.
  await reload("b");
  state.rows = [...two, at30(postings[2], 31)];
  assert.deepEqual(await reload("a"), titles(state.rows));
  assert.deepEqual(await reload("b"), titles(state.rows));
  assert.equal(store.value?.syncedAt, at(base + 31 * 60_000));

  // An edit recorded far behind the newest one, with the servers changing between the two requests.
  state.rows = [at30(postings[0], 20, "늦게 바뀐 제목"), ...state.rows.slice(1)];
  assert.equal((await reload("a", "b"))[0], "늦게 바뀐 제목");
  assert.equal((await reload("b", "a"))[0], "늦게 바뀐 제목");

  // The newest posting is really removed: the newest change time goes back, and so must the list.
  state.rows = state.rows.slice(0, 2);
  assert.deepEqual(await reload("b", "a"), titles(state.rows));
  assert.deepEqual(await reload("a"), titles(state.rows));
  assert.equal(store.value?.syncedAt, at(base + 30 * 60_000));
});

test("a reply that another tab overtook is not saved over the newer list, for additions and removals", async () => {
  const listed = postings.map((p, i) => ({ ...p, changedAt: at(base + i * 60_000) }));
  const ids = (rows: readonly Posting[]) => rows.map(p => p.id);
  for (const [before, after] of [
    [listed.slice(0, 2), listed],
    [listed, listed.slice(0, 2)],
    [[], listed],
    [listed, []],
  ]) {
    for (const start of [null, before]) {
      const store = browserStore(start && { syncedAt: at(base), lastCheckedAt: null, postings: start });
      let server = before;
      const asked = { a: 0, b: 0 };
      let release = () => {};
      const held = new Promise<void>(resolve => (release = resolve));
      /** Tab A's first reply is made at once, but arrives only after `release`. */
      const slow = syncBrowserPostings({
        ...store.deps,
        fetchSync: async since => {
          const reply = buildSync(server, since);
          asked.a += 1;
          if (asked.a === 1) await held;
          return reply;
        },
      });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(asked.a, 1);
      server = after;
      const fast = await syncBrowserPostings({
        ...store.deps,
        fetchSync: async since => {
          asked.b += 1;
          return buildSync(server, since);
        },
      });
      release();
      const outcome = await slow;
      assert.ok(outcome.ok && fast.ok);
      for (const seen of [outcome.postings, fast.postings, store.value!.postings])
        assert.deepEqual(ids(seen), ids(after));
      assert.deepEqual(asked, { a: 2, b: 1 }, "asked once more, and only by the tab that was overtaken");
      // Each tab drops its source texts when the list it settles on is empty, not for an empty reply it gave up.
      assert.equal(store.bodiesCleared, after.length ? 0 : 2);
    }
  }
});

test("a list cleared in another tab is not written back, and tabs that keep crossing stop after one retry", async () => {
  // Signed out in another tab while the reply was on its way: the next request is refused.
  const store = browserStore({ syncedAt: at(base), lastCheckedAt: null, postings });
  let asked = 0;
  const signedOut = await syncBrowserPostings({
    ...store.deps,
    fetchSync: async since => {
      if (++asked > 1) throw new SyncHttpError(401, "로그인이 필요합니다.");
      const reply = buildSync(postings, since);
      await store.deps.clearStored();
      return reply;
    },
  });
  assert.equal(signedOut.ok, false);
  assert.equal(store.value, null);
  assert.equal(store.writes, 0);

  // Overtaken twice, 2 -> 3 -> 1 postings: the late tab shows the list that was saved, and says it may be behind.
  asked = 0;
  const busy = browserStore();
  const others = [postings, postings.slice(0, 1)];
  const outcome = await syncBrowserPostings({
    ...busy.deps,
    fetchSync: async since => {
      const reply = buildSync(asked === 0 ? postings.slice(0, 2) : others[0], since);
      const other = { syncedAt: at(base), lastCheckedAt: null, postings: others[asked++] };
      await busy.deps.writeStored(other, busy.value?.revision ?? null);
      return reply;
    },
  });
  assert.ok(outcome.ok);
  assert.equal(outcome.postings.length, 1);
  assert.equal(busy.value?.postings.length, 1);
  assert.equal(asked, 2);
  const view = applyPostingSyncOutcome({ postings: [], ready: false, lastCheckedAt: null, error: "" }, outcome);
  assert.equal(view.postings.length, 1);
  assert.match(view.error, /다른 탭/);
});

test("loadPostings paginates in deterministic (first_seen_at desc, id asc) order past PostgREST row caps", async () => {
  const { loadPostings } = await import("../src/lib/data");
  const five = samplePostings.slice(0, 5);
  const orders: Array<[string, boolean]> = [];
  const ranges: Array<[number, number]> = [];
  // Simulate a server max_rows cap of 2 rows even though the client asks for pageSize = 4.
  const SERVER_MAX_ROWS = 2;
  const db = {
    from: (table: string) => {
      assert.equal(table, "posting_view");
      return {
        select: () => ({
          order: (col1: string, opt1: { ascending: boolean }) => {
            orders.push([col1, opt1.ascending]);
            return {
              order: (col2: string, opt2: { ascending: boolean }) => {
                orders.push([col2, opt2.ascending]);
                return {
                  range: async (from: number, to: number) => {
                    ranges.push([from, to]);
                    const end = Math.min(to + 1, from + SERVER_MAX_ROWS);
                    return { data: five.slice(from, end).map(p => ({ document: p })), count: five.length, error: null };
                  },
                };
              },
            };
          },
        }),
      };
    },
  } as unknown as Parameters<typeof loadPostings>[0];

  const loaded = await loadPostings(db, 4);
  assert.deepEqual(
    loaded.map(p => p.id),
    five.map(p => p.id),
  );
  assert.deepEqual(ranges, [
    [0, 3],
    [2, 5],
    [4, 7],
  ]);
  assert.deepEqual(orders.slice(0, 2), [
    ["first_seen_at", false],
    ["id", true],
  ]);
});

test("loadPostings rejects truncated reads", async () => {
  const { loadPostings } = await import("../src/lib/data");
  const truncatedDb = {
    from: () => ({
      select: () => ({
        order: () => ({
          order: () => ({
            range: async (from: number) => ({
              data: from === 0 ? [{ document: postings[0] }] : [],
              count: 3,
              error: null,
            }),
          }),
        }),
      }),
    }),
  } as unknown as Parameters<typeof loadPostings>[0];

  await assert.rejects(() => loadPostings(truncatedDb, 1), /Incomplete posting read/);
});

test("a reply that says it is unfinished is refused, so the saved list stays", () => {
  const reply = JSON.parse(JSON.stringify(buildSync(postings, null))) as object;
  assert.ok(parseSyncResponse(reply));
  assert.ok(parseSyncResponse({ ...reply, complete: true }));
  for (const page of [[], [postings[0]]])
    assert.equal(parseSyncResponse({ ...reply, postings: page, live: [], complete: false }), null);
});

test("browser sync verifies access before returning stored postings and clears IndexedDB and UI on 401/403", async () => {
  const initialStored: StoredPostingSnapshot = {
    syncedAt: postings[2].changedAt!,
    lastCheckedAt: postings[2].lastCheckedAt,
    postings,
  };

  for (const status of [401, 403] as const) {
    const store = browserStore(initialStored);
    const outcome = await syncBrowserPostings({
      ...store.deps,
      fetchSync: async () => {
        throw new SyncHttpError(status, status === 401 ? "로그인이 필요합니다." : "학교 계정이 필요합니다.");
      },
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.equal(outcome.authDenied, true);
    assert.equal(store.cleared, 1);
    assert.equal(store.writes, 0);
    assert.equal(store.value, null);

    // Initial screen state stays empty (never displays stored copy) and an already-loaded screen is wiped.
    const fromEmpty = applyPostingSyncOutcome({ postings: [], ready: false, lastCheckedAt: null, error: "" }, outcome);
    assert.deepEqual(fromEmpty.postings, []);
    assert.equal(fromEmpty.ready, true);
    assert.equal(fromEmpty.lastCheckedAt, null);

    const fromLoaded = applyPostingSyncOutcome(
      { postings, ready: true, lastCheckedAt: postings[2].lastCheckedAt, error: "" },
      outcome,
    );
    assert.deepEqual(fromLoaded.postings, []);
    assert.equal(fromLoaded.lastCheckedAt, null);
    assert.ok(fromLoaded.error.length > 0);
  }
});

test("browser sync keeps IndexedDB and loaded postings on transient 500 errors and updates on 200", async () => {
  const store = browserStore({
    syncedAt: postings[2].changedAt!,
    lastCheckedAt: postings[2].lastCheckedAt,
    postings,
  });
  const transient = await syncBrowserPostings({
    ...store.deps,
    fetchSync: async () => {
      throw new SyncHttpError(500, "일시적 오류");
    },
  });
  assert.equal(transient.ok, false);
  if (!transient.ok) assert.equal(transient.authDenied, false);
  assert.equal(store.cleared, 0);
  assert.ok(store.value);

  // Already-verified screen retains postings on transient failure; initial unverified screen stays empty.
  const kept = applyPostingSyncOutcome(
    { postings, ready: true, lastCheckedAt: postings[2].lastCheckedAt, error: "" },
    transient,
  );
  assert.equal(kept.postings.length, postings.length);
  const unverified = applyPostingSyncOutcome({ postings: [], ready: false, lastCheckedAt: null, error: "" }, transient);
  assert.deepEqual(unverified.postings, []);

  // Successful incremental sync merges stored copy and persists refreshed snapshot.
  const reply = buildSync(postings, store.value.syncedAt);
  const ok = await syncBrowserPostings({
    ...store.deps,
    fetchSync: async since => {
      assert.equal(since, postings[2].changedAt);
      return reply;
    },
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.postings.length, postings.length);
  assert.equal(store.cleared, 0);
  assert.equal(store.writes, 1);
});

test("a posting not seen for a while is shown as unconfirmed, never as open", () => {
  const newest = "2026-12-22T03:00:00Z";
  const now = new Date("2026-12-22T03:05:00Z");
  const seen = (hoursBefore: number, recruitment: Posting["recruitment"] = "open"): Posting => ({
    ...postings[0],
    recruitment,
    lastCheckedAt: at(Date.parse(newest) - hoursBefore * 3_600_000),
  });
  const fresh = [seen(0), seen(2)];
  assert.equal(withFreshness(fresh, newest, now), fresh, "nothing stale: the same array");
  const mixed = withFreshness([seen(0), seen(4), seen(4, "closed")], newest, now);
  assert.deepEqual(
    mixed.map(p => p.recruitment),
    ["open", "unknown", "closed"],
  );
  // A weekend without collection is normal; four days is not.
  const after = (hours: number) => new Date(Date.parse(newest) + hours * 3_600_000);
  assert.equal(withFreshness(fresh, newest, after(63))[0].recruitment, "open");
  assert.equal(withFreshness(fresh, newest, after(96))[0].recruitment, "unknown");
  assert.equal(withFreshness(fresh, null, after(96)), fresh);
});

test("a reply without postings empties the browser's copy; a refused one does not", async () => {
  for (const [isRefused, left] of [
    [false, 0],
    [true, postings.length],
  ] as const) {
    const store = browserStore({ syncedAt: at(base), lastCheckedAt: null, postings });
    const fetchSync = async () => {
      if (isRefused) throw new Error("not a list");
      return buildSync([], null);
    };
    assert.equal((await syncBrowserPostings({ ...store.deps, fetchSync })).ok, !isRefused);
    assert.equal(store.value?.postings.length, left);
    // The source texts in memory go with the list; what is saved stays, as other tabs compare its revision.
    assert.equal(store.bodiesCleared, left ? 0 : 1);
    assert.equal(store.cleared, 0);
  }
});

test("the text version changes with any edit, even one older than the newest, and not with live counts", () => {
  const list = postings.map((p, i) => ({ ...p, changedAt: at(base + i * 60_000) }));
  const version = textVersionOf(list);
  assert.equal(textVersionOf([...list].reverse()), version, "the order does not matter");
  assert.equal(textVersionOf(list.map(p => ({ ...p, applicants: 99, lastCheckedAt: at(base + 9e6) }))), version);
  // The newest change time and the count stay the same; only an earlier posting moved.
  const late = list.map((p, i) => (i === 0 ? { ...p, changedAt: at(base + 30_000) } : p));
  assert.notEqual(textVersionOf(late), version);
  assert.notEqual(textVersionOf(list.slice(1)), version);
  // The browser's list copies name the same version as the server's full postings.
  assert.equal(textVersionOf(buildSync(list, null).postings), version);
});

test("a change recorded long before the browser's copy is caught by the version and loads the full list once", async () => {
  const list = postings.map((p, i) => ({ ...p, changedAt: at(base + i * 60 * 60_000) }));
  const newest = list[2].changedAt;
  const run = async (server: Posting[]) => {
    const asked: (string | null)[] = [];
    const outcome = await syncBrowserPostings({
      readStored: async () => ({ syncedAt: newest, lastCheckedAt: null, postings: list, revision: "1" }),
      writeStored: async () => true,
      clearStored: async () => {},
      clearBodies: () => assert.fail("postings are left"),
      fetchSync: async since => {
        asked.push(since);
        return buildSync(server, since);
      },
    });
    return { asked, titles: outcome.ok ? outcome.postings.map(p => p.title) : [] };
  };
  // Ten minutes after its last edit, but fifty before the newest one: outside the overlap.
  const late = list.map((p, i) => (i === 1 ? { ...p, title: "늦게 바뀐 제목", changedAt: at(base + 70 * 60_000) } : p));
  const caught = await run(late);
  assert.deepEqual(caught.asked, [newest, null]);
  assert.equal(caught.titles[1], "늦게 바뀐 제목");
  assert.deepEqual((await run(list)).asked, [newest], "nothing missed: one request");
  // The newest posting was removed while an older one changed late: the newest time goes back, the list is still right.
  const removed = await run([late[0], late[1]]);
  assert.deepEqual(removed.asked, [newest, null]);
  assert.deepEqual(removed.titles, [list[0].title, "늦게 바뀐 제목"]);
});
