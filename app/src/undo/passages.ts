/**
 * What taking text back means for the versions of its passages
 * (docs/rebuild/history.md, "A document's history").
 *
 * A passage is a branch in one record of its document's, apart from the text.
 * Its scope names the blocks that are the version shown, so whatever puts
 * other blocks in the text has to answer for every scope.
 */
import { splitRecord } from "../storage/change-log";
import type { JsonValue } from "../storage/types";
import { samePart } from "./plan";

/** A record's parts (`splitRecord`). */
export type PartMap = ReadonlyMap<string, JsonValue>;

export const isFields = (
  value: unknown,
): value is { readonly [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const idsIn = (parts: PartMap, part: string): string[] => {
  const ids = parts.get(part);
  return Array.isArray(ids) ? ids.map(String) : [];
};

/** The blocks a passage says its text is. */
function namedBy(branch: JsonValue | undefined): string[] {
  if (!isFields(branch) || !isFields(branch.scope)) return [];
  const { blockIds, blockId } = branch.scope;
  return Array.isArray(blockIds)
    ? blockIds.map(String)
    : typeof blockId === "string"
      ? [blockId]
      : [];
}

/**
 * The blocks passages name that aren't in the text, by passage. Nothing for a
 * text whose blocks can't be told apart.
 */
export function missingBlocks(
  branches: PartMap,
  text: PartMap,
): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, readonly string[]>();
  if (!text.has("order")) return found;
  const there = new Set(idsIn(text, "order"));
  for (const id of idsIn(branches, "branches")) {
    const missing = namedBy(branches.get(`branch:${id}`)).filter(
      (block) => !there.has(block),
    );
    if (missing.length > 0) found.set(id, missing);
  }
  return found;
}

/** `missingBlocks` for a document's record of passages and its text. */
export const missingIn = (branches: unknown, document: unknown) =>
  missingBlocks(
    splitRecord("annotations", branches),
    splitRecord("documents", document),
  );

/**
 * The passages a new text leaves without some of their blocks. One that missed
 * a block before is only here if it now misses another.
 */
export function passagesLost(
  before: { readonly branches: unknown; readonly document: unknown },
  after: { readonly branches: unknown; readonly document: unknown },
): ReadonlySet<string> {
  const had = missingIn(before.branches, before.document);
  return new Set(
    [...missingIn(after.branches, after.document)].flatMap(([id, blocks]) =>
      blocks.every((block) => had.get(id)?.includes(block)) ? [] : [id],
    ),
  );
}

const blocksOf = (version: JsonValue | undefined): readonly JsonValue[] =>
  isFields(version) && Array.isArray(version.blocks) ? version.blocks : [];
const idOf = (block: JsonValue) => (isFields(block) ? String(block.id) : "");

/** Whether a block is in the text as it is here, whatever else a segment says. */
const says = (text: PartMap, block: JsonValue): boolean =>
  isFields(block) && block.type === "ai_segment"
    ? Array.isArray(block.children) &&
      block.children.every((child) => says(text, child))
    : samePart(text.get(`block:${idOf(block)}`), block);

/** Whether `ids` stand in the text one after the other. */
const isRun = (order: readonly string[], ids: readonly string[]) => {
  const at = order.indexOf(ids[0] ?? "");
  return at !== -1 && ids.every((id, i) => order[at + i] === id);
};

/**
 * The passages as they are, over the text of the moment `then` is from.
 *
 * - One that was there then points at the version it pointed at.
 * - One made since points at its version that this text is.
 * - One with no version in this text is closed: there is nothing to choose
 *   for, and nothing to put a version in place of.
 * - One closed since comes back if it was there then, so going back and forth
 *   loses no version.
 *
 * Versions made since stay, and those discarded since stay discarded, but for
 * the one that is in the text again.
 */
export function readingsBack(
  then: PartMap,
  now: PartMap,
  text: PartMap,
): PartMap {
  // Nor for a record the app can't read, which stays as it is.
  if (!text.has("order") || !(now.size > 0 ? now : then).has("branches"))
    return now;
  const order = idsIn(text, "order");
  const there = new Set(order);
  const inText = (branch: JsonValue | undefined) => {
    const named = namedBy(branch);
    return named.length > 0 && named.every((id) => there.has(id));
  };
  const parts = new Map(
    // With no record left, its other fields come from the older one.
    [...(now.size > 0 ? now : then)].filter(([part]) => !isPassage(part)),
  );
  const kept: string[] = [];
  /** Texts that have a passage: a second one would shadow the first. */
  const taken = new Set<string>();
  const keep = (id: string, branch: JsonValue, versions: PartMap) => {
    const key = JSON.stringify(namedBy(branch));
    const whole = isFields(branch) && branch.kind === "blocks";
    if (whole && taken.has(key)) return;
    if (whole) taken.add(key);
    kept.push(id);
    parts.set(`branch:${id}`, branch);
    parts.set(`versions:${id}`, [...versions.keys()]);
    for (const [version, reading] of versions)
      parts.set(`version:${id}/${version}`, reading);
  };
  const versionsOf = (from: PartMap, id: string) =>
    new Map(
      idsIn(from, `versions:${id}`).flatMap((version) => {
        const reading = from.get(`version:${id}/${version}`);
        return reading === undefined ? [] : [[version, reading] as const];
      }),
    );

  for (const id of idsIn(now, "branches")) {
    const branch = now.get(`branch:${id}`);
    if (!isFields(branch)) continue;
    const versions = versionsOf(now, id);
    const older = then.get(`branch:${id}`);
    if (isFields(older)) {
      const active = String(older.activeVersionId);
      const reading = then.get(`version:${id}/${active}`);
      if (reading === undefined || !inText(older)) continue;
      versions.set(active, reading);
      keep(
        id,
        // The version it began with may have been discarded since.
        versions.has(String(older.originalVersionId))
          ? older
          : { ...older, originalVersionId: branch.originalVersionId ?? active },
        versions,
      );
      continue;
    }
    if (branch.kind === "blocks") {
      const fits = [...versions].filter(([, reading]) =>
        isRun(order, blocksOf(reading).map(idOf)),
      );
      // Two can have the same blocks: a first version, and what was typed in it.
      const [version, reading] =
        fits.find(([, each]) =>
          blocksOf(each).every((block) => says(text, block)),
        ) ??
        fits[0] ??
        [];
      if (version !== undefined) {
        keep(
          id,
          {
            ...branch,
            activeVersionId: version,
            scope: {
              ...(isFields(branch.scope) ? branch.scope : {}),
              blockIds: blocksOf(reading).map(idOf),
            },
          },
          versions,
        );
        continue;
      }
    }
    if (inText(branch)) keep(id, branch, versions);
  }
  const known = new Set(idsIn(now, "branches"));
  for (const id of idsIn(then, "branches")) {
    const older = then.get(`branch:${id}`);
    if (!known.has(id) && older !== undefined && inText(older))
      keep(id, older, versionsOf(then, id));
  }
  if (now.size === 0 && kept.length === 0) return now;
  return parts.set("branches", kept);
}

const isPassage = (part: string) =>
  part === "branches" ||
  part.startsWith("branch:") ||
  part.startsWith("versions:") ||
  part.startsWith("version:");
