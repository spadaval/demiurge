import { err, ok, type Result } from "neverthrow";
import { isScratchpadId } from "./scratchpad-id";
export type TrashTarget = {
  kind: "scene" | "actor" | "object" | "entity" | "document";
  id: string;
  documentId?: string;
};
/** Check the independent marker even when the rest of a partially synced bible is invalid. */
export function parseTrash(value: unknown): Result<TrashTarget[], string> {
  if (!Array.isArray(value)) return err("Trash must be a list of identities.");
  const seen = new Set<string>();
  const targets: TrashTarget[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null)
      return err("Invalid Trash identity.");
    const t = item as Record<string, unknown>;
    if (
      typeof t.kind !== "string" ||
      !["scene", "actor", "object", "entity", "document"].includes(t.kind) ||
      typeof t.id !== "string" ||
      !t.id.trim() ||
      /[\ud800-\udfff]/u.test(t.id) ||
      (t.kind === "document" &&
        (isScratchpadId(t.id) || t.documentId !== undefined)) ||
      Object.keys(t).some((k) => !["kind", "id", "documentId"].includes(k)) ||
      (t.documentId !== undefined &&
        (typeof t.documentId !== "string" ||
          !t.documentId.trim() ||
          isScratchpadId(t.documentId)))
    )
      return err("Invalid Trash identity or document owner.");
    const key = `${t.kind}:${t.id}`;
    if (seen.has(key)) return err("Duplicate Trash identity.");
    seen.add(key);
    targets.push(t as TrashTarget);
  }
  return ok(targets);
}

/** A marker may arrive before its owner. Never let a second key claim that identity. */
export function validTrashRecord(record: {
  id: string;
  kind: unknown;
  data: unknown;
}): boolean {
  if (record.kind !== "trash")
    return record.id !== "trash" && !record.id.startsWith("trash/");
  const parsed = parseTrash([record.data]);
  if (parsed.isErr()) return false;
  const [target] = parsed.value;
  return (
    !!target &&
    record.id === `trash/${target.kind}/${encodeURIComponent(target.id)}`
  );
}
