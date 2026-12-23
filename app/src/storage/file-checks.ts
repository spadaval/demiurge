/**
 * How a file is checked before anything in it is stored: each value has
 * exactly the fields and types it should, or the first that hasn't is named by
 * its path in the file (`world-file.ts`, `history-file.ts`).
 */
import { err, ok, type Result } from "neverthrow";

/** A world file that can't be read: `path` locates the problem, e.g. `records.documents[2].title`. */
export type WorldFileError =
  | { readonly kind: "invalid_world_file"; path: string; reason: string }
  /** A newer (or unknown) file format version than this build reads. */
  | { readonly kind: "unsupported_world_version"; version: unknown };

export type Check<T> = Result<T, WorldFileError>;

export const invalid = (path: string, reason: string): Check<never> =>
  err({ kind: "invalid_world_file", path, reason });

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Refuses properties outside `allowed`, so imported records keep storage's shape. */
export function checkKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  optional: readonly string[] = [],
): Check<void> {
  for (const key of allowed) {
    if (!optional.includes(key) && !(key in value))
      return invalid(join(path, key), "missing");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      return invalid(join(path, key), "not a field of this record");
    }
  }
  return ok(undefined);
}

export const join = (path: string, key: string) =>
  path === "" ? key : `${path}.${key}`;

/** Checks one value; `path` locates it in the file. */
export type Checker<T = unknown> = (value: unknown, path: string) => Check<T>;

/** A record's fields by name, each with a check of its value. */
export type Fields = Record<string, Checker>;

export const expect =
  (test: (value: unknown) => boolean, reason: string): Checker =>
  (value, path) =>
    test(value) ? ok(value) : invalid(path, reason);

export const string = expect((v) => typeof v === "string", "expected a string");
export const nullableString = expect(
  (v) => v === null || typeof v === "string",
  "expected a string or null",
);
export const time = expect(
  (v) => typeof v === "number" && Number.isFinite(v),
  "expected a finite number",
);
/** Any JSON value: the file was parsed from JSON, so everything is one. */
export const json: Checker = (value) => ok(value);
/** A record with exactly `fields`, each passing its check. */
export const shape =
  <T>(fields: Fields, optional: readonly string[] = []): Checker<T> =>
  (value, path) => {
    if (!isRecord(value)) return invalid(path, "expected an object");
    const keys = checkKeys(value, Object.keys(fields), path, optional);
    if (keys.isErr()) return err(keys.error);
    for (const [name, check] of Object.entries(fields)) {
      const checked = check(value[name], join(path, name));
      if (checked.isErr()) return err(checked.error);
    }
    // Every field was checked above and no other field is present.
    return ok(value as T);
  };

export const arrayOf =
  <T>(item: Checker<T>): Checker<T[]> =>
  (value, path) => {
    if (!Array.isArray(value)) return invalid(path, "expected an array");
    const items: T[] = [];
    for (const [i, entry] of value.entries()) {
      const checked = item(entry, `${path}[${i}]`);
      if (checked.isErr()) return err(checked.error);
      items.push(checked.value);
    }
    return ok(items);
  };
