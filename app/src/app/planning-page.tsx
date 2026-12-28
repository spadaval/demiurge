/**
 * The frame of the World's planning pages (Scene order, Timeline, Etudes, Open
 * questions, Continuity, World rules): a title, one line of counts, the list with the
 * way to add to it at its end, and a drawing with a prompt while there is
 * nothing to list.
 */

import { Plus } from "lucide-react";
import { nanoid } from "platejs";
import type { ReactNode } from "react";
import type { StoryCommand } from "~/story/commands";
import { useBibleEdits } from "./bible-edit";
import { EmptySky } from "./empty-sky";
import { type OpenForm, useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import { TextForm } from "./inspector-edits";
import { type InspectorView, viewTitle } from "./inspector-model";

const pages = {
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
  etudes: {
    empty: "The arcs your world and your story go through.",
    action: "Add Etude",
  },
  contradictions: {
    empty: "Nothing in your world disagrees with itself.",
    action: "Add contradiction",
  },
  rules: {
    empty: "What has to hold in your world, checked against your story.",
    action: "Add rule",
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

const isWritten = (view: InspectorView): view is keyof typeof fields =>
  Object.hasOwn(fields, view);

export function PlanningPage({
  view,
  empty,
  meta,
  tools,
  adds = true,
  add,
  addForm,
  children,
  after,
}: {
  view: InspectorView;
  empty: boolean;
  /** The counts, under the title. */
  meta: ReactNode;
  /** How the list is shown, at the right of the title. */
  tools?: ReactNode;
  /** Whether a new one would show in the list as it is. */
  adds?: boolean;
  /** Its own way to add one, where a button and a form aren't it. */
  add?: (empty: boolean) => ReactNode;
  /** The form that adds one, where a line of text isn't enough. */
  addForm?: (form: OpenForm) => ReactNode;
  /** The list a new one joins, which ends with the way to add it. */
  children: ReactNode;
  /** What follows that list. */
  after?: ReactNode;
}) {
  const { writable, pending } = useBibleEdits();
  const { manuscript } = useServices();
  const creatingScene = useStore(manuscript.creation);
  const forms = useForms(`plan:${view}`);
  const adding = forms.open("add");
  const page = pages[view];
  const waiting = view === "reader-order" && creatingScene.pending;
  // A scene is made beside the scene it follows; only an empty manuscript
  // has nowhere else to start one.
  const canAdd = writable && adds && (empty || view !== "reader-order");
  const action = canAdd && !adding && (
    <button
      type="button"
      className={empty ? "button button-primary" : "add-row"}
      disabled={pending}
      aria-disabled={waiting || undefined}
      onClick={(event) => {
        if (view === "reader-order")
          void manuscript.createScene(undefined, event.currentTarget);
        else forms.show("add");
      }}
    >
      <Plus size={16} aria-hidden="true" />
      <span>{page.action}</span>
    </button>
  );
  const line = isWritten(view) && adding && (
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
  const form = adding && addForm ? addForm(adding) : line;
  const adder = add ? add(empty) : form || action;
  const title = <h1 className="page-title sheet-title">{viewTitle(view)}</h1>;
  if (empty)
    return (
      <div className="report-start">
        <EmptySky view={view} />
        {title}
        <p>{page.empty}</p>
        {adder}
      </div>
    );
  return (
    <>
      <header className="page-head report-head">
        {title}
        {tools}
        <p className="page-meta report-summary">{meta}</p>
      </header>
      {children}
      {adder}
      {after}
    </>
  );
}
