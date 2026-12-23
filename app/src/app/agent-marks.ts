/**
 * The marks on paragraphs an agent wrote, for the pages that show them
 * (`undo/agent-marks.ts`). What agents wrote in a document is read from the
 * log once it is shown, and again when an agent writes there.
 */
import { loadSessionLog, stepRecordId } from "~/agent/records";
import { runOfChange } from "~/agent/runner";
import type { StorageAdapter } from "~/storage/types";
import {
  type AgentMark,
  type AgentWrite,
  agentWrites,
  dismissedMarks,
  dismissMarks,
  markKey,
} from "~/undo/agent-marks";
import { createStore, type Store } from "~/workspace/store";
import { describeStorageError } from "./environment";
import type { AppTalk } from "./talk";

export interface DocumentMarks {
  readonly writes: readonly AgentWrite[];
  readonly dismissed: ReadonlySet<string>;
}

/** The request behind a mark. */
export interface MarkRequest {
  /** What the writer asked; null when its record is gone. */
  readonly said: string | null;
  /** The topic it was asked in, and the turn that answers it. */
  readonly topic: {
    readonly id: string;
    readonly title: string;
    readonly message: number | null;
  } | null;
}

export interface AppAgentMarks {
  readonly readOnly: boolean;
  readonly documents: Store<ReadonlyMap<string, DocumentMarks>>;
  /** Reads a document's marks again. */
  load(document: string): Promise<void>;
  request(mark: AgentMark): Promise<MarkRequest>;
  /** Null once stored; otherwise why it couldn't be. */
  dismiss(
    document: string,
    marks: readonly AgentMark[],
  ): Promise<string | null>;
}

export function createAppAgentMarks(input: {
  readonly storage: StorageAdapter;
  readonly talk: AppTalk;
  readonly readOnly: boolean;
  readonly now?: () => number;
}): AppAgentMarks {
  const { storage, talk, readOnly } = input;
  const documents = createStore<ReadonlyMap<string, DocumentMarks>>(new Map());
  const reads = new Map<string, number>();
  const set = (document: string, marks: DocumentMarks) =>
    documents.set(new Map(documents.get()).set(document, marks));

  return {
    readOnly,
    documents,
    async load(document) {
      const turn = (reads.get(document) ?? 0) + 1;
      reads.set(document, turn);
      const writes = await agentWrites(storage.history, document);
      const dismissed = await dismissedMarks(storage, document);
      if (reads.get(document) !== turn) return;
      if ("kind" in writes || dismissed.isErr()) {
        // The text is what matters here; without the log it has no marks.
        console.warn(
          `The agent's marks on ${document} could not be read`,
          "kind" in writes ? writes : dismissed,
        );
        return;
      }
      set(document, { writes, dismissed: dismissed.value });
    },
    async request({ change }) {
      const run = runOfChange(change);
      if (run === null) return { said: null, topic: null };
      const log = await loadSessionLog(storage, run.session);
      const said = log.isOk()
        ? (log.value.session.runs[run.run - 1]?.message ?? null)
        : null;
      const topic = talk.topics
        .get()
        .find(({ session }) => session === run.session);
      if (topic === undefined) return { said, topic: null };
      await talk.open(topic.id);
      const steps = new Set(
        log.isOk()
          ? log.value.steps
              .filter((step) => step.run === run.run)
              .map((step) => stepRecordId(run.session, step.index))
          : [],
      );
      const message =
        talk.views
          .get()
          .get(topic.id)
          ?.messages.findIndex(
            ({ author }) =>
              author.kind === "model" &&
              author.requestId !== null &&
              steps.has(author.requestId),
          ) ?? -1;
      return {
        said,
        topic: {
          id: topic.id,
          title: topic.title,
          message: message === -1 ? null : message,
        },
      };
    },
    async dismiss(document, marks) {
      if (readOnly) return "This tab is read-only.";
      const stored = await dismissMarks(
        storage,
        document,
        marks,
        (input.now ?? Date.now)(),
      );
      if (stored.isErr()) return describeStorageError(stored.error);
      const current = documents.get().get(document);
      if (current)
        set(document, {
          ...current,
          dismissed: new Set([...current.dismissed, ...marks.map(markKey)]),
        });
      return null;
    },
  };
}
