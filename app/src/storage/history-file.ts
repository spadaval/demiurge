/**
 * The change log in a world file (`WorldHistory`), checked before any of it is
 * stored: that every entry, change and version is one the store can keep and
 * find again. What a record's own JSON says is checked by the module that
 * owns it when a version is opened, as for the records of the file. An older
 * state may hold what this build would refuse in a new one, and a backup must
 * still open.
 */
import { err, ok } from "neverthrow";
import { LOGGED_COLLECTIONS, lineSpans } from "./change-log";
import {
  arrayOf,
  type Check,
  type Checker,
  checkKeys,
  expect,
  invalid,
  isRecord,
  join,
  json,
  nullableString,
  shape,
  string,
  time,
} from "./file-checks";
import { SYNC_FIELDS } from "./types";
import type { LogArchive, WorldHistory, WorldVersion } from "./versions";
import { MAIN } from "./versions";

const oneOf = (...values: readonly string[]) =>
  expect((v) => values.includes(v as string), `expected ${values.join(", ")}`);
const boolean = expect((v) => typeof v === "boolean", "expected true or false");
const seq = expect(
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0,
  "expected a positive integer",
);
/** 0 is a start without an entry (`indexeddb-history.ts`). */
const startSeq = expect(
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
  "expected zero or a positive integer",
);
const nullable =
  (check: Checker): Checker =>
  (value, path) =>
    value === null ? ok(value) : check(value, path);

const optional =
  (check: Checker): Checker =>
  (value, path) =>
    value === undefined ? ok(value) : check(value, path);

const collection = oneOf(...LOGGED_COLLECTIONS);
const recordChange = shape({
  collection,
  key: string,
  before: nullable(time),
  after: nullable(time),
  parts: arrayOf(
    shape({ part: string, before: json, after: json }, ["before", "after"]),
  ),
});
const linkChange = shape(
  {
    collection: oneOf("requests", "agentRecords"),
    key: string,
    deleted: (value, path) =>
      value === undefined ? ok(value) : boolean(value, path),
  },
  ["deleted"],
);
const mark = shape({
  head: nullableString,
  exact: boolean,
  snapshot: nullable(time),
});

const ENTRY = {
  device: string,
  seq,
  at: time,
  version: string,
  change: string,
  records: arrayOf(recordChange),
  links: arrayOf(linkChange),
};
const entryKinds: Record<string, Checker> = {
  edit: shape({ ...ENTRY, kind: json }),
  start: shape(
    {
      ...ENTRY,
      kind: json,
      reason: oneOf("created", "upgraded", "file", "version"),
      mark,
      from: (value, path) =>
        value === undefined ? ok(value) : string(value, path),
    },
    ["from"],
  ),
  checkout: shape({ ...ENTRY, kind: json, from: string, mark }),
};
const entry: Checker = (value, path) => {
  const check =
    isRecord(value) && typeof value.kind === "string"
      ? entryKinds[value.kind]
      : undefined;
  return check
    ? check(value, path)
    : invalid(join(path, "kind"), "expected edit, start or checkout");
};

const change = shape({
  id: string,
  version: string,
  who: oneOf("writer", "agent", "generation", "app"),
  why: expect(
    (v) => isRecord(v) && Object.values(v).every((x) => typeof x === "string"),
    "expected links by name",
  ),
  label: nullableString,
  burst: nullableString,
});

/** Records the store can keep: each has its key and its time. */
const state: Checker = (value, path) => {
  if (!isRecord(value)) return invalid(path, "expected an object");
  const keys = checkKeys(value, LOGGED_COLLECTIONS, path);
  if (keys.isErr()) return err(keys.error);
  for (const name of LOGGED_COLLECTIONS) {
    const { key, changedAt } = SYNC_FIELDS[name];
    const seen = new Set<unknown>();
    const checked = arrayOf((record, at) => {
      if (!isRecord(record)) return invalid(at, "expected an object");
      const id = record[key];
      if (seen.has(id))
        return invalid(at, `a second record with key ${JSON.stringify(id)}`);
      seen.add(id);
      return string(id, join(at, key)).andThen(() =>
        time(record[changedAt], join(at, changedAt)),
      );
    })(value[name], join(path, name));
    if (checked.isErr()) return err(checked.error);
  }
  return ok(value);
};

const LOG = {
  device: string,
  entries: arrayOf(entry),
  changes: arrayOf(change),
  starts: arrayOf(shape({ seq: startSeq, version: string, state })),
};

const version = shape<WorldVersion>(
  {
    id: string,
    name: string,
    archived: boolean,
    note: nullableString,
    base: nullable(startSeq),
    createdAt: time,
    updatedAt: time,
    was: (value, path) =>
      value === undefined
        ? ok(value)
        : shape({ id: string, name: string })(value, path),
    bases: optional(
      arrayOf(
        shape(
          { change: string, into: string, seq, inDoubt: optional(boolean) },
          ["inDoubt"],
        ),
      ),
    ),
    startInDoubt: optional(boolean),
  },
  ["was", "bases", "startInDoubt"],
);

const envelope = shape<WorldHistory>(
  {
    active: string,
    versions: arrayOf(version),
    moments: arrayOf(
      shape({
        id: string,
        name: string,
        version: string,
        change: string,
        seq,
        at: time,
        updatedAt: time,
      }),
    ),
    log: shape({
      ...LOG,
      line: arrayOf(shape({ device: string, through: startSeq })),
    }),
    others: arrayOf(shape(LOG)),
    parked: arrayOf(shape({ version: string, state })),
    bases: optional(arrayOf(shape({ change: string, state }))),
  },
  ["bases"],
);

/** The parts are what they should be; this is whether they fit together. */
export function checkHistory(
  value: unknown,
  path: string,
): Check<WorldHistory> {
  return envelope(value, path).andThen((history) => {
    const { log, others, versions, active, parked } = history;
    const problem = (at: string, reason: string) =>
      invalid(join(path, at), reason);
    const ids = new Set(versions.map(({ id }) => id));
    if (ids.size < versions.length)
      return problem("versions", "two worldlines have one ID");
    if (!ids.has(MAIN)) return problem("versions", "Prime is missing");
    if (!ids.has(active)) return problem("active", "not one of the worldlines");
    const bases = new Set((history.bases ?? []).map(({ change }) => change));
    if (bases.size < (history.bases?.length ?? 0))
      return problem("bases", "two states for one merge");
    for (const [i, { bases: merges = [] }] of versions.entries())
      for (const { change, into } of merges) {
        const at = `versions[${i}].bases`;
        if (!ids.has(into)) return problem(at, "a merge into no worldline");
        // Each is one version's, so this also refuses a merge named twice.
        if (!bases.delete(change)) return problem(at, "its state is missing");
      }
    if (bases.size > 0) return problem("bases", "a state of no merge");
    const spans = lineSpans(log);
    let last = 0;
    for (const [i, { device, seq }] of log.entries.entries()) {
      const at = `log.entries[${i}]`;
      if (seq <= last) return problem(at, "out of order");
      last = seq;
      const span = spans.find((each) => seq <= each.last);
      if (span?.device !== device)
        return problem(at, "not from this part of the log");
    }
    const every: readonly (readonly [string, LogArchive])[] = [
      ["log", log],
      ...others.map((other, i) => [`others[${i}]`, other] as const),
    ];
    const taken = new Set<string>();
    for (const [name, { device, entries, changes, starts }] of every) {
      const made = new Set(changes.map((c) => `${c.version}\n${c.id}`));
      const states = new Set(starts.map((start) => start.seq));
      if (states.size < starts.length)
        return problem(`${name}.starts`, "two starts at one entry");
      for (const [i, entry] of entries.entries()) {
        const at = `${name}.entries[${i}]`;
        if (name !== "log" && entry.device !== device)
          return problem(at, "from another device");
        const place = `${entry.device}/${entry.seq}`;
        if (taken.has(place)) return problem(at, "a second entry in one place");
        taken.add(place);
        if (!made.has(`${entry.version}\n${entry.change}`))
          return problem(at, "its change is missing");
      }
    }
    const held = new Set([
      active,
      ...parked.map((each) => each.version),
      ...log.starts.map((start) => start.version),
    ]);
    const lost = versions.find(({ id }) => !held.has(id));
    return lost
      ? problem(
          "versions",
          `nothing says what ${JSON.stringify(lost.name)} holds`,
        )
      : ok(history);
  });
}
