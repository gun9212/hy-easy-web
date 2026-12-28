import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { signInFailurePath } from "../src/lib/auth-policy";
import {
  authorizeUrl,
  hashNonce,
  randomToken,
  readAttempt,
  readCookie,
  siteOrigin,
  startAttempt,
} from "../src/lib/google-oauth";
import { GET as callback } from "../src/app/auth/google/callback/route";
import { POST as googleSignIn } from "../src/app/auth/google/route";
import { GET as login } from "../src/app/auth/login/route";
import { openParam, withOpen } from "../src/lib/shared-posting";

describe("authorizeUrl", () => {
  const url = new URL(
    authorizeUrl({ clientId: "client", origin: "https://hy-easy.vercel.app", state: "s1", nonce: "raw" }),
  );
  it("sends Google back to this site's callback, not the Supabase domain", () => {
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("redirect_uri"), "https://hy-easy.vercel.app/auth/google/callback");
  });
  it("asks for an ID token for a school account and carries state and the hashed nonce", () => {
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("scope"), "openid email profile");
    assert.equal(url.searchParams.get("hd"), "hanyang.ac.kr");
    assert.equal(url.searchParams.get("state"), "s1");
    assert.equal(url.searchParams.get("nonce"), hashNonce("raw"));
    assert.notEqual(url.searchParams.get("nonce"), "raw");
  });
});

/** The Cookie header of a browser that has started these sign-ins. */
const cookiesOf = (...attempts: { name: string; value: string }[]) =>
  attempts.map(({ name, value }) => `${name}=${value}`).join("; ");

describe("readAttempt", () => {
  const state = randomToken();
  const read = (cookie: string, received: string | null) =>
    readAttempt(new Request("https://x.test", { headers: { cookie } }), received);
  it("finds the sign-in this browser started with that state", () => {
    const attempt = startAttempt(state, "raw", "posting-a");
    assert.deepEqual(read(cookiesOf(attempt), state), { cookie: attempt.name, nonce: "raw", open: "posting-a" });
    assert.equal(read(cookiesOf(startAttempt(state, "raw")), state)?.open, undefined);
  });
  it("knows no other state, and does not make a cookie name of one that is not ours", () => {
    const cookies = cookiesOf(startAttempt(state, "raw"));
    for (const other of [
      randomToken(),
      state.slice(1),
      `${state}x`,
      "",
      null,
      "a; Domain=evil.test",
      "%0d%0aSet-Cookie",
    ])
      assert.equal(read(cookies, other), null, String(other));
    assert.equal(read("", state), null);
  });
});

it("readCookie finds one cookie among several", () => {
  const request = new Request("https://x.test", { headers: { cookie: "a=1; target=s%201; b=2" } });
  assert.equal(readCookie(request, "target"), "s 1");
  assert.equal(readCookie(request, "missing"), undefined);
});

describe("/auth/google/callback", () => {
  const call = (query: string, cookie?: string) =>
    callback(
      new Request(`https://hy-easy.vercel.app/auth/google/callback${query}`, { headers: cookie ? { cookie } : {} }),
    );

  const [stateA, stateB] = [randomToken(), randomToken()];
  const [a, b] = [startAttempt(stateA, "nonce-a", "posting-a"), startAttempt(stateB, "nonce-b", "posting-b")];
  /** The names of the cookies an answer takes away. */
  const cleared = (response: Response) =>
    response.headers
      .getSetCookie()
      .map(c => (/Max-Age=0/i.test(c) && /Expires=Thu, 01 Jan 1970/.test(c) ? c.split("=")[0] : `kept ${c}`));

  it("rejects a callback this browser did not ask for", async () => {
    for (const cookie of [undefined, cookiesOf(b)]) {
      const response = await call(`?code=c&state=${stateA}`, cookie);
      assert.equal(response.status, 307);
      assert.equal(response.headers.get("location"), "https://hy-easy.vercel.app/login?error=oauth");
      assert.deepEqual(cleared(response), []);
    }
  });
  it("a cancelled sign-in is spent and keeps the posting for another try", async () => {
    const response = await call(`?error=access_denied&state=${stateA}`, cookiesOf(a));
    assert.equal(response.headers.get("location"), "https://hy-easy.vercel.app/login?error=oauth&open=posting-a");
    assert.deepEqual(cleared(response), [a.name]);
    const other = await call(`?error=access_denied&state=${stateA}`, `${a.name}=nonce-a.%2F%2Fevil.test`);
    assert.equal(other.headers.get("location"), "https://hy-easy.vercel.app/login?error=oauth");
  });
  it("two tabs signing in at once do not touch each other, in whatever order the answers arrive", async () => {
    for (const [first, firstState, second, secondState] of [
      [a, stateA, b, stateB],
      [b, stateB, a, stateA],
    ] as const) {
      const one = await call(`?error=access_denied&state=${firstState}`, cookiesOf(a, b));
      assert.deepEqual(cleared(one), [first.name]);
      const two = await call(`?error=access_denied&state=${secondState}`, cookiesOf(second));
      assert.match(two.headers.get("location") ?? "", secondState === stateA ? /open=posting-a$/ : /open=posting-b$/);
      assert.deepEqual(cleared(two), [second.name]);
    }
  });
});

it("/auth/login without Supabase settings goes back to the login page", async () => {
  const old = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldSite = process.env.NEXT_PUBLIC_SITE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SITE_URL;
  try {
    const response = await login(new Request("https://hy-easy.vercel.app/auth/login"));
    assert.match(response.headers.get("location") ?? "", /\/login\?error=setup$/);

    const loopbackReq = new NextRequest("http://127.0.0.1:3000/auth/login", {
      headers: { host: "127.0.0.1:3000" },
    });
    assert.equal(siteOrigin(loopbackReq), "http://127.0.0.1:3000");
    const loopbackRes = await login(loopbackReq);
    assert.equal(loopbackRes.headers.get("location"), "http://127.0.0.1:3000/login?error=setup");
  } finally {
    if (old) process.env.NEXT_PUBLIC_SUPABASE_URL = old;
    if (oldSite) process.env.NEXT_PUBLIC_SITE_URL = oldSite;
  }
});

it("/auth/login without the Google client secret shows the setup message instead of another sign-in flow", async () => {
  const saved = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
    secret: process.env.GOOGLE_CLIENT_SECRET,
  };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "anon";
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "client";
  delete process.env.GOOGLE_CLIENT_SECRET;
  try {
    const response = await login(new Request("https://hy-easy.vercel.app/auth/login"));
    assert.equal(response.headers.get("location"), "https://hy-easy.vercel.app/login?error=setup");
  } finally {
    const restore = (name: string, value: string | undefined) =>
      value === undefined ? delete process.env[name] : (process.env[name] = value);
    restore("NEXT_PUBLIC_SUPABASE_URL", saved.url);
    restore("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", saved.key);
    restore("NEXT_PUBLIC_GOOGLE_CLIENT_ID", saved.id);
    restore("GOOGLE_CLIENT_SECRET", saved.secret);
  }
});

describe("signInFailurePath", () => {
  it("sends a sign-up the school-only hook refused (403) to the school-account message", () => {
    assert.equal(signInFailurePath({ status: 403 }), "/login?error=school");
  });
  it("keeps every other failure on the generic error", () => {
    assert.equal(signInFailurePath({ status: 400 }), "/login?error=oauth");
    assert.equal(signInFailurePath({ status: 500 }), "/login?error=oauth");
    assert.equal(signInFailurePath(null), "/login?error=oauth");
  });
});

describe("the posting kept through the sign-in", () => {
  it("is an id, never an address", () => {
    assert.equal(openParam("sample-1"), "sample-1");
    assert.equal(openParam(["sample-1", "sample-2"]), "sample-1");
    for (const bad of [undefined, null, "", "//evil.test", "a&error=x", "a b", "%2F", "x".repeat(65), { a: 1 }, 7])
      assert.equal(openParam(bad), undefined);
  });
  it("joins a path with or without a query", () => {
    assert.equal(withOpen("/postings", "a1"), "/postings?open=a1");
    assert.equal(withOpen("/login?error=school", "a1"), "/login?error=school&open=a1");
    assert.equal(withOpen("/login", undefined), "/login");
  });
  it("/auth/google signs in with or without one", async () => {
    const old = process.env;
    process.env = {
      ...old,
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.test",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-key",
    };
    try {
      const post = (extra: object) =>
        googleSignIn(
          new Request("https://hy-easy.vercel.app/auth/google", {
            method: "POST",
            headers: { origin: "https://hy-easy.vercel.app", "Content-Type": "application/json" },
            body: JSON.stringify({ credential: "x".repeat(40), nonce: "n".repeat(20), ...extra }),
          }),
        );
      // Past the body check it opens the auth client, which needs a running Next.js server.
      for (const extra of [{}, { open: undefined }, { open: null }, { open: "sample-1" }, { open: "//evil.test" }])
        await assert.rejects(post(extra), /request scope/, JSON.stringify(extra));
      assert.equal((await post({ nonce: "short" })).status, 400);
    } finally {
      process.env = old;
    }
  });
  it("/auth/login keeps it with that sign-in", async () => {
    const old = process.env;
    process.env = {
      ...old,
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.test",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-key",
      NEXT_PUBLIC_GOOGLE_CLIENT_ID: "client",
      GOOGLE_CLIENT_SECRET: "test-only",
    };
    try {
      const start = async (query: string) => {
        const response = await login(new Request(`https://hy-easy.vercel.app/auth/login${query}`));
        const google = new URL(response.headers.get("location") ?? "");
        assert.equal(google.origin, "https://accounts.google.com");
        const [cookie, ...rest] = response.headers.getSetCookie();
        assert.equal(rest.length, 0);
        assert.match(cookie, /HttpOnly/i);
        assert.match(cookie, /Path=\/auth\/google;/);
        const back = new Request("https://x.test", { headers: { cookie: cookie.split(";")[0] } });
        const attempt = readAttempt(back, google.searchParams.get("state"));
        assert.equal(google.searchParams.get("nonce"), hashNonce(attempt?.nonce ?? ""));
        return attempt?.open;
      };
      assert.equal(await start("?open=sample-1"), "sample-1");
      assert.equal(await start("?open=//evil.test"), undefined);
      assert.equal(await start(""), undefined);
    } finally {
      process.env = old;
    }
  });
});
