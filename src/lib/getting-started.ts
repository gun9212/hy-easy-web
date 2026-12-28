// The three first steps shown above the list to someone new. Two of them are read from what the account already
// holds; only "saw the rules" and "closed" need remembering.
export type StartRecord = { started: boolean; rules: boolean; closed: boolean };
export type StartStep = "major" | "favorite" | "rules";
export type StartState = { steps: { step: StartStep; done: boolean }[]; next: StartStep | null; isShown: boolean };

export function parseStartRecord(raw: string): StartRecord {
  try {
    const parsed = JSON.parse(raw) as Partial<StartRecord> | null;
    return { started: parsed?.started === true, rules: parsed?.rules === true, closed: parsed?.closed === true };
  } catch {
    return { started: false, rules: false, closed: false };
  }
}

/** Someone who already had a major and a saved posting before the guide first appeared is not new, so it stays away. */
export function startState(
  record: StartRecord,
  user: { hasMajor: boolean; hasFavorite: boolean; hasApplication: boolean },
): StartState {
  const steps = [
    { step: "major" as const, done: user.hasMajor },
    { step: "favorite" as const, done: user.hasFavorite },
    // Recording an application happens in the planner, right under the rules.
    { step: "rules" as const, done: record.rules || user.hasApplication },
  ];
  const next = steps.find(s => !s.done)?.step ?? null;
  const isNew = record.started || !(user.hasMajor && user.hasFavorite);
  return { steps, next, isShown: !record.closed && next !== null && isNew };
}
