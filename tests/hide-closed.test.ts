import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { readHideClosed, saveHideClosed } from "../src/components/workspace/use-hide-closed";

const globals = globalThis as unknown as Record<string, unknown>;
const real = { window: globals.window, localStorage: globals.localStorage };
afterEach(() => Object.assign(globals, real));

it("remembers hiding closed postings, and for the visit only when the browser cannot save", () => {
  const stored = new Map<string, string>();
  let isBlocked = false;
  const guarded = <T>(work: () => T): T => {
    if (isBlocked) throw new Error("blocked");
    return work();
  };
  globals.window = new EventTarget();
  globals.localStorage = {
    getItem: (key: string) => guarded(() => stored.get(key) ?? null),
    setItem: (key: string, value: string) => guarded(() => void stored.set(key, value)),
    removeItem: (key: string) => guarded(() => void stored.delete(key)),
  };
  let changes = 0;
  (globals.window as EventTarget).addEventListener("hy-easy-hide-closed-change", () => (changes += 1));

  assert.equal(readHideClosed(), false);
  saveHideClosed(true);
  saveHideClosed(true);
  assert.deepEqual([readHideClosed(), stored.size, changes], [true, 1, 1]);
  saveHideClosed(false);
  assert.deepEqual([readHideClosed(), stored.size, changes], [false, 0, 2]);

  isBlocked = true;
  assert.equal(readHideClosed(), false);
  saveHideClosed(true);
  assert.equal(readHideClosed(), true);
  saveHideClosed(false);
  assert.equal(readHideClosed(), false);
});
