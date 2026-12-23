import { nanoid, RangeApi } from "platejs";
import { Plate, PlateContent } from "platejs/react";
import { useEffect, useRef } from "react";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import { recordedAs } from "~/storage/origin";
import type { JsonValue } from "~/storage/types";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "~/story/scratchpad-id";
import { addScratchpadDocument, loadScratchpad } from "~/story/store";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError, describeSaveStatus } from "./environment";
import { HistoryLinks } from "./history-links";
import { useServices, useStore } from "./hooks";
import { mirrorBlocks, SaveProblem, SaveStatusLine } from "./pages";
import { ScratchpadDiscussion } from "./scratchpad-discussion";
import { ScratchpadProcess } from "./scratchpad-process-ui";
import { SavedStoryReviews } from "./story-review";

/** One editor per world, kept across mounts and first-write failures. */
export function createScratchpad(bible: Bible, workspace: Workspace) {
  const state = createStore<{
    editor: DocumentEditor | null;
    session: DocumentSession | null;
    problem: string | null;
  }>({ editor: null, session: null, problem: null });
  let initialising: Promise<void> | null = null;
  let writing: Promise<void> | null = null;
  let created = false;
  let handed = false;
  let draft: DocumentEditor | null = null;
  let draftBaseline = "";
  const draftChanged = () =>
    draft !== null &&
    JSON.stringify(canonicalize(draft.children)) !== draftBaseline;
  let hold: ReturnType<Workspace["holdScratchpad"]> | null = null;
  const problem = (message: string | null) =>
    state.set({ ...state.get(), problem: message });
  const attach = async () => {
    hold ??= workspace.holdScratchpad();
    const loaded = await hold.session;
    if (loaded.isErr()) {
      await hold.release();
      hold = null;
      problem(describeCommandError(loaded.error));
      return;
    }
    const session = loaded.value;
    if (draft && session.editor !== draft && !workspace.readOnly) {
      await hold.release();
      hold = null;
      problem(
        "Demiurge couldn’t start autosave. Keep this tab open. Copy your ideas somewhere safe or free up space and try again.",
      );
      return;
    }
    if (!handed) session.status.subscribe(() => state.set({ ...state.get() }));
    handed = true;
    state.set({
      editor: session.editor,
      session,
      problem:
        session.readOnlyReason?.kind === "no_snapshot"
          ? "The Scratchpad is read-only because a recovery copy couldn’t be saved. Free up space and try again."
          : null,
    });
    await session.flush();
  };
  const save = (): Promise<void> => {
    if (writing) return writing;
    if (state.get().session?.readOnlyReason?.kind === "no_snapshot") {
      // Dispose the failed session before acquiring a new lease. Otherwise
      // the workspace returns the same read-only editor on every retry.
      writing = (async () => {
        await hold?.release();
        hold = null;
        handed = false;
        await attach();
      })().finally(() => {
        writing = null;
      });
      return writing;
    }
    if (workspace.readOnly || handed || !draft || (!created && !draftChanged()))
      return Promise.resolve();
    const editor = draft;
    writing = (async () => {
      if (!created) {
        const content = validateDocument(canonicalize(editor.children));
        if (content.isErr()) {
          problem(
            describeSaveStatus({ kind: "invalid", error: content.error }),
          );
          return;
        }
        const withdraw = workspace.provideEditor(SCRATCHPAD_ID, editor);
        const saved = await addScratchpadDocument(
          recordedAs(bible.storage, {
            who: "writer",
            label: "createScratchpad",
          }),
          {
            id: SCRATCHPAD_ID,
            purpose: SCRATCHPAD_PURPOSE,
            title: "World Scratchpad",
            content: content.value as JsonValue,
            updatedAt: Date.now(),
          },
        );
        if (saved.isErr()) {
          withdraw();
          problem(
            saved.error.kind === "invalid_story"
              ? saved.error.message
              : "The Scratchpad was not saved. Keep this tab open.",
          );
          return;
        }
        created = true;
      }
      await attach();
    })().finally(() => {
      writing = null;
    });
    return writing;
  };
  const open = (): Promise<void> => {
    if (state.get().editor) return Promise.resolve();
    if (initialising) return initialising;
    initialising = (async () => {
      const loaded = await loadScratchpad(bible.storage);
      if (loaded.isErr()) {
        problem(
          loaded.error.kind === "ownership_conflict"
            ? loaded.error.message
            : "The Scratchpad could not be loaded. Try again.",
        );
        return;
      }
      if (loaded.value) {
        created = true;
        await attach();
      } else {
        draft = createDocumentEditor(
          [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
          {
            onChange: () => {
              state.set({ ...state.get() });
              if (!created) void save();
            },
          },
        );
        draftBaseline = JSON.stringify(canonicalize(draft.children));
        state.set({ editor: draft, session: null, problem: null });
      }
    })().finally(() => {
      initialising = null;
    });
    return initialising;
  };
  workspace.track({
    hasUnsavedChanges: () =>
      writing !== null ||
      (!handed && draft !== null && (created || draftChanged())),
    flush: () => writing ?? (handed ? Promise.resolve() : save()),
  });
  return { state, open, save };
}

// Slate can still hold the earlier Process selection when a writer clicks
// back into the pad and types before the browser dispatches selectionchange.
// In that case it inserts at the DOM caret, then restores the old selection,
// so the very next input replaces the passage. Reconcile before Slate edits.
// Capture the current range on toolbar blur for the same reason.
function useScratchpadSelection(editor: DocumentEditor | null) {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = field.current;
    if (!editor || !element) return;
    const reconcile = (event: Event) => {
      // Slate moves a plain horizontal arrow from its own selection. The
      // browser may just have moved to Home/End. Leave extensions to it.
      if (
        event instanceof KeyboardEvent &&
        (event.isComposing ||
          event.shiftKey ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight"))
      )
        return;
      if (
        event instanceof InputEvent &&
        (event.isComposing ||
          !editor.selection ||
          RangeApi.isCollapsed(editor.selection))
      )
        return;
      const selection = element.ownerDocument.getSelection();
      if (
        !selection?.anchorNode ||
        !element.contains(selection.anchorNode) ||
        !selection.focusNode ||
        !element.contains(selection.focusNode)
      )
        return;
      const current = editor.api.toSlateRange(selection, {
        exactMatch: false,
        suppressThrow: true,
      });
      if (
        current &&
        (!editor.selection || !RangeApi.equals(current, editor.selection))
      )
        editor.tf.select(current);
    };
    element.addEventListener("beforeinput", reconcile, true);
    element.addEventListener("keydown", reconcile, true);
    element.addEventListener("blur", reconcile, true);
    return () => {
      element.removeEventListener("beforeinput", reconcile, true);
      element.removeEventListener("keydown", reconcile, true);
      element.removeEventListener("blur", reconcile, true);
    };
  }, [editor]);
  return field;
}

export function ScratchpadPage({ live }: { live: boolean }) {
  const { scratchpad, workspace } = useServices();
  const { editor, session, problem } = useStore(scratchpad.state);
  const field = useScratchpadSelection(
    live && !workspace.readOnly ? editor : null,
  );
  useEffect(() => {
    void scratchpad.open();
  }, [scratchpad]);
  return (
    <section className="sheet inspector-sheet">
      <div className="sheet-head inspector-head">
        <header>
          <h1 className="sheet-title">World Scratchpad</h1>
          <p className="inspector-lede">
            Ideas kept outside the manuscript and automatic model context.
          </p>
        </header>
        {session && (
          <div className="document-toolbar">
            <HistoryLinks session={session} />
          </div>
        )}
        <SavedStoryReviews />
        {editor &&
          live &&
          !workspace.readOnly &&
          !session?.readOnly &&
          !problem && (
            <>
              <ScratchpadProcess editor={editor} />
              <ScratchpadDiscussion editor={editor} />
            </>
          )}
      </div>
      <div className="article-prose">
        {session && !problem && (
          <>
            <p className="article-status">
              <SaveStatusLine session={session} />
            </p>
            <SaveProblem session={session} />
          </>
        )}
        {editor &&
          (live ? (
            <Plate
              editor={editor}
              readOnly={workspace.readOnly || (session?.readOnly ?? false)}
            >
              <PlateContent
                className="prose"
                ref={field}
                aria-label="Scratchpad text"
                placeholder="Write an idea…"
              />
            </Plate>
          ) : (
            <section className="mirror-prose" aria-label="Scratchpad mirror">
              {mirrorBlocks(editor.children).map((block) => (
                <p key={block.id}>{block.text || " "}</p>
              ))}
            </section>
          ))}
        {problem && (
          <p className="save-problem" role="alert">
            {problem}{" "}
            <button
              type="button"
              className="button scratchpad-retry"
              onClick={() => {
                void (editor ? scratchpad.save() : scratchpad.open());
              }}
            >
              {editor ? "Try saving again" : "Try opening again"}
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
