import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { holdFocus } from "../src/components/workspace/hold-focus";

type Fake = { focused: number; focus: () => void };
const page = { body: {} as Fake, activeElement: null as Fake | null };
const control = (): Fake => {
  const el: Fake = { focused: 0, focus: () => {} };
  el.focus = () => {
    el.focused += 1;
    page.activeElement = el;
  };
  return el;
};

describe("holdFocus", () => {
  const real = { document: globalThis.document, raf: globalThis.requestAnimationFrame };
  let frames: FrameRequestCallback[] = [];
  const frame = () => frames.splice(0).forEach(f => f(0));
  beforeEach(() => {
    frames = [];
    globalThis.document = page as unknown as Document;
    globalThis.requestAnimationFrame = f => frames.push(f);
  });
  afterEach(() => {
    globalThis.document = real.document;
    globalThis.requestAnimationFrame = real.raf;
  });

  it("gives the focus to the target once the control is gone, even some frames later", () => {
    const [pressed, target] = [control(), control()];
    pressed.focus();
    holdFocus()(() => target as unknown as HTMLElement);
    frame();
    frame();
    assert.equal(target.focused, 0, "the control is still there");
    page.activeElement = page.body;
    frame();
    assert.equal(target.focused, 1);
    assert.equal(frames.length, 0);
  });

  it("leaves the focus alone when it was not lost, or was never on a control", () => {
    const [pressed, other, target] = [control(), control(), control()];
    pressed.focus();
    const returnFocus = holdFocus();
    other.focus();
    returnFocus(() => target as unknown as HTMLElement);
    frame();
    page.activeElement = page.body;
    holdFocus()(() => target as unknown as HTMLElement);
    frame();
    assert.equal(target.focused, 0);
    assert.equal(frames.length, 0);
  });

  it("stops watching a control that stays", () => {
    const [pressed, target] = [control(), control()];
    pressed.focus();
    holdFocus()(() => target as unknown as HTMLElement);
    for (let i = 0; i < 100; i++) frame();
    assert.equal(frames.length, 0);
    assert.equal(target.focused, 0);
  });
});
