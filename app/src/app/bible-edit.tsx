/**
 * Direct edits to the story bible from the World inspector: the few edits
 * where a click is faster than asking the agent (DESIGN.md, World
 * Inspector, Direct edits). Each runs a story command through
 * `Bible.edit`, the path the story agent's tool calls take, and the sheet
 * then shows what the edit kept (contradictions, timeline problems) and what
 * may still state what it changed, as the agent is told (`EditReport` in
 * `./inspector-edits.tsx`).
 */

import type { Result } from "neverthrow";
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
import type { Story } from "~/story/story";
import type { EditWarnings, PlannedCommand } from "~/story/tools";
import { describeRefusal } from "./environment";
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

/**
 * A command, or the plan of one that depends on more than what it names: a
 * page can be behind the story, so whatever it shows is read again then.
 */
export type StoryEdit = StoryCommand | PlannedCommand;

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
  edit(command: StoryEdit, done: string): Promise<boolean>;
  /**
   * The same for words saved as the writer leaves them, resolving to why
   * they weren't, or null. `done` is asked once they are, and gives null when
   * later words are waiting: what is on the page isn't saved then.
   */
  write(command: StoryEdit, done: () => string | null): Promise<string | null>;
  /**
   * Runs what `plan` makes of the story as it is then, as one change called
   * `label` in History. Its error says why nothing was changed.
   */
  arrange(
    label: StoryCommand["type"],
    plan: (story: Story) => Result<readonly StoryCommand[], string>,
    done: string,
  ): Promise<boolean>;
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
    async (command: StoryEdit, done: () => string | null) => {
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
        return describeRefusal(result.error);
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
    async (command: StoryEdit, done: string) =>
      (await write(command, () => done)) === null,
    [write],
  );

  const arrange = useCallback<BibleEdits["arrange"]>(
    async (label, plan, done) => {
      const on = shown.current;
      setPending(true);
      const result = await bible.editTogether(label, (story) =>
        plan(story).mapErr((message) => ({
          kind: "invalid_command",
          command: label,
          message,
        })),
      );
      setPending(false);
      if (shown.current === on)
        setOutcome(
          result.isOk()
            ? { kind: "saved", done, warnings: null, proseNotRead: [] }
            : "command" in result.error
              ? { kind: "refused", done, message: result.error.message }
              : { kind: "failed", message: describeEditError(result.error) },
        );
      return result.isOk();
    },
    [bible],
  );

  const value = useMemo(
    (): BibleEdits => ({
      writable: !workspace.readOnly,
      pending,
      outcome,
      edit,
      write,
      arrange,
      dismiss: () => setOutcome(null),
    }),
    [workspace.readOnly, pending, outcome, edit, write, arrange],
  );
  return <EditsContext value={value}>{children}</EditsContext>;
}

const describeEditError = (error: StoryStoreError): string =>
  `The edit wasn't saved${error.kind === "failure" || error.kind === "read_only" || error.kind === "not_found" ? "." : ":"} ${describeRefusal(error)}`;
