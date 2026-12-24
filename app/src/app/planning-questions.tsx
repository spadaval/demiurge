/** Open questions, with the answers in the running, and Contradictions. */

import { Check, Circle, Plus, RotateCcw, X } from "lucide-react";
import { nanoid } from "platejs";
import type { StoryCommand } from "~/story/commands";
import {
  type Candidate,
  isAnswered,
  type OpenQuestion,
  type Ref,
} from "~/story/story";
import { useBibleEdits } from "./bible-edit";
import { type OpenForm, useForms } from "./form-drafts";
import { TextForm } from "./inspector-edits";
import {
  contradictionKind,
  contradictionRefs,
  questionStatus,
} from "./inspector-model";
import {
  ActionRow,
  Dotted,
  plural,
  quoted,
  RecordRef,
  Refs,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { type MenuItem, menuItems, SEPARATOR } from "./menu";
import { PlanningPage } from "./planning-page";

export function QuestionsPage() {
  const { story } = useInspector();
  const questions = story.openQuestions;
  const statuses = questions.map((q) => questionStatus(story, q));
  const tally = (status: string) => {
    const n = statuses.filter((s) => s === status).length;
    return n > 0 ? `${n} ${status}` : null;
  };
  const leftOpen = questions.filter((q) => q.leftOpen !== undefined);
  const rest = questions.filter((q) => q.leftOpen === undefined);
  const list = (some: readonly OpenQuestion[]) => (
    <ol className="rows questions">
      {some.map((q) => (
        <Question key={q.id} question={q} />
      ))}
    </ol>
  );
  return (
    <PlanningPage
      view="questions"
      empty={questions.length === 0}
      meta={[tally("open"), tally("answered"), tally("left open")]
        .filter(Boolean)
        .join(" · ")}
      after={
        leftOpen.length > 0 && (
          <section aria-labelledby="questions-left-open">
            <h2 id="questions-left-open" className="section-title">
              Left open
            </h2>
            {list(leftOpen)}
          </section>
        )
      }
    >
      {rest.length > 0 && (
        <section aria-label="Questions">{list(rest)}</section>
      )}
    </PlanningPage>
  );
}

function Question({ question: q }: { question: OpenQuestion }) {
  const { story } = useInspector();
  const { writable, pending } = useBibleEdits();
  const menu = useRecordMenu();
  const forms = useForms(`question:${q.id}`);
  const adding = forms.open("answer");
  const subject: Ref = { kind: "openQuestion", id: q.id };
  const status = questionStatus(story, q);
  return (
    <li className="question">
      <ul className="record-rows">
        <ActionRow name={q.question} items={() => menu(subject, { at: "row" })}>
          <div className="row-body">
            <RecordRef subject={subject} className="row-link" />
            {q.leftOpen !== undefined && (
              <p className="row-line">{q.leftOpen}</p>
            )}
          </div>
          {status !== "open" && (
            <span className="row-note row-end">{status}</span>
          )}
        </ActionRow>
      </ul>
      <Candidates question={q} adding={adding} />
      {writable && !adding && (
        <button
          type="button"
          className="add-row"
          aria-label={`Add an answer to ${quoted(story, subject)}`}
          disabled={pending}
          onClick={() => forms.show("answer")}
        >
          <Plus size={16} aria-hidden="true" />
          Add an answer
        </button>
      )}
      <Superseded question={q} />
    </li>
  );
}

/** The answers in the running, and the form for another. */
export function Candidates({
  question: q,
  adding,
}: {
  question: OpenQuestion;
  /** The form for another, while it is open. */
  adding: OpenForm | null;
}) {
  if (q.candidates.length === 0 && !adding) return null;
  return (
    <ul className="candidates">
      {q.candidates.map((c) => (
        <CandidateRow key={c.id} question={q} candidate={c} />
      ))}
      {adding && (
        <li>
          <TextForm
            label={`Another answer to “${q.question}”`}
            placeholder="A possible answer"
            submit="Add"
            command={(answer) => ({
              type: "addCandidate",
              questionId: q.id,
              id: nanoid(10),
              answer,
              touches: [],
            })}
            done={(answer) => `Added “${answer}”.`}
            form={adding}
          />
        </li>
      )}
    </ul>
  );
}

/** The answers chosen once and since replaced, folded away. */
export function Superseded({ question: q }: { question: OpenQuestion }) {
  const superseded = q.superseded ?? [];
  if (superseded.length === 0) return null;
  return (
    <details className="superseded">
      <summary>{plural(superseded.length, "earlier answer")}</summary>
      <ul>
        {superseded.map((s) => (
          <li key={`${s.candidate}-${s.by ?? ""}`}>
            {s.answer}{" "}
            <span className="row-note">
              {s.by === undefined ? (
                "withdrawn"
              ) : (
                <>
                  replaced by{" "}
                  <RecordRef
                    subject={{ kind: "candidate", questionId: q.id, id: s.by }}
                  />
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

const standing = (q: OpenQuestion, c: Candidate) =>
  isAnswered(q) && q.answer === c.id
    ? "chosen"
    : c.rejected !== undefined
      ? "rejected"
      : "live";

/**
 * What can be done to a possible answer. Reopening a chosen one takes it back
 * (the question is open again, the answer kept as an earlier one); reopening
 * a rejected one puts it back in the running.
 */
export function useCandidate(q: OpenQuestion, c: Candidate) {
  const { story } = useInspector();
  const { writable, pending, edit } = useBibleEdits();
  const forms = useForms(`candidate:${q.id}/${c.id}`);
  const rejecting = forms.open("reject");
  const name = quoted(story, { kind: "candidate", questionId: q.id, id: c.id });
  const state = standing(q, c);
  const run = (command: StoryCommand, done: string) => () => {
    if (!pending) void edit(command, done);
  };
  const choose = run(
    { type: "answerOpenQuestion", id: q.id, candidateId: c.id },
    `Chose ${name}.`,
  );
  const reopen =
    state === "chosen"
      ? run(
          { type: "unanswerOpenQuestion", id: q.id },
          `Reopened ${quoted(story, { kind: "openQuestion", id: q.id })}; ${name} is kept as an earlier answer.`,
        )
      : run(
          {
            type: "rejectCandidate",
            questionId: q.id,
            id: c.id,
            reason: null,
          },
          `Put ${name} back in the running.`,
        );
  return {
    name,
    state,
    writable,
    pending,
    choose,
    items: (): readonly MenuItem[] =>
      menuItems(
        writable &&
          state === "live" && {
            label: "Rule out…",
            icon: X,
            run: () => forms.show("reject"),
          },
        writable &&
          state !== "live" && {
            label: "Reopen",
            icon: RotateCcw,
            run: reopen,
          },
      ),
    form: rejecting && (
      <TextForm
        label={`Why reject ${name}?`}
        placeholder="Why rule it out?"
        submit="Rule out"
        command={(reason) => ({
          type: "rejectCandidate",
          questionId: q.id,
          id: c.id,
          reason,
        })}
        done={(reason) => `Ruled out ${name}: ${reason}`}
        form={rejecting}
      />
    ),
  };
}

function CandidateRow({
  question: q,
  candidate: c,
}: {
  question: OpenQuestion;
  candidate: Candidate;
}) {
  const menu = useRecordMenu();
  const { name, state, writable, pending, choose, items, form } = useCandidate(
    q,
    c,
  );
  const subject: Ref = { kind: "candidate", questionId: q.id, id: c.id };
  return (
    <ActionRow
      name={c.answer}
      items={() =>
        menuItems(...items(), SEPARATOR, ...menu(subject, { at: "row" }))
      }
      className="record-row candidate"
      data-candidate={state}
    >
      {state === "live" && writable ? (
        <button
          type="button"
          className="candidate-mark"
          aria-label={`Choose ${name}`}
          title="Choose this answer"
          disabled={pending}
          onClick={choose}
        >
          <Circle size={16} aria-hidden="true" />
          <Check size={16} aria-hidden="true" />
        </button>
      ) : (
        <span className="candidate-mark">
          {state === "chosen" ? (
            <Check size={16} aria-hidden="true" />
          ) : state === "rejected" ? (
            <X size={16} aria-hidden="true" />
          ) : (
            <Circle size={16} aria-hidden="true" />
          )}
          {state !== "live" && (
            <span className="visually-hidden">
              {state === "chosen" ? "Chosen: " : "Ruled out: "}
            </span>
          )}
        </span>
      )}
      <div className="row-body">
        <RecordRef subject={subject} className="row-link" />
        {c.rejected !== undefined && <p className="row-line">{c.rejected}</p>}
        {form}
      </div>
    </ActionRow>
  );
}

export function ContradictionsPage() {
  const { story, contradictions } = useInspector();
  return (
    <PlanningPage
      view="contradictions"
      empty={contradictions.length === 0}
      meta={plural(contradictions.length, "contradiction")}
    >
      <ol className="rows contradictions">
        {contradictions.map((c) => {
          const refs = contradictionRefs(story, c);
          return (
            <li key={c.message} className="record-row">
              <div className="row-body">
                {c.source === "openQuestion" ? (
                  <RecordRef subject={c.ref} className="row-link" />
                ) : (
                  <p>{c.message}</p>
                )}
                <p className="row-line">
                  <Dotted
                    items={[
                      contradictionKind(c),
                      c.source !== "openQuestion" && refs.length > 0 && (
                        <Refs refs={refs} />
                      ),
                    ]}
                  />
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </PlanningPage>
  );
}
