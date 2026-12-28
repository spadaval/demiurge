/**
 * A record's page: a scene, a motivation, a fact, a question. Its name, what
 * the writer says about it, its settings as names and values, then every other
 * record linked with it. An event's is `./event-editor.tsx`.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { countSeries, seriesTexts } from "~/story/counts";
import { formatRef } from "~/story/refs";
import {
  beatNamed,
  isAnswered,
  type Ref,
  refExists,
  type Story,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import { inTrash } from "~/story/trash";
import { RecordTalk } from "./anchored-talk";
import { ArticleSummary, isArticleSubject } from "./article";
import { useBibleEdits } from "./bible-edit";
import { describeCommandError } from "./environment";
import { EventPage } from "./event-editor";
import { useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import {
  CountValueForm,
  Gaps,
  RecordText,
  TextForm,
  UnfinishedTexts,
} from "./inspector-edits";
import {
  questionStatus,
  recordTouches,
  scenePosition,
  type TouchList,
} from "./inspector-model";
import {
  actor,
  articleKindLabel,
  capital,
  Dotted,
  drive,
  event,
  quoted,
  RecordRef,
  sameRef,
  TimeValue,
  Touches,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
import { RELATION_WORDS, TURN_WORDS } from "./motivations";
import { Candidates, Superseded, useCandidate } from "./planning-questions";
import { SceneCheck } from "./scene-check";
import { summaryOf, Viewpoint } from "./scene-details";
import { WritingCount } from "./writing-count";

/** A page with nothing to show but where its record went. */
export function NoticePage({
  title,
  kind,
  children,
}: {
  title: string;
  kind?: string;
  children: ReactNode;
}) {
  return (
    <div className="page-sheet">
      <header className="page-head inspector-head">
        <h1 className="page-title sheet-title">{title}</h1>
        {kind && <p className="page-meta inspector-kind">{kind}</p>}
        <p className="record-notice">{children}</p>
      </header>
    </div>
  );
}

export function RecordPage({ subject }: { subject: Ref }) {
  const { story, sceneNumbers } = useInspector();
  const { writable } = useBibleEdits();
  const { workspace } = useServices();
  const documents = useStore(workspace.documents);
  const menu = useRecordMenu();
  const forms = useForms(`record:${formatRef(subject)}`);
  const renaming = forms.open("rename");
  if (
    (subject.kind === "scene" || isArticleSubject(subject)) &&
    inTrash(story, subject)
  ) {
    // A stale link: say where it went, without showing what it holds.
    const what = subject.kind === "scene" ? "scene" : "article";
    return (
      <>
        <NoticePage title="In Trash" kind={capital(what)}>
          This {what} is in Trash, with its prose and links.{" "}
          <Link to="/trash" className="ref">
            Open Trash
          </Link>
        </NoticePage>
        {isArticleSubject(subject) && <UnfinishedSummary subject={subject} />}
        <UnfinishedTexts subject={subject} />
      </>
    );
  }
  if (!refExists(story, subject)) {
    return (
      <>
        <NoticePage
          title="Removed record"
          kind={articleKindLabel(story, subject)}
        >
          It is no longer in this world.
        </NoticePage>
        {isArticleSubject(subject) && <UnfinishedSummary subject={subject} />}
        <UnfinishedTexts subject={subject} />
      </>
    );
  }
  if (subject.kind === "event") return <EventPage id={subject.id} />;
  const name = refLabel(story, subject);
  const kind = articleKindLabel(story, subject);
  const number =
    subject.kind === "scene" ? sceneNumbers.get(subject.id)?.position : null;
  const rewrite = writable ? nameCommand(subject) : null;
  const scene =
    subject.kind === "scene"
      ? story.scenes.find((s) => s.id === subject.id)
      : undefined;
  const lost =
    scene?.documentId !== undefined &&
    !documents.some((d) => d.id === scene.documentId);
  const question =
    subject.kind === "openQuestion"
      ? story.openQuestions.find((q) => q.id === subject.id)
      : undefined;
  const count =
    subject.kind === "count"
      ? story.counts.find((c) => c.id === subject.id)
      : undefined;
  const { lede, fields, named: also = [] } = recordParts(story, subject);
  const shown = fields.filter((f) => f.value !== undefined || f.refs?.length);
  const touches = recordTouches(story, subject);
  // Said once: what the fields above already name isn't listed again.
  const named = [...fields.flatMap((f) => f.refs ?? []), ...also];
  const rest = (list: TouchList): TouchList =>
    list
      .map(({ kind, touches }) => ({
        kind,
        touches: touches.filter((t) => !named.some((n) => sameRef(n, t.ref))),
      }))
      .filter(({ touches }) => touches.length > 0);
  return (
    <div className="page-sheet record">
      <header className="page-head inspector-head">
        {renaming && rewrite ? (
          <TextForm
            label={`Edit ${quoted(story, subject)}`}
            placeholder={kind}
            submit="Save"
            initial={name}
            command={rewrite}
            done={(text) => `Saved “${text}”.`}
            form={renaming}
          />
        ) : (
          <>
            <h1
              className="page-title sheet-title"
              data-sentence={SENTENCES.has(subject.kind) || undefined}
            >
              {name}
            </h1>
            {scene && <OpenProse key={scene.id} sceneId={scene.id} />}
            {writable && (
              <MenuButton
                label={`More actions for ${name}`}
                items={() =>
                  menuItems(
                    question && {
                      label: "Add an answer",
                      icon: Plus,
                      run: () => forms.show("answer"),
                    },
                    SEPARATOR,
                    ...menu(subject, {
                      at: "page",
                      ...(rewrite
                        ? { rename: () => forms.show("rename") }
                        : {}),
                    }),
                  )
                }
              />
            )}
          </>
        )}
        <div className="page-meta document-meta">
          <span>
            <span className="inspector-kind">{kind}</span>
            {number ? ` ${number}` : ""}
          </span>
          {lost && <span>its prose document was removed</span>}
          {scene && (
            <WritingCount
              key={`count:${scene.id}`}
              scope={{ kind: "scene", id: scene.id }}
            />
          )}
        </div>
      </header>
      {lede && (
        <RecordText
          key={formatRef(subject)}
          subject={subject}
          {...lede}
          className="record-lede"
        />
      )}
      <div className="record-fields">
        {shown.length > 0 && (
          <dl className="properties">
            {shown.map((field) => (
              <div key={field.label} className="record-field">
                <dt>{field.label}</dt>
                <dd>
                  {field.value}
                  {field.refs?.map((ref) => (
                    <span key={formatRef(ref)} className="property-ref">
                      <RecordRef subject={ref} />
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {subject.kind === "candidate" && (
          <CandidateActions key={formatRef(subject)} subject={subject} />
        )}
        {question && (
          <>
            <Candidates question={question} adding={forms.open("answer")} />
            <Superseded question={question} />
          </>
        )}
        {writable && count && (
          <CountValueForm
            key={count.id}
            count={count}
            form={forms.standing("count")}
          />
        )}
      </div>
      {touches && (
        <>
          <Touches title="Linked to" list={rest(touches.touches)} />
          <Touches title="Linked from" list={rest(touches.touchedBy)} />
        </>
      )}
      {/* Keyed, so a reason half written doesn't carry to the next record. */}
      <Gaps key={`gaps:${formatRef(subject)}`} subject={subject} />
      {scene && (
        <div className="record-checks">
          <SceneCheck key={`check:${scene.id}`} sceneId={scene.id} />
        </div>
      )}
      <RecordTalk subject={subject} />
    </div>
  );
}

/** Words typed for an article that has since gone, until they are settled. */
function UnfinishedSummary({
  subject,
}: {
  subject: Parameters<typeof ArticleSummary>[0]["subject"];
}) {
  return (
    <div className="page-sheet unfinished-summary">
      <ArticleSummary subject={subject} />
    </div>
  );
}

/** Kinds whose name is a sentence, set smaller than a name. */
const SENTENCES: ReadonlySet<Ref["kind"]> = new Set([
  "fact",
  "knowledge",
  "candidate",
  "version",
  "openQuestion",
  "readerQuestion",
]);

/** The command that rewrites a record's name, where a click can. */
function nameCommand(ref: Ref): ((text: string) => StoryCommand) | null {
  const { id } = ref;
  switch (ref.kind) {
    case "scene":
      return (title) => ({ type: "updateScene", id, title });
    case "drive":
      return (want) => ({ type: "updateDrive", id, want });
    case "fact":
      return (text) => ({ type: "updateFact", id, text });
    case "openQuestion":
      return (question) => ({ type: "updateOpenQuestion", id, question });
    case "readerQuestion":
      return (question) => ({ type: "updateReaderQuestion", id, question });
    case "candidate":
      return (answer) => ({
        type: "updateCandidate",
        questionId: ref.questionId,
        id,
        answer,
      });
    case "version":
      return (text) => ({ type: "updateVersion", id, text });
    case "count":
      return (label) => ({ type: "updateCount", id, label });
    default:
      return null;
  }
}

/**
 * The scene page's one main action. A scene is here while it has no text, or
 * when its text is gone. Only pressing this makes it any.
 */
function OpenProse({ sceneId }: { sceneId: string }) {
  const { manuscript, workspace } = useServices();
  const navigate = useNavigate();
  const { story } = useInspector();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const documentId = story.scenes.find((s) => s.id === sceneId)?.documentId;
  if (workspace.readOnly) return null;
  return (
    <>
      <button
        type="button"
        className="button button-primary"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setProblem("");
          const opened = await manuscript.startProse(sceneId);
          setPending(false);
          if (opened.isErr()) setProblem(describeCommandError(opened.error));
          else
            await navigate({
              to: "/doc/$documentId",
              params: { documentId: opened.value.documentId },
            });
        }}
      >
        {pending
          ? "Opening…"
          : documentId !== undefined
            ? "Open prose"
            : "Start writing"}
      </button>
      {problem && (
        <p className="record-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function CandidateActions({
  subject,
}: {
  subject: Extract<Ref, { kind: "candidate" }>;
}) {
  const { story } = useInspector();
  const question = story.openQuestions.find((q) => q.id === subject.questionId);
  const candidate = question?.candidates.find((c) => c.id === subject.id);
  return question && candidate ? (
    <CandidateButtons question={question} candidate={candidate} />
  ) : null;
}

function CandidateButtons({
  question,
  candidate,
}: {
  question: Parameters<typeof useCandidate>[0];
  candidate: Parameters<typeof useCandidate>[1];
}) {
  const { name, state, writable, pending, choose, items, form } = useCandidate(
    question,
    candidate,
  );
  if (!writable) return null;
  if (form) return form;
  return (
    <div className="actions">
      {state === "live" && (
        <button
          type="button"
          className="button button-primary"
          aria-label={`Choose ${name}`}
          disabled={pending}
          onClick={choose}
        >
          Choose
        </button>
      )}
      {items().map(
        (item) =>
          "run" in item && (
            <button
              key={item.label}
              type="button"
              className="button button-ghost"
              disabled={pending}
              onClick={item.run}
            >
              {item.label}
            </button>
          ),
      )}
    </div>
  );
}

// ── What each kind holds ─────────────────────────────────────────────────

/** A field with neither a value nor refs has nothing to say and isn't shown. */
type Field = {
  readonly label: string;
  readonly value?: ReactNode;
  /** Records it names, which the page then doesn't list again. */
  readonly refs?: readonly Ref[];
};

type Text = Omit<Parameters<typeof RecordText>[0], "subject" | "className">;

type Parts = {
  readonly lede?: Text;
  readonly fields: readonly Field[];
  /** Records the page names some other way, so doesn't list again either. */
  readonly named?: readonly Ref[];
};

const words = (value: string): ReactNode =>
  value.trim() === "" ? undefined : value;

/** A record's own text and fields. Articles have a page of their own. */
function recordParts(story: Story, ref: Ref): Parts {
  const { id } = ref;
  const undated = <span className="gap">Not placed</span>;
  switch (ref.kind) {
    case "actor":
    case "object":
    case "entity":
    // An event has its own too (`./event-editor.tsx`).
    case "event":
      return { fields: [] };
    case "drive": {
      const d = story.drives.find((x) => x.id === id);
      if (!d) return { fields: [] };
      const text = (
        field: "stakes" | "method",
        label: string,
        placeholder: string,
      ) => (
        <RecordText
          key={`${id}/${field}`}
          subject={ref}
          field={field}
          label={label}
          placeholder={placeholder}
          value={d[field]}
          command={(value) => ({ type: "updateDrive", id, [field]: value })}
        />
      );
      return {
        fields: [
          {
            label: "Whose",
            ...(d.actorId === null
              ? { value: <span className="gap">Nobody’s yet</span> }
              : { refs: [actor(d.actorId)] }),
          },
          { label: "Stakes", value: text("stakes", "Stakes", "What it costs") },
          { label: "Method", value: text("method", "Method", "How they try") },
          { label: "Began with", refs: d.origins.map(event) },
          ...(["opposes", "allies", "competes"] as const).map((type) => ({
            label: capital(RELATION_WORDS[type]),
            refs: d.relations
              .filter((r) => r.type === type)
              .map((r) => drive(r.to)),
          })),
          ...d.turns.map((t, i) => ({
            label: d.turns.length > 1 ? `Turn ${i + 1}` : "Turn",
            value: (
              <Dotted
                items={[
                  <>
                    {TURN_WORDS[t.how]}
                    {t.into !== undefined && (
                      <>
                        {" "}
                        <RecordRef subject={drive(t.into)} />
                      </>
                    )}
                    {t.at !== undefined && (
                      <>
                        {" "}
                        at <RecordRef subject={event(t.at)} />
                      </>
                    )}
                  </>,
                  t.note.trim() !== "" && t.note,
                ]}
              />
            ),
          })),
        ],
        named: d.turns.flatMap((t) => [
          ...(t.into === undefined ? [] : [drive(t.into)]),
          ...(t.at === undefined ? [] : [event(t.at)]),
        ]),
      };
    }
    case "scene": {
      const s = story.scenes.find((x) => x.id === id);
      if (!s) return { fields: [] };
      const position = scenePosition(story, s);
      const book = story.books.find((b) => b.id === s.bookId);
      const chapter = story.chapters.find((c) => c.id === s.chapterId);
      const place = [
        s.bookId !== undefined &&
          (book ? book.title.trim() || "Untitled book" : "Book unavailable"),
        s.chapterId !== undefined &&
          (chapter
            ? chapter.title.trim() || "Untitled chapter"
            : "Chapter unavailable"),
      ].filter(Boolean);
      return {
        lede: summaryOf(s),
        fields: [
          {
            label: "Book and chapter",
            value:
              place.length > 0 ? (
                place.join(" › ")
              ) : (
                <span className="gap">None</span>
              ),
          },
          {
            label: "Story time",
            value: position ? <TimeValue position={position} /> : undated,
          },
          { label: "Viewpoint", value: <Viewpoint scene={s.id} /> },
        ],
      };
    }
    case "fact":
      return {
        fields: [
          {
            label: "About",
            refs: story.facts.find((x) => x.id === id)?.about ?? [],
          },
        ],
      };
    case "readerQuestion": {
      const q = story.readerQuestions.find((x) => x.id === id);
      const at = (scene: string | undefined, none: string) =>
        scene === undefined
          ? { value: <span className="gap">{none}</span> }
          : { refs: [{ kind: "scene", id: scene } as const] };
      return {
        fields: [
          { label: "Asked in", ...at(q?.opensAt, "Never asked") },
          { label: "Answered in", ...at(q?.answeredAt, "Not answered") },
        ],
      };
    }
    case "openQuestion": {
      const q = story.openQuestions.find((x) => x.id === id);
      if (!q) return { fields: [] };
      return {
        fields: [
          {
            label: "Status",
            value: capital(
              q.leftOpen === undefined
                ? questionStatus(story, q)
                : `left open: ${q.leftOpen}`,
            ),
          },
          { label: "About", refs: q.about },
        ],
        named: q.candidates.map((c) => ({
          kind: "candidate",
          questionId: q.id,
          id: c.id,
        })),
      };
    }
    case "candidate": {
      const q = story.openQuestions.find((x) => x.id === ref.questionId);
      const c = q?.candidates.find((x) => x.id === id);
      if (!q || !c) return { fields: [] };
      return {
        fields: [
          { label: "Answers", refs: [{ kind: "openQuestion", id: q.id }] },
          {
            label: "Status",
            value:
              isAnswered(q) && q.answer === c.id
                ? "Chosen"
                : c.rejected !== undefined
                  ? `Ruled out: ${c.rejected}`
                  : "In the running",
          },
          { label: "Would change", refs: c.touches },
        ],
      };
    }
    case "rule": {
      const rule = story.rules.find((x) => x.id === id);
      if (!rule) return { fields: [] };
      return {
        fields: [
          { label: "What it says", value: words(rule.description) },
          { label: "Checked", value: rule.enabled ? "Yes" : "No" },
        ],
      };
    }
    case "beat": {
      const beat = beatNamed(story, ref);
      if (!beat) return { fields: [] };
      return {
        fields: [
          { label: "Scene", refs: [{ kind: "scene", id: ref.sceneId }] },
          { label: "What happens", value: words(beat.summary) },
          { label: "What it is for", value: words(beat.purpose) },
        ],
      };
    }
    case "version": {
      const v = story.versions.find((x) => x.id === id);
      if (!v) return { fields: [] };
      const e = story.timeline.events.find((x) => x.id === v.event);
      return {
        fields: [
          { label: "Told by", refs: v.by.map(actor) },
          { label: "About", refs: [event(v.event)] },
          { label: "What happened", value: e && words(e.summary) },
        ],
      };
    }
    case "knowledge": {
      const k = story.knowledge.find((x) => x.id === id);
      if (!k) return { fields: [] };
      return {
        fields: [
          { label: "Who", refs: [actor(k.actor)] },
          { label: k.how === "knows" ? "Knows" : "Believes", refs: [k.what] },
          {
            label: "Since",
            refs: k.since === undefined ? [] : [event(k.since)],
          },
          {
            label: "Until",
            refs: k.until === undefined ? [] : [event(k.until)],
          },
        ],
      };
    }
    case "count": {
      const c = story.counts.find((x) => x.id === id);
      if (!c) return { fields: [] };
      const series = countSeries(story, c);
      const texts = seriesTexts(c, series);
      return {
        lede: {
          field: "notes",
          label: "Notes",
          placeholder: "Add notes",
          value: c.notes,
          command: (notes) => ({ type: "updateCount", id, notes }),
        },
        fields: [
          {
            label: "Out of",
            value: c.total,
            refs: c.of === undefined ? [] : [{ kind: "count", id: c.of }],
          },
          {
            label: "Matters at",
            value:
              c.threshold === "more_than_half" ? "more than half" : c.threshold,
          },
          { label: "Only", value: c.direction },
          {
            label: "Values",
            value:
              series.length === 0 ? undefined : (
                <ul className="touch-list">
                  {series.map((step, i) => (
                    <li key={step.at}>
                      <span className="num">{texts[i]}</span>
                      <span className="row-note">
                        at <RecordRef subject={event(step.at)} />
                        {step.note.trim() !== "" && ` · ${step.note}`}
                      </span>
                    </li>
                  ))}
                </ul>
              ),
          },
        ],
        named: series.map((step) => event(step.at)),
      };
    }
  }
}
