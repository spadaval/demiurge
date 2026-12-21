import { err, ok } from "neverthrow";
import { canonicalize } from "~/content/canonicalize";
import {
  type ManuscriptFile,
  type ManuscriptTitle,
  manuscriptMarkdown,
} from "~/manuscript/download";
import { readSavedWriting, type SavedWriting } from "~/manuscript/saved-view";
import type { StorageAdapter } from "~/storage/types";
import type { Workspace } from "./workspace";

const changed = () =>
  err([
    "Writing, placement or version changed while preparing the manuscript. Download manuscript again for a fresh attempt.",
  ]);
const unsettledTitle = () =>
  err([
    "An included manuscript title is unfinished, saving, failed, or changed during preparation. In the sidebar, reopen Manuscript if hidden, then Save plan or Cancel the title edit; wait for a pending save and retry a failed save. On its page, finish or retry the scene title with Enter, or save or discard the book/chapter title. Reopen a closed page if needed. Then download manuscript again.",
  ]);
// Only metadata that determines this manuscript belongs in the comparison.
const placement = (view: SavedWriting) =>
  JSON.stringify({
    scenes: view.scenes.map(({ body, ...scene }) => ({
      ...scene,
      body: body.kind === "ready" ? body.documentId : body,
    })),
    containers: view.pages
      .filter((p) => p.kind === "book" || p.kind === "chapter")
      .map((p) =>
        p.kind === "book"
          ? [p.kind, p.id, p.title]
          : [p.kind, p.id, p.title, p.bookId],
      ),
  });

/** No captured tree is ever written. Existing sessions save themselves; fresh saved trees supply the file. */
export async function deliverManuscript({
  workspace,
  storage,
  currentVersion,
  valid,
  deliver,
  titlesUnchanged = () => true,
}: {
  workspace: Workspace;
  storage: StorageAdapter;
  currentVersion: () => Promise<boolean>;
  valid: () => boolean;
  /** Synchronous browser handoff, after the last check and with no intervening await. */
  deliver: (file: ManuscriptFile) => void;
  /** Captured before the first await, scoped by the formatter's contributing owners. */
  titlesUnchanged?: (titles: readonly ManuscriptTitle[]) => boolean;
}) {
  const sessions = new Map(
    [...workspace.loaded.get()].flatMap((id) => {
      const session = workspace.session(id);
      return session
        ? [
            [
              id,
              {
                session,
                tree: session.editor.children,
              },
            ] as const,
          ]
        : [];
    }),
  );
  if (!valid() || !(await currentVersion()) || !valid()) return changed();
  const initial = await readSavedWriting(storage);
  if (!valid()) return changed();
  if (initial.isErr())
    return err([
      "The manuscript could not be read. Refresh, then download again.",
    ]);
  const headings = manuscriptMarkdown(initial.value);
  const titleChanged = () =>
    !workspace.readOnly &&
    headings.isOk() &&
    !titlesUnchanged(headings.value.titles);
  const stale = () => (titleChanged() ? unsettledTitle() : changed());
  if (titleChanged()) return unsettledTitle();
  const ids = initial.value.scenes.flatMap((s) =>
    s.body.kind === "ready" ? [s.body.documentId] : [],
  );
  const unchanged = () =>
    valid() &&
    (workspace.readOnly ||
      ids.every((id) => {
        const captured = sessions.get(id);
        const current = workspace.session(id);
        return captured
          ? current === captured.session &&
              current.editor.children === captured.tree
          : current === undefined;
      }));
  if (!unchanged() || !(await currentVersion()) || !unchanged()) return stale();
  if (!workspace.readOnly) {
    // A missing/disputed owner cannot authorize a save from this path.
    if (!initial.value.manuscriptComplete)
      return manuscriptMarkdown(initial.value);
    for (const id of ids) {
      if (!unchanged()) return stale();
      const captured = sessions.get(id);
      if (!captured) continue;
      const status = await captured.session.flush();
      if (!unchanged()) return stale();
      if (
        captured.session.hasUnsavedChanges() ||
        (status.kind !== "saved" && !captured.session.readOnly)
      )
        return err([
          "Scene writing could not be saved. Your edits remain in the editor. Retry saves, then download manuscript again.",
        ]);
    }
  }
  // Readers use precisely one coherent saved selection and never flush sessions.
  const confirmed = workspace.readOnly
    ? initial
    : await readSavedWriting(storage);
  if (!unchanged() || !(await currentVersion()) || !unchanged()) return stale();
  if (confirmed.isErr())
    return err([
      "The saved manuscript could not be confirmed. Refresh, then download again.",
    ]);
  if (placement(initial.value) !== placement(confirmed.value)) return stale();
  const originalScenes = new Map(
    initial.value.scenes.map((scene) => [scene.id, scene]),
  );
  for (const scene of confirmed.value.scenes) {
    if (scene.body.kind !== "ready") continue;
    const id = scene.body.documentId;
    const captured = workspace.readOnly ? undefined : sessions.get(id);
    const old = originalScenes.get(scene.id);
    const expected = captured
      ? JSON.stringify(canonicalize(captured.tree))
      : old?.body.kind === "ready"
        ? JSON.stringify(old.body.content)
        : undefined;
    if (
      JSON.stringify(scene.body.content) !== expected ||
      captured?.session.hasUnsavedChanges()
    )
      return stale();
  }
  const file = manuscriptMarkdown(confirmed.value);
  if (file.isErr()) return file;
  if (!unchanged()) return stale();
  if (!workspace.readOnly && !titlesUnchanged(file.value.titles))
    return unsettledTitle();
  deliver(file.value);
  return ok(file.value);
}
