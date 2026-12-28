import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markStart, readStart } from "../src/components/workspace/getting-started";
import { parseStartRecord, startState } from "../src/lib/getting-started";

const NEW = { hasMajor: false, hasFavorite: false, hasApplication: false };
const fresh = parseStartRecord("");

describe("getting started steps", () => {
  it("starts a new student at the major and moves on as each step is done", () => {
    assert.deepEqual([startState(fresh, NEW).isShown, startState(fresh, NEW).next], [true, "major"]);
    assert.equal(startState(fresh, { ...NEW, hasMajor: true }).next, "favorite");
    // Steps can be done in any order.
    assert.equal(startState({ ...fresh, rules: true }, { ...NEW, hasFavorite: true }).next, "major");
  });

  it("stays away from someone who already used the service, but not from someone midway", () => {
    const used = { ...NEW, hasMajor: true, hasFavorite: true };
    assert.equal(startState(fresh, used).isShown, false);
    const midway = startState({ ...fresh, started: true }, used);
    assert.deepEqual([midway.isShown, midway.next], [true, "rules"]);
  });

  it("ends when every step is done or it was closed", () => {
    const done = startState({ ...fresh, started: true, rules: true }, { ...NEW, hasMajor: true, hasFavorite: true });
    assert.deepEqual([done.isShown, done.next], [false, null]);
    assert.equal(startState({ ...fresh, closed: true }, NEW).isShown, false);
    assert.equal(startState(fresh, { hasMajor: true, hasFavorite: false, hasApplication: true }).steps[2].done, true);
  });

  it("reads a damaged record as a fresh one", () => {
    for (const raw of ["{", "null", "[]", '{"closed":"yes"}']) assert.deepEqual(parseStartRecord(raw), fresh);
  });
});

describe("getting started record", () => {
  it("keeps the latest record for the session when storage stops accepting writes", () => {
    const stored = new Map<string, string>();
    let isFull = false;
    const globals = globalThis as unknown as Record<string, unknown>;
    const before = { window: globals.window, localStorage: globals.localStorage };
    globals.window = new EventTarget();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      writable: true,
      value: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (isFull) throw new Error("QuotaExceededError");
          stored.set(key, value);
        },
      },
    });
    try {
      markStart({ started: true });
      isFull = true;
      markStart({ closed: true });
      assert.deepEqual(parseStartRecord(readStart()), { started: true, rules: false, closed: true });
      isFull = false;
      markStart({ rules: true });
      assert.deepEqual(parseStartRecord([...stored.values()][0]), { started: true, rules: true, closed: true });
    } finally {
      globals.window = before.window;
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        writable: true,
        value: before.localStorage,
      });
    }
  });
});
