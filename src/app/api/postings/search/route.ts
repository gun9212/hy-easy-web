import { requireUser, errorResponse, sameOrigin, HttpError, PRIVATE_NO_STORE } from "@/lib/auth";
import { matchesSearch, SEARCH_RULE, searchQuery } from "@/lib/domain";
import { MAX_SEARCH_QUERY_CHARS } from "@/lib/posting-body";
import { cachedPostings } from "@/lib/posting-cache";
import { textVersionOf } from "@/lib/posting-sync";

// POST /api/postings/search {"q": "<text>"}: ids of postings whose company, title, department, source texts or
// attachment text contain q. The browser's list copy has no source texts, so it asks here and merges the ids into its
// filter. A POST body keeps the search text out of URLs and request logs.
// The reply names the version of the texts it searched (textVersionOf), so the browser knows when its list is behind,
// and the rule it searched by, so a newer page does not take an older version's answer for the whole one.
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db } = await requireUser();
    const body: unknown = await request.json().catch(() => null);
    const q = (body as { q?: unknown } | null)?.q;
    if (typeof q !== "string" || q.length > MAX_SEARCH_QUERY_CHARS) throw new HttpError(400, "검색어를 확인해 주세요.");
    const query = searchQuery(q);
    if (!query) return Response.json({ ids: [] }, { headers: PRIVATE_NO_STORE });
    const postings = await cachedPostings(db);
    const ids = postings.filter(p => matchesSearch(p, query)).map(p => p.id);
    return Response.json({ ids, version: textVersionOf(postings), rule: SEARCH_RULE }, { headers: PRIVATE_NO_STORE });
  } catch (e) {
    return errorResponse(e);
  }
}
