/**
 * The frame of the World's planning pages (Scene order, Timeline, Cast, Open
 * questions, Contradictions): a title, one line of counts, the list with the
 * way to add to it at its end, and a drawing with a prompt while there is
 * nothing to list.
 */

import { Plus } from "lucide-react";
import { nanoid } from "platejs";
import type { ReactNode } from "react";
import type { StoryCommand } from "~/story/commands";
import { ArticleCreationProblem } from "./article-create";
import { useBibleEdits } from "./bible-edit";
import { EmptySky } from "./empty-sky";
import { useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import { TextForm } from "./inspector-edits";
import { type InspectorView, viewTitle } from "./inspector-model";

const pages = {
  cast: {
    empty: "Everyone who shapes the story, and what each of them wants.",
    action: "Add person",
  },
  timeline: {
    empty: "What happened and when, before the first page and after it.",
    action: "Add event",
  },
  "reader-order": {
    empty: "Every scene, in the order it is read. Write the first one.",
    action: "New scene",
  },
  questions: {
    empty: "What you haven’t decided yet, kept until you have.",
    action: "Add question",
  },
  contradictions: {
    empty: "Nothing in your world disagrees with itself.",
    action: "Add contradiction",
  },
} satisfies Record<InspectorView, { empty: string; action: string }>;

const fields = {
  timeline: { label: "Event name", placeholder: "What happens" },
  questions: { label: "Question", placeholder: "What is undecided" },
  contradictions: {
    label: "What conflicts?",
    placeholder: "What disagrees with what",
  },
};

export function PlanningPage({
  view,
  empty,
  meta,
  tools,
  children,
  after,
}: {
  view: InspectorView;
  empty: boolean;
  /** The counts, under the title. */
  meta: ReactNode;
  /** How the list is shown, at the right of the title. */
  tools?: ReactNode;
  /** The list a new one joins, which ends with the way to add it. */
  children: ReactNode;
  /** What follows that list. */
  after?: ReactNode;
}) {
  const { writable, pending } = useBibleEdits();
  const { articles, manuscript } = useServices();
  const creating = useStore(articles.creation);
  const creatingScene = useStore(manuscript.creation);
  const forms = useForms(`plan:${view}`);
  const adding = forms.open("add");
  const page = pages[view];
  const waiting =
    (view === "cast" && creating.pending) ||
    (view === "reader-order" && creatingScene.pending);
  // A scene is made beside the scene it follows; only an empty manuscript
  // has nowhere else to start one.
  const action = writable && !adding && (empty || view !== "reader-order") && (
    <button
      type="button"
      className={empty ? "button button-primary" : "add-row"}
      disabled={pending}
      aria-disabled={waiting || undefined}
      onClick={(event) => {
        if (view === "cast") void articles.create({ kind: "person" });
        else if (view === "reader-order")
          void manuscript.createScene(undefined, event.currentTarget);
        else forms.show("add");
      }}
    >
      <Plus size={16} aria-hidden="true" />
      <span>{page.action}</span>
    </button>
  );
  const form = adding && view !== "cast" && view !== "reader-order" && (
    <TextForm
      {...fields[view]}
      name={page.action}
      submit="Add"
      command={(text): StoryCommand =>
        view === "timeline"
          ? { type: "addEvent", id: nanoid(10), label: text, summary: "" }
          : {
              type: "addOpenQuestion",
              id: nanoid(10),
              question: text,
              about: [],
              conflict: view === "contradictions",
            }
      }
      done={(text) => `Added “${text}”.`}
      form={adding}
    />
  );
  const title = <h1 className="page-title sheet-title">{viewTitle(view)}</h1>;
  if (empty)
    return (
      <div className="report-start">
        <EmptySky view={view} />
        {title}
        <p>{page.empty}</p>
        {view === "cast" && <ArticleCreationProblem />}
        {form || action}
      </div>
    );
  return (
    <>
      <header className="page-head report-head">
        {title}
        {tools}
        <p className="page-meta report-summary">{meta}</p>
      </header>
      {view === "cast" && <ArticleCreationProblem />}
      {children}
      {form || action}
      {after}
    </>
  );
}
