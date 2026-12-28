import { test } from "node:test";
import assert from "node:assert/strict";
import { streamJson } from "../src/lib/stream-json";

test("a streamed reply reads as the same JSON, whatever its size, and keeps its headers", async () => {
  const headers = { "Cache-Control": "private, no-store" };
  // Hangul is three bytes, so pieces end in the middle of a letter.
  for (const body of [
    null,
    [],
    { text: "가".repeat(64 * 1024) },
    { rows: Array.from({ length: 5_000 }, (_, i) => `공고 ${i}`) },
  ]) {
    const response = streamJson(body, { headers });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-type"), "application/json");
    assert.deepEqual(await response.json(), body);
  }
  const reader = streamJson({ text: "a".repeat(200_000) }).body!.getReader();
  let pieces = 0;
  while (!(await reader.read()).done) pieces += 1;
  assert.equal(pieces, 4);
});
