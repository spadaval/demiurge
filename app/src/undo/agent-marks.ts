/**
 * Which paragraphs an agent last wrote (decision 11, docs/rebuild/history.md,
 * "The agent's mark"). The change log says so: a paragraph is marked while it
 * is exactly what an entry of an agent's run left there. So the mark goes as
 * soon as the paragraph is edited, or the run undone, and comes back if that
 * is taken back.
 *
 * It is on that text in every version, wherever the run wrote it: a version
 * begun later has the paragraph too, and so does Main once it uses one. The
 * log says who wrote what only in the version it was written in, so every
 * version's is read.
 *
 * Only a dismissal is stored: a small record naming the document, the block
 * and the change. It copies nothing from the log and names no entry, so it
 * holds however the change's entries are written again.
 */
import { okAsync, type ResultAsync } from "neverthrow";
import { runOfChange } from "../agent/runner";
import { canonicalize } from "../content/canonicalize";
import { withoutRanges } from "../content/projections";
import { writerNoteCuts } from "../content/writer-notes";
import { canonicalJson, hashRecord } from "../storage/canonical";
import type { HistoryReader } from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
} from "../storage/types";

/** A paragraph as a run of an agent left it. */
export interface AgentWrite {
  readonly block: string;
  readonly change: string;
  /** The block's canonical JSON. */
  readonly left: string;
}

export interface AgentMark {
  readonly block: string;
  readonly change: string;
}

export const markKey = ({ block, change }: AgentMark) =>
  JSON.stringify([block, change]);

const PAGE = 200;

/**
 * Everything agents' runs wrote in a document's paragraphs, in any version.
 * The open version's come first: a change brought into another is a change of
 * its own there, and each version's mark leads to its own.
 */
export async function agentWrites(
  storage: Pick<StorageAdapter, "history" | "versions">,
  document: string,
): Promise<readonly AgentWrite[] | StorageError> {
  const list = await storage.versions.list();
  if (list.isErr()) return list.error;
  const writes: AgentWrite[] = [];
  const { active, versions } = list.value;
  const others = versions.map(({ id }) => id).filter((id) => id !== active);
  for (const id of [active, ...others]) {
    const found = await writesIn(storage.history, document, id);
    if ("kind" in found) return found;
    writes.push(...found);
  }
  return writes;
}

async function writesIn(
  history: HistoryReader,
  document: string,
  version: string,
): Promise<readonly AgentWrite[] | StorageError> {
  const writes: AgentWrite[] = [];
  let before: number | null = null;
  do {
    const page: Awaited<ReturnType<HistoryReader["changes"]>> =
      await history.changes({
        version,
        document,
        limit: PAGE,
        ...(before === null ? {} : { before }),
      });
    if (page.isErr()) return page.error;
    for (const { id, who } of page.value.changes) {
      if (who !== "agent" || runOfChange(id) === null) continue;
      const entries = await history.entries(id, version);
      if (entries.isErr()) return entries.error;
      /** A run may write a paragraph twice: only its last word counts. */
      const last = new Map<string, string>();
      for (const { records } of entries.value)
        for (const { collection, key, parts } of records) {
          if (collection !== "documents" || key !== document) continue;
          for (const { part, after } of parts)
            if (part.startsWith("block:")) {
              const block = part.slice("block:".length);
              if (after === undefined) last.delete(block);
              else last.set(block, canonicalJson(after));
            }
        }
      for (const [block, left] of last)
        writes.push({ block, change: id, left });
    }
    before = page.value.next;
  } while (before !== null);
  return writes;
}

const isBlock = (
  node: unknown,
): node is { id: string; type: string; children: readonly unknown[] } =>
  typeof node === "object" &&
  node !== null &&
  "id" in node &&
  typeof node.id === "string" &&
  "type" in node &&
  "children" in node &&
  Array.isArray(node.children);

const textOf = (node: unknown): string =>
  typeof node !== "object" || node === null
    ? ""
    : "text" in node
      ? String(node.text)
      : "children" in node && Array.isArray(node.children)
        ? node.children.map(textOf).join("")
        : "";

/** The marks on `content` as it is now, stored or in an editor, in order. */
export function marksOn(
  content: readonly unknown[],
  writes: readonly AgentWrite[],
  dismissed: ReadonlySet<string>,
): AgentMark[] {
  if (writes.length === 0) return [];
  const byBlock = new Map<string, AgentWrite[]>();
  for (const write of writes)
    byBlock.set(write.block, [...(byBlock.get(write.block) ?? []), write]);
  return content.flatMap((top) =>
    isBlock(top)
      ? (top.type === "ai_segment" ? top.children : [top]).flatMap(
          (block): AgentMark[] => {
            const found = isBlock(block) && byBlock.get(block.id);
            if (!found) return [];
            // What is only a writer's note, or empty, says nothing of an agent's.
            const text = textOf(block);
            if (withoutRanges(text, writerNoteCuts(text)).trim() === "")
              return [];
            const now = canonicalJson(canonicalize(block));
            const write = found.find(({ left }) => left === now);
            return write && !dismissed.has(markKey(write))
              ? [{ block: write.block, change: write.change }]
              : [];
          },
        )
      : [],
  );
}

// ------------------------------------------------------------------ Dismissals

const KIND = "agent-mark-dismissal";
const groupOf = (document: string) => `agent-marks/${document}`;

/** The marks the writer dismissed in a document, by `markKey`. */
export const dismissedMarks = (
  storage: Pick<StorageAdapter, "agentRecords">,
  document: string,
): ResultAsync<ReadonlySet<string>, StorageError> =>
  storage.agentRecords
    .listForSession(groupOf(document))
    .map(
      (records) =>
        new Set(
          records.flatMap(({ kind, data }) =>
            kind === KIND && isMark(data) ? [markKey(data)] : [],
          ),
        ),
    );

const isMark = (data: unknown): data is AgentMark =>
  typeof data === "object" &&
  data !== null &&
  "block" in data &&
  typeof data.block === "string" &&
  "change" in data &&
  typeof data.change === "string";

/** Stores that these marks are dismissed, one record each. */
export async function dismissMarks(
  storage: StorageAdapter,
  document: string,
  marks: readonly AgentMark[],
  now: number,
): Promise<Awaited<ResultAsync<unknown, StorageError>>> {
  if (marks.length === 0) return okAsync(undefined);
  const records = await Promise.all(
    marks.map(
      async ({ block, change }): Promise<StoredAgentRecord> => ({
        id: `${groupOf(document)}/${await hashRecord([block, change])}`,
        sessionId: groupOf(document),
        kind: KIND,
        data: { document, block, change },
        updatedAt: now,
      }),
    ),
  );
  return recordedAs(storage, {
    who: "writer",
    label: "dismissAgentMark",
  }).batch(records.map((record) => ({ kind: "saveAgentRecord", record })));
}
