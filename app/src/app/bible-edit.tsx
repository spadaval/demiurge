/**
 * Direct edits to the story bible from the World inspector: the few edits
 * where a click is faster than asking the agent (DESIGN.md, World
 * Inspector, Direct edits). Each runs a story command through
 * `Bible.edit`, the path the story agent's tool calls take, and the sheet
 * then shows what the edit kept (contradictions, timeline problems) and what
 * may still state what it changed, as the agent is told (`EditReport` in
 * `./inspector-edits.tsx`).
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StoryCommand } from "~/story/commands";
import type { StoryStoreError } from "~/story/store";
import type { ProseNotRead } from "~/story/stored-prose";
import type { EditWarnings } from "~/story/tools";
import { describeStorageError } from "./environment";
import { useServices } from "./hooks";

/** What the last direct edit on the sheet came to. */
export type EditOutcome =
  /**
   * Saved. `warnings` are what it kept and what may still state what it
   * changed, as the agent's tool result has them.
   */
  | {
      readonly kind: "saved";
      readonly done: string;
      readonly warnings: EditWarnings | null;
      /**
       * Linked scenes whose prose the trace couldn't read, so may still
       * state what changed though no suspect names them.
       */
      readonly proseNotRead: readonly ProseNotRead[];
    }
  /** The story refused the command; nothing changed. */
  | {
      readonly kind: "refused";
      readonly done: string;
      readonly message: string;
    }
  /** Storage failed, or the stored bible didn't load; nothing changed. */
  | { readonly kind: "failed"; readonly message: string };

export interface BibleEdits {
  /** False on a read-only tab: the controls aren't shown. */
  readonly writable: boolean;
  /** Whether an edit is being saved; controls wait for it. */
  readonly pending: boolean;
  readonly outcome: EditOutcome | null;
  /**
   * Runs `command`; `done` says what it does, in the past tense ("Chose
   * …"). Resolves true when the edit was saved.
   */
  edit(command: StoryCommand, done: string): Promise<boolean>;
  /**
   * The same for words saved as the writer leaves them, resolving to why
   * they weren't, or null. `done` is asked once they are, and gives null when
   * later words are waiting: what is on the page isn't saved then.
   */
  write(
    command: StoryCommand,
    done: () => string | null,
  ): Promise<string | null>;
  dismiss(): void;
}

const EditsContext = createContext<BibleEdits | null>(null);

export function useBibleEdits(): BibleEdits {
  const edits = useContext(EditsContext);
  if (!edits) throw new Error("useBibleEdits outside BibleEditsProvider");
  return edits;
}

/**
 * Direct edits for one sheet. A different `sheet` (another view or record)
 * clears the last outcome, which belongs to the sheet it was made on.
 */
export function BibleEditsProvider({
  sheet,
  children,
}: {
  sheet: string;
  children: ReactNode;
}) {
  const { bible, workspace } = useServices();
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<EditOutcome | null>(null);
  const shown = useRef(sheet);
  shown.current = sheet;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new sheet clears the outcome
  useEffect(() => setOutcome(null), [sheet]);

  const write = useCallback(
    async (command: StoryCommand, done: () => string | null) => {
      const on = shown.current;
      setPending(true);
      const result = await bible.edit(command);
      setPending(false);
      // Left the sheet while it saved: the outcome isn't this sheet's.
      const show = (outcome: EditOutcome) => {
        if (shown.current === on) setOutcome(outcome);
      };
      if (result.isErr()) {
        show({ kind: "failed", message: describeEditError(result.error) });
        return editProblem(result.error);
      }
      const answer = result.value;
      if (!answer.ok) {
        show({
          kind: "refused",
          done: done() ?? "",
          message: answer.error.message,
        });
        return answer.error.message;
      }
      const said = done();
      if (said !== null)
        show({
          kind: "saved",
          done: said,
          warnings: answer.kind === "mutation" ? answer.warnings : null,
          proseNotRead: answer.proseNotRead ?? [],
        });
      return null;
    },
    [bible],
  );
  const edit = useCallback(
    async (command: StoryCommand, done: string) =>
      (await write(command, () => done)) === null,
    [write],
  );

  const value = useMemo(
    (): BibleEdits => ({
      writable: !workspace.readOnly,
      pending,
      outcome,
      edit,
      write,
      dismiss: () => setOutcome(null),
    }),
    [workspace.readOnly, pending, outcome, edit, write],
  );
  return <EditsContext value={value}>{children}</EditsContext>;
}

const editProblem = (error: StoryStoreError): string =>
  error.kind === "failure" ||
  error.kind === "read_only" ||
  error.kind === "not_found"
    ? describeStorageError(error)
    : error.message;

const describeEditError = (error: StoryStoreError): string =>
  `The edit wasn't saved${error.kind === "failure" || error.kind === "read_only" || error.kind === "not_found" ? "." : ":"} ${editProblem(error)}`;
