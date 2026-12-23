import { nanoid } from "platejs";
import { useState } from "react";
import { recordedAs } from "~/storage/origin";
import type { StoryCommand } from "~/story/commands";
import { containerPosition, containersInOrder } from "~/story/containers";
import { executeStoryCommands } from "~/story/store";
import { activeStory } from "~/story/trash";
import { useServices, useStore } from "./hooks";

export type PlanTarget = {
  kind: "book" | "chapter" | "scene";
  id?: string;
  bookId?: string;
  chapterId?: string;
};

/** A small sidebar form, shared by empty and populated manuscript rows. */
export function ManuscriptPlan({
  target,
  onClose,
}: {
  target: PlanTarget;
  onClose: () => void;
}) {
  const { bible, workspace, sidebar } = useServices();
  const state = useStore(bible.state);
  const story = state.kind === "ready" ? activeStory(state.story) : null;
  const original =
    story &&
    (target.kind === "book"
      ? story.books
      : target.kind === "chapter"
        ? story.chapters
        : story.scenes
    ).find((c) => c.id === target.id);
  const [kind, setKind] = useState(target.kind);
  const [id] = useState(() => target.id ?? nanoid());
  // Placement and the page can stay open together. Untouched titles follow
  // the page and never issue a rename when saving a move.
  const draft = sidebar.planDrafts.of(target);
  const { rename, pending, problem } = useStore(draft.state);
  const title = rename?.to ?? original?.title ?? "";
  const [book, setBook] = useState(
    original && "bookId" in original
      ? (original.bookId ?? "")
      : (target.bookId ?? ""),
  );
  const [chapter, setChapter] = useState(
    original && "chapterId" in original
      ? (original.chapterId ?? "")
      : (target.chapterId ?? ""),
  );
  const [before, setBefore] = useState(target.id ? "keep" : "end");
  if (!story || workspace.readOnly) return null;
  const moving = story.scenes.filter((s) =>
    kind === "book"
      ? s.bookId === id
      : kind === "chapter"
        ? s.chapterId === id
        : s.id === id,
  );
  const rest = story.scenes.filter((s) => !moving.includes(s));
  const firstMoving = moving[0];
  const currentIndex = firstMoving
    ? story.scenes.indexOf(firstMoving)
    : original && kind !== "scene"
      ? containerPosition(story, original as (typeof story.books)[number], kind)
      : rest.length;
  const parentEnd = () => {
    const members = rest.flatMap((s, i) =>
      (
        kind === "scene" && chapter
          ? s.chapterId === chapter
          : book
            ? s.bookId === book
            : false
      )
        ? [i]
        : [],
    );
    const last = members.at(-1);
    if (last !== undefined) return last + 1;
    const parent =
      kind === "scene" && chapter
        ? story.chapters.find((c) => c.id === chapter)
        : story.books.find((b) => b.id === book);
    return parent
      ? story.scenes
          .slice(
            0,
            containerPosition(
              story,
              parent,
              chapter && kind === "scene" ? "chapter" : "book",
            ),
          )
          .filter((s) => !moving.includes(s)).length
      : rest.length;
  };
  const peers =
    kind === "scene" || moving.length > 0
      ? []
      : containersInOrder(story, kind, book || undefined).filter(
          (c) =>
            c.id !== id &&
            !rest.some(
              (s) => (kind === "book" ? s.bookId : s.chapterId) === c.id,
            ),
        );
  const submit = async () => {
    if (draft.state.get().pending || workspace.readOnly) return;
    if (
      original &&
      rename &&
      rename.from !== original.title &&
      title !== original.title
    ) {
      draft.problem(
        `The title changed to “${original.title}”. Edit the title here to confirm a rename, or cancel the plan.`,
      );
      return;
    }
    draft.begin();
    let index =
      before === "keep"
        ? Math.min(currentIndex, rest.length)
        : before === "end"
          ? parentEnd()
          : rest.findIndex((s) => s.id === before.slice(2));
    // An empty container can share its end boundary with several siblings.
    // Moving to the end must move after those siblings as well as their scenes.
    let order: number | undefined =
      before === "end" && kind !== "scene" && moving.length === 0
        ? Math.max(-1, ...peers.map((p) => p.order)) + 1
        : undefined;
    if (before.startsWith("c:")) {
      const peer = peers.find((c) => c.id === before.slice(2));
      if (!peer) {
        draft.settle("That destination has changed. Choose it again.");
        return;
      }
      index = story.scenes
        .slice(0, containerPosition(story, peer, kind as "book" | "chapter"))
        .filter((s) => !moving.includes(s)).length;
      const at = peers.indexOf(peer);
      const previous = peers[at - 1];
      order =
        previous &&
        containerPosition(story, previous, kind as "book" | "chapter") ===
          containerPosition(story, peer, kind as "book" | "chapter")
          ? (previous.order + peer.order) / 2
          : peer.order - 1;
    }
    const commands: StoryCommand[] = [];
    if (kind === "book") {
      if (!target.id) commands.push({ type: "addBook", id, title });
      else if (title !== original?.title)
        commands.push({ type: "updateBook", id, title });
      commands.push({
        type: "moveBook",
        id,
        index,
        ...(order === undefined ? {} : { order }),
      });
    } else if (kind === "chapter") {
      if (!target.id)
        commands.push({ type: "addChapter", id, title, bookId: book || null });
      else if (title !== original?.title)
        commands.push({ type: "updateChapter", id, title });
      commands.push({
        type: "moveChapter",
        id,
        bookId: book || null,
        index,
        ...(order === undefined ? {} : { order }),
      });
    } else {
      if (!target.id)
        commands.push({ type: "addScene", id, title, summary: "" });
      else if (title !== original?.title)
        commands.push({ type: "updateScene", id, title });
      commands.push({
        type: "moveScene",
        id,
        index,
        bookId: book || null,
        chapterId: chapter || null,
      });
    }
    const saved = await bible.edits.track(
      executeStoryCommands(
        recordedAs(bible.storage, { who: "writer", label: "planScene" }),
        commands,
      ),
    );
    if (saved.isErr()) {
      draft.settle(
        saved.error.kind === "read_only"
          ? "This tab is read-only."
          : "message" in saved.error
            ? saved.error.message
            : "The plan could not be saved. Try again.",
      );
    } else {
      draft.settle(null);
      const current = sidebar.get().planTarget;
      if (current?.kind === target.kind && current.id === target.id) onClose();
    }
  };
  return (
    <form
      className="manuscript-plan"
      aria-label={target.id ? `Edit ${kind}` : "New manuscript plan"}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !pending &&
          !e.defaultPrevented &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <fieldset disabled={pending}>
        <legend>{target.id ? `Edit ${kind}` : "Plan the manuscript"}</legend>
        {!target.id && (
          <label>
            Kind
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as PlanTarget["kind"]);
                setBook("");
                setChapter("");
                setBefore("end");
              }}
            >
              <option value="book">Book</option>
              <option value="chapter">Chapter</option>
              <option value="scene">Planned scene</option>
            </select>
          </label>
        )}
        <label>
          Title
          <input
            value={title}
            onChange={(e) => {
              draft.type(original?.title ?? "", e.target.value);
            }}
          />
        </label>
        {kind !== "book" && (
          <label>
            Book
            <select
              value={book}
              onChange={(e) => {
                setBook(e.target.value);
                setChapter("");
                setBefore("end");
              }}
            >
              {book && !story.books.some((b) => b.id === book) && (
                <option value={book}>Unavailable book</option>
              )}
              <option value="">No book</option>
              {containersInOrder(story, "book").map((b, i) => (
                <option key={b.id} value={b.id}>
                  {b.title || "Untitled book"} · {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === "scene" && (
          <label>
            Chapter
            <select
              value={chapter}
              onChange={(e) => {
                setChapter(e.target.value);
                setBefore("end");
              }}
            >
              {chapter &&
                !story.chapters.some(
                  (c) => c.id === chapter && (c.bookId ?? "") === book,
                ) && <option value={chapter}>Unavailable chapter</option>}
              <option value="">No chapter</option>
              {containersInOrder(story, "chapter", book || undefined).map(
                (c, i) => (
                  <option key={c.id} value={c.id}>
                    {c.title || "Untitled chapter"} · {i + 1}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        <label>
          Place
          <select value={before} onChange={(e) => setBefore(e.target.value)}>
            {target.id && <option value="keep">Keep this position</option>}
            <option value="end">
              At the end
              {kind === "scene" && chapter
                ? " of the chapter"
                : book
                  ? " of the book"
                  : " of the manuscript"}
            </option>
            {peers.map((c, i) => (
              <option key={`c:${c.id}`} value={`c:${c.id}`}>
                Before {c.title || `Untitled ${kind}`} (empty · {i + 1})
              </option>
            ))}
            {rest.map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                Before {s.title || "Untitled scene"} (reading position{" "}
                {story.scenes.indexOf(s) + 1})
              </option>
            ))}
          </select>
        </label>
        {problem && <p role="alert">{problem}</p>}
        <div className="manuscript-plan-actions">
          <button type="submit">{pending ? "Saving…" : "Save plan"}</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
