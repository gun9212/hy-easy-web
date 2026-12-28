import assert from "node:assert/strict";
import { it } from "node:test";
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { hasSessionEnded } from "../src/lib/ended-session";

const SCHOOL = { sub: "u1", email: "student@hanyang.ac.kr", app_metadata: { provider: "google" } };
type Db = Parameters<typeof hasSessionEnded>[0];

/** A client whose session and database answers are given; `asked` counts the database checks. */
function client(claims: object | null, authError: unknown = null, school: unknown = { data: true, error: null }) {
  const db = {
    asked: 0,
    auth: { getClaims: async () => ({ data: claims && { claims }, error: authError }) },
    rpc: async () => {
      db.asked += 1;
      return school;
    },
  };
  return db as typeof db & Db;
}

it("a session is over when signed out or refused by the school rule", async () => {
  for (const wasRefused of [false, true]) {
    assert.equal(await hasSessionEnded(client(null, new AuthSessionMissingError()), wasRefused), true);
    assert.equal(await hasSessionEnded(client({ ...SCHOOL, email: "someone@example.com" }), wasRefused), true);
  }
  assert.equal(await hasSessionEnded(client(SCHOOL, null, { data: false, error: null }), true), true);
});

it("an old error address does not end the session of a student who is allowed", async () => {
  assert.equal(await hasSessionEnded(client(SCHOOL), true), false);
  const plain = client(SCHOOL);
  assert.equal(await hasSessionEnded(plain, false), false);
  assert.equal(plain.asked, 0, "the ordinary sign-in page does not ask the database");
});

it("an outage says nothing about the session", async () => {
  for (const wasRefused of [false, true])
    assert.equal(await hasSessionEnded(client(null, new AuthRetryableFetchError("down", 503)), wasRefused), false);
  assert.equal(await hasSessionEnded(client(SCHOOL, null, { data: null, error: { message: "down" } }), true), false);
});
