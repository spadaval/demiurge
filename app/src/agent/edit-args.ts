/**
 * An edit given as arguments and not made yet: what `write` takes, and refs to
 * remove. `check` weighs one the co-author supposes, and a simulation one that
 * its Director suggests (`./simulate.ts`).
 */

import { err, ok, type Result } from "neverthrow";
import type { Readable } from "../story/reading";
import { parseRef } from "../story/refs";
import { array, convert, type Schema, string } from "../story/tool-schema";
import { isWorldKind } from "../story/world-refs";
import type { Removable } from "../story/write";
import {
  idOf,
  isContainer,
  WRITE,
  type WriteArgs,
} from "../story/write-schema";

/** `actor:mara`, `chapter:one`, `world` or `rules`. */
export const readable: Schema<Readable> = convert(
  string(),
  (text): Result<Readable, string> => {
    if (text === "world" || text === "rules") return ok({ kind: text });
    const kind = text.slice(0, text.indexOf(":"));
    if (!isContainer(kind) && !isWorldKind(kind)) return parseRef(text);
    const id = idOf(kind).parse(text, "");
    return id.isOk() ? ok({ kind, id: id.value }) : err(`must be ${kind}:id`);
  },
);
export const removable: Schema<Removable> = convert(readable, (target) =>
  target.kind === "world" || target.kind === "rules"
    ? err(`can't be ${target.kind}`)
    : ok(target),
);
/** An edit to weigh and not make: what `write` takes, and what to remove. */
export const SUPPOSE: Schema<{ write: WriteArgs; remove: Removable[] }> = {
  json: {
    type: "object",
    description:
      "An edit as write takes it, and remove: refs. Says what it would break, fix or move, and saves nothing",
  },
  parse(value, path) {
    const given: { [key: string]: unknown } =
      typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
    const { remove: gone, ...rest } = given;
    const write = WRITE.parse(Object.keys(given).length ? rest : value, path);
    const remove = array(removable).parse(gone ?? [], `${path}.remove`);
    return write.isOk() && remove.isOk()
      ? ok({ write: write.value, remove: remove.value })
      : err(
          [write, remove].flatMap((each) => (each.isErr() ? each.error : [])),
        );
  },
};
