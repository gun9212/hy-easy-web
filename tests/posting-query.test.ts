import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterPostings, type Filters, type Posting } from "../src/lib/domain";
import {
  ALL_TERMS,
  betweenRounds,
  currentTerms,
  filterMenus,
  roleOptions,
  sanitizeFiltersForPostings,
  termMenu,
} from "../src/lib/filter-options";
import { matchesWhen } from "../src/lib/posting-format";
import {
  DEFAULT_POSTING_SORT,
  filtersFromSearchParams,
  countByWhen,
  countUnclassified,
  queryPostings,
} from "../src/lib/posting-query";
import { samplePostings } from "../src/lib/sample";
import { searchOfFilters } from "../src/lib/workspace-history";

const now = new Date("2026-11-10T13:00:00+09:00");

describe("queryPostings as PostingsView uses it", () => {
  it("defaults to deadline sort and matches the screen's exact IDs and order for major and when filters", () => {
    const base = samplePostings[0];
    const items: Posting[] = [
      {
        ...base,
        id: "p-later-open",
        recruitment: "open",
        deadline: { raw: "2026.11.20", at: "2026-11-20T18:00:00+09:00", date: "2026-11-20", precision: "minute" },
        firstSeenAt: "2026-11-10T12:00:00+09:00",
        classification: {
          ...base.classification!,
          majors: { requirement: "any", required: [], preferred: [], related: [] },
        },
      },
      {
        ...base,
        id: "p-soon-open",
        recruitment: "open",
        deadline: { raw: "2026.11.12", at: "2026-11-12T18:00:00+09:00", date: "2026-11-12", precision: "minute" },
        firstSeenAt: "2026-11-10T09:00:00+09:00",
        classification: {
          ...base.classification!,
          majors: { requirement: "listed", required: ["컴퓨터소프트웨어학부"], preferred: [], related: [] },
        },
      },
      {
        ...base,
        id: "p-other-major",
        recruitment: "open",
        deadline: { raw: "2026.11.11", at: "2026-11-11T18:00:00+09:00", date: "2026-11-11", precision: "minute" },
        firstSeenAt: "2026-11-10T11:00:00+09:00",
        classification: {
          ...base.classification!,
          majors: { requirement: "listed", required: ["경영학부"], preferred: [], related: [] },
        },
      },
      {
        ...base,
        id: "p-closed",
        recruitment: "closed",
        deadline: { raw: "2026.11.09", at: "2026-11-09T18:00:00+09:00", date: "2026-11-09", precision: "minute" },
        firstSeenAt: "2026-11-09T09:00:00+09:00",
        classification: {
          ...base.classification!,
          majors: { requirement: "any", required: [], preferred: [], related: [] },
        },
      },
    ];

    const params = new URLSearchParams("when=open&when=ignored&others=hide");
    const filters = filtersFromSearchParams(params);
    assert.deepEqual(filters, { when: "open", others: "hide" });

    const apiResult = queryPostings(items, filters, { major: "컴퓨터소프트웨어학부", now });
    const screenResult = filterPostings(
      items,
      { ...filters, sort: DEFAULT_POSTING_SORT },
      [],
      "컴퓨터소프트웨어학부",
    ).filter(p => matchesWhen(p, filters.when, now));

    assert.deepEqual(
      apiResult.map(p => p.id),
      screenResult.map(p => p.id),
    );
    // p-other-major is hidden by others=hide, p-closed is excluded by when=open, and p-soon-open sorts before p-later-open.
    assert.deepEqual(
      apiResult.map(p => p.id),
      ["p-soon-open", "p-later-open"],
    );

    // when=soon narrows to closing soon only.
    assert.deepEqual(
      queryPostings(items, { when: "soon", others: "hide" }, { major: "컴퓨터소프트웨어학부", now }).map(p => p.id),
      ["p-soon-open"],
    );

    // Explicit sort=latest overrides the default deadline sort; without others=hide the other-major posting stays.
    assert.deepEqual(
      queryPostings(items, { when: "open", sort: "latest" }, { major: "컴퓨터소프트웨어학부", now }).map(p => p.id),
      ["p-later-open", "p-other-major", "p-soon-open"],
    );
  });

  it("ignores URL filter values missing from selector options", () => {
    const allIds = queryPostings(samplePostings, {}, { now }).map(p => p.id);
    const bogusParams = new URLSearchParams(
      "stipend=abc&duration=999&role=아무문자열이나제목이됩니다&term=없는학기&location=화성기지",
    );
    const parsed = filtersFromSearchParams(bogusParams);
    assert.deepEqual(sanitizeFiltersForPostings(parsed, samplePostings), {});
    assert.deepEqual(
      queryPostings(samplePostings, parsed, { now }).map(p => p.id),
      allIds,
    );
    // An open detail for a posting that is not in the list (deleted, or a mistyped link) is dropped.
    const firstId = samplePostings[0].id;
    assert.deepEqual(sanitizeFiltersForPostings({ open: firstId }, samplePostings), { open: firstId });
    assert.deepEqual(sanitizeFiltersForPostings({ open: "missing-id" }, samplePostings), {});
    // Empty postings (before live sync finishes) keep candidate option filters until options arrive.
    assert.deepEqual(sanitizeFiltersForPostings({ duration: "2", role: "없는직무" }, []), { duration: "2" });
  });

  it("counts each role as the list that role opens, in the chosen term or among saved postings", () => {
    const base = samplePostings[0];
    const items: Posting[] = [
      { ...base, id: "this-term", term: "2026-겨울" },
      { ...base, id: "next-term", term: "2027-1학기" },
    ];
    const role = base.classification!.primaryRole;
    const labelFor = (filters: Filters, favoriteIds: string[] = []) =>
      roleOptions(queryPostings(items, filters, { favoriteIds, now })).find(([value]) => value === role)?.[1];
    assert.equal(labelFor({}), `${role} (2)`);
    assert.equal(labelFor({ term: "2027-1학기" }), `${role} (1)`);
    assert.equal(labelFor({ term: ALL_TERMS }), `${role} (2)`);
    assert.equal(labelFor({ saved: "true" }, ["this-term"]), `${role} (1)`);
  });

  it("counts each location, duration, stipend and round as the list it opens once a new round has started", () => {
    const base = samplePostings[0];
    const posting = (id: string, patch: Partial<Posting>): Posting => ({ ...base, id, ...patch });
    const past = { term: "지난 회차", recruitment: "closed" as const, location: "부산 해운대구" };
    const items: Posting[] = [
      posting("past-1", { ...past, period: "2026-01-01 ~ 2026-06-30" }),
      posting("past-2", { ...past, location: "서울 중구" }),
      posting("new-1", { term: "새 회차", location: "서울 중구" }),
      posting("new-2", {
        term: "새 회차",
        location: "경기 성남시",
        recruitment: "closed",
        stipend: { amount: 1_500_000, unit: "month", raw: "월 150만원" },
      }),
    ];
    const favoriteIds = ["past-1", "new-1"];
    const countOf = (label: string) => Number(/\((\d+)\)$/.exec(label)?.[1]);
    const scopes: Filters[] = [{}, { term: ALL_TERMS }, { term: "지난 회차" }, { term: "새 회차" }, { saved: "true" }];
    for (const view of scopes.flatMap(scope => [scope, { ...scope, closed: "hide" }])) {
      const list = (filters: Filters) => queryPostings(items, { ...view, ...filters }, { favoriteIds, now });
      const menus = filterMenus(list({}), {});
      const opened = [
        ...menus.regions.map(([location, label]) => ({ label, rows: list({ location }) })),
        ...menus.durations.map(([duration, label]) => ({ label, rows: list({ duration }) })),
        ...menus.stipends.map(([stipend, label]) => ({ label, rows: list({ stipend }) })),
        // With the round already chosen, it stays on the menu even when hiding closed postings leaves it empty.
        ...termMenu(list({ term: ALL_TERMS }), view.term).map(([term, label]) => ({ label, rows: list({ term }) })),
      ];
      for (const { label, rows } of opened)
        assert.equal(rows.length, countOf(label), `${JSON.stringify(view)} ${label}`);
    }
    const hidden = queryPostings(items, { term: ALL_TERMS, closed: "hide" }, { now });
    assert.deepEqual(termMenu(hidden, undefined), [["새 회차", "새 회차 (1)"]]);
    assert.deepEqual(termMenu(hidden, "지난 회차").at(-1), ["지난 회차", "지난 회차 (0)"]);
    assert.deepEqual(
      filterMenus(queryPostings(items, {}, { now }), {}).regions.map(([value]) => value),
      ["경기", "서울"],
    );
  });

  it("keeps a chosen value on its menu when no listed posting has it", () => {
    const menus = filterMenus([], { location: "부산", duration: "6", stipend: "2500000" });
    assert.deepEqual(menus.regions, [["부산", "부산 (0)"]]);
    assert.deepEqual(menus.durations, [["6", "6개월 (0)"]]);
    assert.deepEqual(menus.stipends, [["2500000", "월 250만원 이상 (0)"]]);
    assert.deepEqual(termMenu([], "지난 회차"), [["지난 회차", "지난 회차 (0)"]]);
    // A link with ?term=all while there is only one round: it is all of them.
    const [first] = samplePostings;
    assert.deepEqual(termMenu([first], ALL_TERMS), [
      [ALL_TERMS, "전체 회차 (1)"],
      [first.term, `${first.term} (1)`],
    ]);
  });

  it("counts each status tab as the list it opens, with the search and filters kept", () => {
    for (const filters of [{}, { role: "개발" }, { q: "인턴", closed: "hide" }, { when: "soon" }] as Filters[]) {
      const counts = countByWhen(samplePostings, filters, { now });
      for (const when of ["", "open", "soon", "new"] as const) {
        assert.equal(counts[when], queryPostings(samplePostings, { ...filters, when }, { now }).length);
      }
    }
    assert.ok(countByWhen(samplePostings, {}, { now })[""] > 0);
  });
});

describe("hiding closed postings", () => {
  const base = samplePostings[0];
  const posting = (id: string, recruitment: Posting["recruitment"], date: string, firstSeenAt: string): Posting => ({
    ...base,
    id,
    recruitment,
    deadline: { raw: date, at: `${date}T18:00:00+09:00`, date, precision: "minute" },
    firstSeenAt,
  });
  const items: Posting[] = [
    posting("open", "open", "2026-11-20", "2026-11-01T09:00:00+09:00"),
    posting("unknown", "unknown", "2026-11-21", "2026-11-02T09:00:00+09:00"),
    posting("closed-by-source", "closed", "2026-11-25", "2026-11-03T09:00:00+09:00"),
    posting("past-deadline", "open", "2026-11-09", "2026-11-04T09:00:00+09:00"),
  ];

  it("leaves closed postings out in every sort but keeps unconfirmed ones", () => {
    for (const sort of ["deadline", "stipend", "latest"]) {
      const ids = queryPostings(items, { closed: "hide", sort }, { now }).map(p => p.id);
      assert.deepEqual(ids.sort(), ["open", "unknown"], sort);
    }
    assert.equal(queryPostings(items, {}, { now }).length, 4);
  });

  it("applies to saved postings too", () => {
    const favoriteIds = ["open", "past-deadline"];
    const ids = queryPostings(items, { saved: "true", closed: "hide" }, { favoriteIds, now }).map(p => p.id);
    assert.deepEqual(ids, ["open"]);
  });

  it("is neither read from the URL nor written to it: the browser remembers it", () => {
    assert.deepEqual(filtersFromSearchParams(new URLSearchParams("closed=hide&role=개발")), { role: "개발" });
    assert.equal(searchOfFilters({ closed: "hide" }), "");
    assert.equal(searchOfFilters({ closed: "hide", saved: "true" }), "?saved=true");
  });
});

describe("terms: past recruitment rounds stay out of the default list", () => {
  const base = samplePostings[0];
  const posting = (id: string, term: string, date: string, recruitment: Posting["recruitment"] = "open"): Posting => ({
    ...base,
    id,
    term,
    recruitment,
    deadline: { raw: date, at: `${date}T18:00:00+09:00`, date, precision: "minute" },
    firstSeenAt: `${date}T09:00:00+09:00`,
  });
  const winter = [posting("w-1", "2026-겨울", "2026-11-01"), posting("w-2", "2026-겨울", "2026-11-05", "closed")];
  const spring = [posting("s-1", "2027-1학기", "2026-11-20"), posting("s-2", "2027-1학기", "2026-11-08")];
  const items = [...winter, ...spring];
  const ids = (filters: Parameters<typeof queryPostings>[1], favoriteIds: string[] = []) =>
    queryPostings(items, filters, { now, favoriteIds })
      .map(p => p.id)
      .sort();

  it("shows only terms that still have an open posting", () => {
    assert.deepEqual([...currentTerms(items, now)], ["2027-1학기"]);
    assert.deepEqual(ids({}), ["s-1", "s-2"]);
    assert.deepEqual(ids({ sort: "latest", role: base.classification!.primaryRole }), ["s-1", "s-2"]);
  });

  it("shows every term or a past one on request", () => {
    assert.deepEqual(ids({ term: ALL_TERMS }), ["s-1", "s-2", "w-1", "w-2"]);
    assert.deepEqual(ids({ term: "2026-겨울" }), ["w-1", "w-2"]);
    assert.equal(sanitizeFiltersForPostings({ term: ALL_TERMS }, items).term, ALL_TERMS);
    assert.deepEqual(filtersFromSearchParams(new URLSearchParams("term=all")), { term: ALL_TERMS });
  });

  it("keeps saved postings from any term", () => {
    assert.deepEqual(ids({ saved: "true" }, ["w-1", "s-1"]), ["s-1", "w-1"]);
  });

  it("between rounds, when every term is closed, shows the latest one", () => {
    const later = new Date("2026-12-01T12:00:00+09:00");
    assert.deepEqual([...currentTerms(items, later)], ["2027-1학기"]);
    assert.deepEqual(
      queryPostings(items, {}, { now: later })
        .map(p => p.id)
        .sort(),
      ["s-1", "s-2"],
    );
  });

  it("says when no round is recruiting, and which one ended last", () => {
    assert.equal(betweenRounds(items, now), null);
    assert.equal(betweenRounds([], now), null);
    assert.deepEqual(betweenRounds(items, new Date("2026-12-01T12:00:00+09:00")), { lastTerm: "2027-1학기" });
    assert.deepEqual(betweenRounds(winter, now), { lastTerm: "2026-겨울" });
  });

  it("changes nothing while there is one term, or several still recruiting", () => {
    assert.equal(queryPostings(winter, {}, { now }).length, 2);
    assert.equal(queryPostings(samplePostings, {}, { now }).length, samplePostings.length);
  });
});

describe("postings the role and major filters leave out for want of a classification", () => {
  it("are counted only while such a filter is on", () => {
    const waiting: Posting = { ...samplePostings[0], id: "waiting", classification: null };
    const items = [samplePostings[0], waiting];
    const role = samplePostings[0].classification!.primaryRole;
    assert.equal(countUnclassified(items, {}, { now }), 0);
    assert.equal(countUnclassified(items, { role }, { now }), 1);
    assert.equal(countUnclassified(items, { mine: "true" }, { now }), 0, "no major chosen: the filter does nothing");
    assert.equal(countUnclassified(items, { mine: "true" }, { now, major: "컴퓨터소프트웨어학부" }), 1);
    // The 전공 line settles who may apply, but not whether an "any major" posting suits the student's coursework.
    const read = (requirement: "any" | "listed", required: string[], isPartial = false): Posting => ({
      ...waiting,
      textMajors: { requirement, required, preferred: [], related: [], isPartial },
    });
    const major = "컴퓨터소프트웨어학부" as const;
    const count = (posting: Posting, filters: Filters) => countUnclassified([posting], filters, { now, major });
    assert.equal(count(read("any", []), { mine: "true" }), 1);
    assert.equal(count(read("listed", [major]), { mine: "true" }), 0, "shown, so not left out");
    assert.equal(count(read("listed", ["성악과"]), { mine: "true" }), 0, "left out for certain");
    assert.equal(count(read("listed", ["성악과"], true), { mine: "true" }), 1, "the line may name more majors");
    assert.equal(count(read("listed", [major]), { role }), 1);
    assert.equal(count(read("listed", [major]), { role, mine: "true" }), 1);
    assert.equal(
      count(read("listed", ["성악과"]), { role, mine: "true" }),
      0,
      "the major rules it out whatever the role",
    );
    const otherRole = role === "영업" ? "디자인" : "영업";
    const stale: Posting = { ...samplePostings[0], classificationStale: true };
    assert.equal(count(stale, { role: otherRole, mine: "true" }), 0, "the role rules it out whatever the major");
    assert.deepEqual(
      queryPostings(items, { role }, { now }).map(p => p.id),
      [samplePostings[0].id],
    );
  });
});
