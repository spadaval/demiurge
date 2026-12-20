import { nanoid } from "platejs";
import { Plate, PlateContent } from "platejs/react";
import { useEffect } from "react";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import type { JsonValue } from "~/storage/types";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "~/story/scratchpad-id";
import { addScratchpadDocument, loadScratchpad } from "~/story/store";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import {
  describeCommandError,
  describeReadOnly,
  describeSaveStatus,
} from "./environment";
import { useServices, useStore } from "./hooks";
import { mirrorBlocks, SaveProblem, SaveStatusLine } from "./pages";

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
      hold.release();
      hold = null;
      problem(describeCommandError(loaded.error));
      return;
    }
    const session = loaded.value;
    if (draft && session.editor !== draft && !workspace.readOnly) {
      hold.release();
      hold = null;
      problem(
        "The first edit is still in memory. The document could not take its editor. Close and reopen the Scratchpad after saving a backup.",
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
          ? describeReadOnly(session.readOnlyReason)
          : null,
    });
    await session.flush();
  };
  const save = (): Promise<void> => {
    if (writing) return writing;
    if (handed && state.get().session?.readOnlyReason?.kind === "no_snapshot") {
      hold?.release();
      hold = null;
      handed = false;
      writing = attach().finally(() => {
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
        const saved = await addScratchpadDocument(bible.storage, {
          id: SCRATCHPAD_ID,
          purpose: SCRATCHPAD_PURPOSE,
          title: "World Scratchpad",
          content: content.value as JsonValue,
          updatedAt: Date.now(),
        });
        if (saved.isErr()) {
          withdraw();
          problem(
            saved.error.kind === "invalid_story"
              ? saved.error.message
              : "The Scratchpad was not saved. Try saving again.",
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
          loaded.error.kind === "invalid_story"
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
    flush: save,
  });
  return { state, open, save };
}

export function ScratchpadPage({ live }: { live: boolean }) {
  const { scratchpad, workspace } = useServices();
  const { editor, session, problem } = useStore(scratchpad.state);
  useEffect(() => {
    void scratchpad.open();
  }, [scratchpad]);
  return (
    <section className="sheet inspector-sheet">
      <header className="sheet-head inspector-head">
        <h1 className="sheet-title">World Scratchpad</h1>
        <p className="inspector-lede">
          Ideas kept outside the manuscript and automatic model context.
        </p>
      </header>
      <div className="article-prose">
        {session && (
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
              onClick={() => {
                void (editor ? scratchpad.save() : scratchpad.open());
              }}
            >
              Try saving again
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
