const CHUNK_BYTES = 64 * 1024;

/**
 * Response.json, sent in pieces. Vercel refuses a reply over 4.5 MB unless it is streamed, and the whole posting list
 * grows by about 1.6 KB a posting (854 KB for 526 on 2026-12-23).
 */
export function streamJson(body: unknown, init: ResponseInit = {}): Response {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(bytes.subarray(at, at + CHUNK_BYTES));
      at += CHUNK_BYTES;
      if (at >= bytes.length) controller.close();
    },
  });
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  return new Response(stream, { ...init, headers });
}
