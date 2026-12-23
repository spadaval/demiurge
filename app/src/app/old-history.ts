import { okAsync, type ResultAsync } from "neverthrow";
import {
  ARCHIVED_PROVENANCE,
  PROVENANCE,
  withoutReplacedText,
} from "~/generate/provenance";
import type {
  AnnotationRecord,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import type { WriterRole } from "~/workspace/writer-lock";

const isProvenance = ({ kind }: AnnotationRecord) =>
  kind === PROVENANCE || kind === ARCHIVED_PROVENANCE;

/** The label its change has in the log. */
export const CLEARED = "clearReplacedText";

/**
 * Removes the copies that earlier builds kept of text a regeneration
 * replaced. They are in the world's own records, which sync and undo read, so
 * this is a recorded change like any other. Without one the log would no
 * longer add up to the world.
 *
 * It runs before anything else can hold these records, and after a version
 * switch, which refuses to go on from a world that changed since the writer
 * chose. It looks each time a world opens: another version, a world file or
 * another device can still bring such a copy in.
 */
async function clearReplacedText(storage: StorageAdapter): Promise<void> {
  const listed = await storage.annotations.list();
  if (listed.isErr()) return;
  const elsewhere = new Map<string, Promise<string | null>>();
  /**
   * What the document and its other notes say now, passage versions included.
   * Null when the document can't be read, which says nothing about its text.
   */
  const textsOf = (documentId: string) => {
    const known = elsewhere.get(documentId);
    if (known) return known;
    const read = (async () => {
      const document = await storage.documents.load(documentId);
      if (document.isErr() && document.error.kind !== "not_found") return null;
      return JSON.stringify([
        document.isOk() ? document.value.content : null,
        listed.value
          .filter(
            (note) => note.documentId === documentId && !isProvenance(note),
          )
          .map((note) => note.data),
      ]);
    })();
    elsewhere.set(documentId, read);
    return read;
  };
  const cleared: AnnotationRecord[] = [];
  const emptied: string[] = [];
  for (const record of listed.value) {
    if (!isProvenance(record)) continue;
    let inUse = false;
    // Only an archived record asks, so most worlds read no document here.
    if (record.kind === ARCHIVED_PROVENANCE) {
      const texts = await textsOf(record.documentId);
      if (texts === null) continue;
      inUse = texts.includes(JSON.stringify(record.id));
    }
    const rest = withoutReplacedText(record, inUse);
    if (rest === undefined) emptied.push(record.id);
    else if (rest !== record.data)
      cleared.push({ ...record, data: rest, updatedAt: Date.now() });
  }
  if (cleared.length + emptied.length === 0) return;
  // A failure changes nothing, and the next open tries again.
  await storage.batch(
    [
      ...cleared.map((record) => ({ kind: "saveAnnotation" as const, record })),
      ...emptied.map((id) => ({ kind: "deleteAnnotation" as const, id })),
    ],
    { who: "app", label: CLEARED },
  );
}

/**
 * Rids a world of what builds before the change log kept of its past. Only
 * the writer's tab does. Nothing here keeps the world from opening: what
 * fails, or stops halfway, is still there for the next open.
 *
 * `rest` is what the page needn't wait for, since nothing reads it.
 */
export async function clearOldHistory(
  storage: StorageAdapter,
  role: WriterRole,
): Promise<{ readonly rest: ResultAsync<void, StorageError> }> {
  if (role !== "writer") return { rest: okAsync(undefined) };
  await clearReplacedText(storage);
  return { rest: storage.removeOldHistory() };
}
