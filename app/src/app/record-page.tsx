/**
 * A record's page: a scene, an event, a motivation, a fact, a question. Its
 * name, what the writer says about it, its settings as names and values, then
 * every other record it touches.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { countSeries, seriesTexts } from "~/story/counts";
import { formatRef } from "~/story/refs";
import {
  type Actor,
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
import { useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import { CountValueForm, Gaps, RecordText, TextForm } from "./inspector-edits";
import {
  questionStatus,
  recordTouches,
  scenePosition,
  type TouchList,
  worldPosition,
} from "./inspector-model";
import {
  actor,
  articleKindLabel,
  capital,
  Dotted,
  drive,
  event,
  KIND_GROUPS,
  quoted,
  RecordRef,
  sameRef,
  TimeValue,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
import { RELATION_WORDS, TURN_WORDS } from "./planning-cast";
import { Candidates, Superseded, useCandidate } from "./planning-questions";
import { SceneCheck } from "./scene-check";
import { linkWords } from "./story-words";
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
  const name = refLabel(story, subject);
  const kind = articleKindLabel(story, subject);
  const number =
    subject.kind === "scene" ? sceneNumbers.get(subject.id)?.position : null;
  const inferred =
    subject.kind === "event" &&
    worldPosition(story, subject.id)?.authority.level === "inferred";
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
          {inferred && <span>inferred</span>}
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
          <Touches title="Touches" list={rest(touches.touches)} />
          <Touches title="Touched by" list={rest(touches.touchedBy)} />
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

/** The same for what was written in a record's own fields. */
function UnfinishedTexts({ subject }: { subject: Ref }) {
  const { records } = useServices();
  useStore(records.pending);
  const left = records.unfinished(subject);
  if (left.length === 0) return null;
  return (
    <div className="page-sheet unfinished-summary">
      {left.map(({ field, label, draft }) => (
        <div key={field}>
          <p className="page-meta">
            {label}, not saved. Copy what you want to keep.
          </p>
          <p className="record-text">{draft.state.get().text}</p>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={draft.discard}
          >
            Discard
          </button>
        </div>
      ))}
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
    case "event":
      return (label) => ({ type: "describeEvent", id, label });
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

/** The scene page's one main action. Opening a plan never creates prose. */
function OpenProse({ sceneId }: { sceneId: string }) {
  const { manuscript, workspace } = useServices();
  const navigate = useNavigate();
  const { story } = useInspector();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const documentId = story.scenes.find((s) => s.id === sceneId)?.documentId;
  if (workspace.readOnly)
    return documentId === undefined ? null : (
      <Link
        to="/doc/$documentId"
        params={{ documentId }}
        className="button button-primary"
      >
        Open prose
      </Link>
    );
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

/** The records it touches, one direction, by kind: a name, and how. */
function Touches({ title, list }: { title: string; list: TouchList }) {
  if (list.length === 0) return null;
  const id = `touches-${title.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <section className="touch-section" aria-labelledby={id}>
      <h2 id={id} className="section-title">
        {title}
      </h2>
      <dl className="properties">
        {list.map(({ kind, touches }) => (
          <div key={kind} className="touch-group">
            <dt>{KIND_GROUPS[kind]}</dt>
            <dd>
              <ul className="touch-list">
                {touches.map((t) => (
                  <li key={formatRef(t.ref)}>
                    <RecordRef subject={t.ref} />
                    <span className="row-note">
                      {t.how.map(linkWords).join("; ")}
                    </span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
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

/** The actor whose eyes a scene is told through, chosen from the cast. */
function Viewpoint({ scene }: { scene: string }) {
  const { story } = useInspector();
  const { writable, pending, edit } = useBibleEdits();
  const viewpoint = story.scenes.find((x) => x.id === scene)?.viewpoint;
  if (!writable)
    return viewpoint === undefined ? (
      <span className="gap">Not set</span>
    ) : (
      <RecordRef subject={actor(viewpoint)} />
    );
  const name = quoted(story, { kind: "scene", id: scene });
  const people = story.actors.filter((a) => a.kind === "person");
  const groups = story.actors.filter((a) => a.kind !== "person");
  const option = (a: Actor) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  );
  return (
    <select
      className="property-select"
      aria-label={`Viewpoint of ${name}`}
      value={viewpoint ?? ""}
      disabled={pending}
      onChange={(e) => {
        const chosen = e.target.value === "" ? null : e.target.value;
        void edit(
          { type: "setSceneViewpoint", id: scene, actor: chosen },
          chosen === null
            ? `Cleared the viewpoint of ${name}.`
            : `Told ${name} through ${quoted(story, actor(chosen))}.`,
        );
      }}
    >
      <option value="">Not set</option>
      {people.length > 0 && (
        <optgroup label="People">{people.map(option)}</optgroup>
      )}
      {groups.length > 0 && (
        <optgroup label="Organizations">{groups.map(option)}</optgroup>
      )}
    </select>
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
    case "event": {
      const e = story.timeline.events.find((x) => x.id === id);
      if (!e) return { fields: [] };
      const position = worldPosition(story, e.id);
      return {
        lede: {
          field: "summary",
          label: "Summary",
          placeholder: "Add a summary",
          value: e.summary,
          command: (summary) => ({ type: "describeEvent", id, summary }),
        },
        fields: [
          {
            label: "Story time",
            value: position ? <TimeValue position={position} /> : undated,
          },
          {
            label: "Depicted in",
            refs: story.scenes
              .filter((s) => s.depicts.includes(e.id))
              .map((s) => ({ kind: "scene", id: s.id })),
          },
          {
            label: "Because of",
            refs: story.causes
              .filter((c) => c.effect === e.id)
              .map((c) => event(c.cause)),
          },
          {
            label: "Leads to",
            refs: story.causes
              .filter((c) => c.cause === e.id)
              .map((c) => event(c.effect)),
          },
          {
            label: "Told as",
            refs: story.versions
              .filter((v) => v.event === e.id)
              .map((v) => ({ kind: "version", id: v.id })),
          },
        ],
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
        lede: {
          field: "summary",
          label: "Summary",
          placeholder: "Add a summary",
          value: s.summary,
          command: (summary) => ({ type: "updateScene", id, summary }),
        },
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
