/**
 * An actor, object or entity as a World article: a dossier that is read down
 * one column. Its name and summary, its text, its events era by era, then
 * what else the story holds about it. A slim bar over it says where in time
 * the page is being read (`./horizon-bar.tsx`).
 */

import { PenLine, Plus, Trash2, Unlink } from "lucide-react";
import { nanoid } from "platejs";
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StoryCommand } from "~/story/commands";
import { countSeries, seriesTexts } from "~/story/counts";
import { startingStates, tieSides } from "~/story/event-changes";
import { membershipsInStoryOrder } from "~/story/order";
import { entityBacklinks } from "~/story/queries";
import { formatRef } from "~/story/refs";
import { numberedScene } from "~/story/scene-numbers";
import { type Count, type Ref, refExists } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import { RecordTalk } from "./anchored-talk";
import {
  ArticleProse,
  type ArticleSubject,
  ArticleSummary,
  ArticleTitle,
  useArticleDocument,
  useArticleSession,
} from "./article";
import { articleRecord } from "./articles";
import { useBibleEdits } from "./bible-edit";
import { Citations } from "./citations";
import { type DossierEvent, dossierOf, type EraChapter } from "./dossier-model";
import { type Forms, useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import {
  HorizonBar,
  type HorizonMoment,
  type HorizonStop,
} from "./horizon-bar";
import { CountValueForm, Gaps, RecordText, TextForm } from "./inspector-edits";
import {
  ActionRow,
  actor,
  articleKindLabel,
  capital,
  Dotted,
  event,
  plural,
  quoted,
  RecordRef,
  SceneYear,
  sameRef,
  TurnSpan,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { AddMotivation, Motivation } from "./motivations";
import { AddRow } from "./object-row";
import { ChangeParts, Predicates } from "./predicates";
import { useMentions } from "./sources";
import {
  type ArticleLinkKind,
  availableLinkKinds,
  defaultLinkKind,
  linkArticleCommand,
  unlinkArticleCommands,
} from "./sources-model";
import { SCENE_ROLES } from "./story-words";
import { AddButton, Part } from "./tool-panel";
import { thingIcons } from "./view-icons";

/** The parts before and after the eras. */
const OVERVIEW: HorizonStop = { id: "overview", label: "Overview" };
const CONNECTIONS: HorizonStop = { id: "connections", label: "Connections" };

export function ArticlePage({ subject }: { subject: ArticleSubject }) {
  // Keyed, so nothing half written or unfolded carries to the next article.
  return <Dossier key={formatRef(subject)} subject={subject} />;
}

function Dossier({ subject }: { subject: ArticleSubject }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const menu = useRecordMenu();
  const forms = useForms(`article:${formatRef(subject)}`);
  const root = useRef<HTMLDivElement>(null);
  const { id, kind } = subject;
  const { chapters, span } = useMemo(
    () => dossierOf(story, { kind, id }),
    [story, kind, id],
  );
  const moments = useMemo(() => momentsOf(chapters), [chapters]);
  const stops =
    chapters.length === 0
      ? []
      : [
          OVERVIEW,
          ...chapters.map(({ id, title }) => ({ id, label: title })),
          CONNECTIONS,
        ];
  const name = refLabel(story, subject);
  const { scenes } = entityBacklinks(story, subject);
  const notes = useNotes(subject);
  return (
    <div className="dossier" ref={root}>
      <HorizonBar
        root={root}
        name={name}
        span={span}
        stops={stops}
        moments={moments}
      />
      <div className="page-sheet dossier-sheet">
        <section
          className="dossier-core"
          aria-label="Overview"
          data-horizon={OVERVIEW.id}
          tabIndex={-1}
        >
          <header className="inspector-head">
            <div className="page-head">
              <ArticleTitle subject={subject} />
              {writable && (
                <MenuButton
                  label={`More actions for ${name}`}
                  items={() => menu(subject, { at: "page" })}
                />
              )}
              <div className="page-meta dossier-meta">
                <span className="inspector-kind">
                  {articleKindLabel(story, subject)}
                </span>
                <Aliases subject={subject} forms={forms} />
                {scenes.length > 0 && (
                  <span>{plural(scenes.length, "scene")}</span>
                )}
              </div>
              <AliasForms subject={subject} forms={forms} />
            </div>
            <ArticleSummary subject={subject} />
          </header>
          {notes.isBody && <Notes subject={subject} />}
          {/* A reader has no use for the place to write. */}
          {(writable || !notes.isBody) && <ArticleProse subject={subject} />}
        </section>
        {chapters.map((chapter) => (
          <Chapter key={chapter.id} chapter={chapter} />
        ))}
        <div
          className="dossier-connections"
          data-horizon={CONNECTIONS.id}
          tabIndex={-1}
        >
          <Connections
            subject={subject}
            forms={forms}
            notes={notes}
            scenes={scenes}
          />
        </div>
      </div>
    </div>
  );
}

/** What the bar says of each event that has a date. */
function momentsOf(
  chapters: readonly EraChapter[],
): ReadonlyMap<string, HorizonMoment> {
  const all = new Map<string, HorizonMoment>();
  const add = ({ event: { id, label }, date, nested }: DossierEvent) => {
    if (date !== null) all.set(id, { date, label });
    nested.forEach(add);
  };
  for (const { events } of chapters) events.forEach(add);
  return all;
}

/**
 * Where the article's notes are. Until it has a text of its own they are what
 * there is to read, so they stand in the text's place. Once shown there they
 * stay while the page is open, or the first words of a text would send them
 * down the page and move the line being typed. Notes not saved yet count as
 * notes: a first one the storage refused has to be there to try again.
 */
function useNotes(subject: ArticleSubject) {
  const { story } = useInspector();
  const { records } = useServices();
  useStore(records.pending);
  const written = useArticleDocument(subject) !== undefined;
  const has = (articleRecord(story, subject)?.notes ?? "").trim() !== "";
  /** Asked for, where there were none, so they are wanted where they opened. */
  const [asked, setAsked] = useState(false);
  /** Typed in while the page is open. It outlasts the draft, so emptying the
   * field, or saving it, never takes it from under the writer. */
  const [drafted, setDrafted] = useState(false);
  const typed = drafted || records.isPending(subject, "notes");
  if (typed !== drafted) setDrafted(typed);
  const [isBody, setIsBody] = useState(false);
  const now = isBody || ((has || typed) && !written && !asked);
  if (now !== isBody) setIsBody(now);
  return {
    isBody: now,
    isBelow: !now && (has || typed || asked),
    asked,
    ask: () => setAsked(true),
  };
}

function Notes({
  subject,
  focused = false,
}: {
  subject: ArticleSubject;
  /** Opened to be written in. */
  focused?: boolean;
}) {
  const { story } = useInspector();
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) place.current?.querySelector("textarea")?.focus();
  }, [focused]);
  return (
    <div className="dossier-notes" ref={place}>
      <RecordText
        subject={subject}
        field="notes"
        label="Notes"
        placeholder="Add notes"
        value={articleRecord(story, subject)?.notes ?? ""}
        command={(text) => notesCommand(subject, text)}
      />
    </div>
  );
}

// ── Its story, era by era ────────────────────────────────────────────────

/** Whether the element has been scrolled to, once and for all. */
function useSeen<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (seen || !ref.current) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return [ref, seen];
}

function Chapter({ chapter }: { chapter: EraChapter }) {
  const id = useId();
  const [ref, seen] = useSeen<HTMLElement>();
  return (
    <section
      ref={ref}
      className="era-chapter"
      data-horizon={chapter.id}
      data-seen={seen || undefined}
      aria-labelledby={id}
      tabIndex={-1}
    >
      <header className="era-head">
        <h2 id={id} className="era-title">
          {chapter.title}
        </h2>
        {chapter.span !== null && (
          <span className="tabular time">{chapter.span}</span>
        )}
      </header>
      <ol className="rows era-events">
        {chapter.events.map((each) => (
          <EventRow key={each.event.id} item={each} />
        ))}
      </ol>
    </section>
  );
}

/** An event, and under it, unfolded in place, the events it is made of. */
function EventRow({
  item,
  around = null,
}: {
  item: DossierEvent;
  /** The date of the event it is shown in, which it needn't say again. */
  around?: string | null;
}) {
  const menu = useRecordMenu();
  const { story } = useInspector();
  const { id, summary } = item.event;
  const said = item.date !== null && item.date === around;
  const date = said ? item.moment : item.date;
  const moment = said ? null : item.moment;
  return (
    <ActionRow
      name={refLabel(story, event(id))}
      items={() => menu(event(id), { at: "row" })}
      className="record-row era-event"
      data-event={id}
    >
      {date !== null && <span className="era-date tabular time">{date}</span>}
      <div className="row-body">
        <RecordRef subject={event(id)} className="row-link" />
        {summary.trim() !== "" && <p className="era-note">{summary}</p>}
        <Predicates list={item.predicates} />
        {(moment !== null || item.role || item.within !== null) && (
          <p className="row-line">
            <Dotted
              items={[
                moment !== null && <span className="time">{moment}</span>,
                item.role ? capital(item.role) : null,
                item.within !== null && (
                  <>
                    part of <RecordRef subject={event(item.within)} />
                  </>
                ),
              ]}
            />
          </p>
        )}
        {item.nested.length > 0 && (
          <details className="fractal-zoom" open={item.opens}>
            <summary>{plural(item.nested.length, "nested event")}</summary>
            <ol className="fractal-children">
              {item.nested.map((child) => (
                <EventRow
                  key={child.event.id}
                  item={child}
                  around={item.date ?? around}
                />
              ))}
            </ol>
          </details>
        )}
      </div>
    </ActionRow>
  );
}

// ── What else the story holds about it ───────────────────────────────────

function Connections({
  subject,
  forms,
  notes,
  scenes,
}: {
  subject: ArticleSubject;
  /** The forms open here: a part's `+`, or a row by its ref. */
  forms: Forms;
  notes: ReturnType<typeof useNotes>;
  scenes: ReturnType<typeof entityBacklinks>["scenes"];
}) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const same = (ref: Ref) => sameRef(ref, subject);
  const person =
    subject.kind === "actor"
      ? story.actors.find((a) => a.id === subject.id)
      : undefined;
  const drives = person
    ? story.drives.filter((d) => d.actorId === person.id)
    : [];
  const memberships = person ? membershipsInStoryOrder(story) : [];
  const memberOf = memberships.filter((m) => m.member === subject.id);
  const members = memberships.filter((m) => m.group === subject.id);
  const ties = story.relationships.flatMap((tie) =>
    tieSides(tie).flatMap(({ subject: end, kind, other }, i) =>
      same(end) && refExists(story, other)
        ? [{ key: `${tie.id}/${i}`, tie, kind, other }]
        : [],
    ),
  );
  const start = startingStates(story, subject);
  const holds = person
    ? story.knowledge.filter((k) => k.actor === subject.id)
    : [];
  const knownTo = story.knowledge.filter((k) => same(k.what));
  const facts = story.facts.filter((f) => f.about.some(same));
  const questions = story.openQuestions.filter((q) => q.about.some(same));
  // A quantity is the article's when a fact states the two together.
  const counts = story.counts.filter((c) =>
    facts.some((f) => f.about.some((r) => r.kind === "count" && r.id === c.id)),
  );
  const name = quoted(story, subject);
  const newDrive = forms.open("drive");
  const newFact = forms.open("fact");
  const newScene = forms.open("scene");
  const plus = (part: string, label: string) =>
    writable ? { label, run: () => forms.show(part) } : undefined;
  const list = (rows: ReactNode) => (
    <ul className="rows record-rows">{rows}</ul>
  );
  // A part with nothing in it is only a way to add, so one row has them all.
  const missing = menuItems(
    person !== undefined &&
      drives.length === 0 && {
        label: "Motivation",
        icon: thingIcons.motivation,
        run: () => forms.show("drive"),
      },
    facts.length === 0 && {
      label: "Fact",
      icon: thingIcons.fact,
      run: () => forms.show("fact"),
    },
    scenes.length === 0 &&
      story.scenes.length > 0 && {
        label: "Scene it is in",
        icon: thingIcons.scene,
        run: () => forms.show("scene"),
      },
    !notes.isBody &&
      !notes.isBelow && {
        label: "Notes",
        icon: PenLine,
        run: notes.ask,
      },
  );
  return (
    <>
      {start.length > 0 && (
        <Part title="At the start">
          <Predicates list={start} />
        </Part>
      )}
      {ties.length > 0 && (
        <Part title="Relationships">
          {list(
            ties.map(({ key, tie, kind, other }) => (
              <li key={key} className="record-row">
                <div className="row-body">
                  <ChangeParts
                    parts={[
                      { kind: "verb", text: kind, tone: "neutral" },
                      { kind: "ref", ref: other },
                    ]}
                  />
                  <TurnSpan of={tie} words={["began", "ended"]} />
                  {tie.note.trim() !== "" && (
                    <p className="row-line">{tie.note}</p>
                  )}
                </div>
              </li>
            )),
          )}
        </Part>
      )}
      {person && (drives.length > 0 || newDrive) && (
        <Part title="Motivations" add={plus("drive", "Add motivation")}>
          {list(drives.map((d) => <Motivation key={d.id} drive={d} />))}
          {newDrive && <AddMotivation actor={person} form={newDrive} />}
        </Part>
      )}
      {memberOf.length > 0 && (
        <Part title="Belongs to">
          {list(
            memberOf.map((m) => (
              <Row key={m.id} subject={actor(m.group)}>
                <TurnSpan of={m} words={["joined", "left"]} />
              </Row>
            )),
          )}
        </Part>
      )}
      {members.length > 0 && (
        <Part title="Members">
          {list(
            members.map((m) => (
              <Row key={m.id} subject={actor(m.member)}>
                <TurnSpan of={m} words={["joined", "left"]} />
              </Row>
            )),
          )}
        </Part>
      )}
      {(facts.length > 0 || newFact) && (
        <Part title="Facts" add={plus("fact", "Add fact")}>
          {list(
            facts.map((f) => {
              const form = forms.open(`fact:${f.id}`);
              return form ? (
                <li key={f.id}>
                  <TextForm
                    label={`Rewrite the fact ${quoted(story, { kind: "fact", id: f.id })}`}
                    placeholder="What is true"
                    submit="Save"
                    initial={f.text}
                    command={(text) => ({ type: "updateFact", id: f.id, text })}
                    done={(text) => `Rewrote the fact: ${text}`}
                    form={form}
                  />
                </li>
              ) : (
                <Row
                  key={f.id}
                  subject={{ kind: "fact", id: f.id }}
                  items={[
                    {
                      label: "Edit",
                      icon: PenLine,
                      run: () => forms.show(`fact:${f.id}`),
                    },
                  ]}
                />
              );
            }),
          )}
          {newFact && (
            <TextForm
              label={`A new fact about ${name}`}
              placeholder="What is true"
              submit="Add"
              command={(text) => ({
                type: "addFact",
                id: `fact-${nanoid(8)}`,
                text,
                about: [subject],
              })}
              done={(text) => `Added a fact about ${name}: ${text}`}
              form={newFact}
            />
          )}
        </Part>
      )}
      {holds.length > 0 && (
        <Part title="Knows">
          {list(
            holds.map((k) => (
              <Row
                key={k.id}
                subject={k.what}
                record={{ kind: "knowledge", id: k.id }}
              >
                {k.how === "believes" && (
                  <span className="row-note">believes it</span>
                )}
              </Row>
            )),
          )}
        </Part>
      )}
      {knownTo.length > 0 && (
        <Part title="Known to">
          {list(
            knownTo.map((k) => (
              <Row
                key={k.id}
                subject={actor(k.actor)}
                record={{ kind: "knowledge", id: k.id }}
              >
                {k.how === "believes" && (
                  <span className="row-note">believes it</span>
                )}
              </Row>
            )),
          )}
        </Part>
      )}
      {counts.length > 0 && (
        <Part title="Quantities">
          {list(
            counts.map((c) => {
              const form = forms.open(`count:${c.id}`);
              return form ? (
                <li key={c.id}>
                  <CountValueForm count={c} form={form} opened />
                </li>
              ) : (
                <Row
                  key={c.id}
                  subject={{ kind: "count", id: c.id }}
                  items={[
                    {
                      label: "Set a value",
                      icon: PenLine,
                      run: () => forms.show(`count:${c.id}`),
                    },
                  ]}
                >
                  <LatestValue count={c} />
                </Row>
              );
            }),
          )}
        </Part>
      )}
      {questions.length > 0 && (
        <Part title="Open questions">
          {list(
            questions.map((q) => (
              <Row key={q.id} subject={{ kind: "openQuestion", id: q.id }} />
            )),
          )}
        </Part>
      )}
      {notes.isBelow && (
        <Part title="Notes">
          <Notes subject={subject} focused={notes.asked} />
        </Part>
      )}
      {(scenes.length > 0 || newScene) && (
        <InManuscript subject={subject} scenes={scenes} forms={forms} />
      )}
      <OfText subject={subject} />
      <Gaps subject={subject} frame={Part} />
      {writable && missing.length > 0 && (
        <AddRow
          place={refLabel(story, subject)}
          text="Add to the story"
          items={() => missing}
        />
      )}
      <RecordTalk subject={subject} />
    </>
  );
}

/** What its text names and what it cites, once there is any. */
function OfText({ subject }: { subject: ArticleSubject }) {
  const session = useArticleSession(subject);
  return (
    session && (
      <>
        <Mentions subject={subject} session={session} />
        <Citations session={session} frame={Part} whenAny />
      </>
    )
  );
}

function Mentions({
  subject,
  session,
}: {
  subject: ArticleSubject;
  session: DocumentSession;
}) {
  const { story } = useInspector();
  const own = formatRef(subject);
  const mentions = useMentions(
    session,
    story,
    useMemo(() => new Set([own]), [own]),
  );
  if (mentions.length === 0) return null;
  return (
    <Part title="Mentioned in the text">
      <ul className="rows record-rows">
        {mentions.map((item) => (
          <Row key={item.key} subject={item.ref}>
            {item.viaAlias && (
              <span className="row-note">as “{item.matchedName}”</span>
            )}
          </Row>
        ))}
      </ul>
    </Part>
  );
}

function notesCommand(
  { kind, id }: ArticleSubject,
  notes: string,
): StoryCommand {
  return {
    type:
      kind === "actor"
        ? "updateActor"
        : kind === "object"
          ? "updateObject"
          : "updateEntity",
    id,
    notes,
  };
}

/** A record beside the article: its name, its menu, and `items` before it. */
function Row({
  subject,
  record = subject,
  items = [],
  children,
}: {
  subject: Ref;
  /** The record the row's menu is about, where it isn't the one it names. */
  record?: Ref;
  items?: readonly MenuItem[];
  children?: ReactNode;
}) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const menu = useRecordMenu();
  return (
    <ActionRow
      name={refLabel(story, record)}
      items={() =>
        menuItems(
          ...(writable ? items : []),
          SEPARATOR,
          ...menu(record, { at: "row" }),
        )
      }
    >
      <div className="row-body">
        <RecordRef subject={subject} className="row-link" />
        {children}
      </div>
    </ActionRow>
  );
}

function LatestValue({ count: c }: { count: Count }) {
  const { story } = useInspector();
  const latest = seriesTexts(c, countSeries(story, c)).at(-1);
  return latest === undefined ? null : (
    <span className="row-note num">{latest}</span>
  );
}

/** The command that gives the article these other names. */
const aliasCommand = (
  subject: ArticleSubject,
  aliases: readonly string[],
): StoryCommand => ({
  type: "setArticleMetadata",
  ref: subject,
  aliases: aliases.length > 0 ? [...aliases] : null,
});

/** Its other names, in the line under its own. Each has a menu. */
function Aliases({
  subject,
  forms,
}: {
  subject: ArticleSubject;
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const aliases = articleRecord(story, subject)?.aliases ?? [];
  if (!writable)
    return aliases.length === 0 ? null : (
      <span>Also called {aliases.join(", ")}</span>
    );
  const add = (label: string, children?: ReactNode) => (
    <button
      type="button"
      className={children ? "text-action" : "icon-button alias-add"}
      aria-label={label}
      title={label}
      onClick={() => forms.show("alias")}
    >
      {children ?? <Plus size={16} aria-hidden="true" />}
    </button>
  );
  if (aliases.length === 0)
    return <span>{add("Add another name", "Add another name")}</span>;
  return (
    <span className="aliases">
      Also called{" "}
      {aliases.map((alias, i) => (
        <Fragment key={alias}>
          <Alias
            name={alias}
            items={[
              {
                label: "Edit",
                icon: PenLine,
                run: () => forms.show(`alias:${alias}`),
              },
              {
                label: "Remove",
                icon: Trash2,
                run: () =>
                  void edit(
                    aliasCommand(
                      subject,
                      aliases.filter((a) => a !== alias),
                    ),
                    `Removed the name “${alias}”.`,
                  ),
              },
            ]}
          />
          {i < aliases.length - 1 && ", "}
        </Fragment>
      ))}
      {add("Add another name")}
    </span>
  );
}

function Alias({ name, items }: { name: string; items: readonly MenuItem[] }) {
  const menu = useMenu();
  const label = `More actions for ${name}`;
  return (
    <>
      <button
        type="button"
        className="alias"
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        aria-label={label}
        onClick={(event) => menu.openUnder(event.currentTarget, label, items)}
      >
        {name}
      </button>
      {menu.node}
    </>
  );
}

/** The forms the names above open, on lines of their own. */
function AliasForms({
  subject,
  forms,
}: {
  subject: ArticleSubject;
  forms: Forms;
}) {
  const { story } = useInspector();
  const aliases = articleRecord(story, subject)?.aliases ?? [];
  const another = forms.open("alias");
  // The list can change under an open form, so a name is found by its text,
  // and one taken away meanwhile keeps its form and what is typed in it.
  return (
    <>
      {forms.named("alias:").map((was) => {
        const form = forms.open(`alias:${was}`);
        return (
          form && (
            <TextForm
              key={was}
              label={`Edit the name “${was}”`}
              placeholder="Another name"
              submit="Save"
              initial={was}
              command={(text) =>
                aliasCommand(
                  subject,
                  aliases.includes(was)
                    ? aliases.map((a) => (a === was ? text : a))
                    : [...aliases, text],
                )
              }
              done={(text) => `Saved the name “${text}”.`}
              form={form}
            />
          )
        );
      })}
      {another && (
        <TextForm
          label={`Another name for ${quoted(story, subject)}`}
          placeholder="Another name"
          submit="Add"
          command={(text) => aliasCommand(subject, [...aliases, text])}
          done={(text) => `Added the name “${text}”.`}
          form={another}
        />
      )}
    </>
  );
}

// ── In the manuscript ────────────────────────────────────────────────────

function InManuscript({
  subject,
  scenes,
  forms,
}: {
  subject: ArticleSubject;
  scenes: ReturnType<typeof entityBacklinks>["scenes"];
  forms: Forms;
}) {
  const { story, sceneNumbers } = useInspector();
  const { edit, writable } = useBibleEdits();
  const menu = useRecordMenu();
  const adding = forms.open("scene");
  const name = quoted(story, subject);
  const unlink = async (id: string, from: string) => {
    const scene = story.scenes.find((s) => s.id === id);
    if (!scene) return;
    for (const command of unlinkArticleCommands(story, scene, subject))
      if (!(await edit(command, `Unlinked ${name} from ${from}.`))) return;
  };
  return (
    <section
      className="article-backlinks dossier-part"
      aria-labelledby="in-the-manuscript"
    >
      <h2 id="in-the-manuscript" className="section-title">
        In the manuscript
        {writable && !adding && (
          <AddButton
            add={{ label: "Link a scene", run: () => forms.show("scene") }}
          />
        )}
      </h2>
      {adding && (
        <LinkScene
          subject={subject}
          linked={new Set(scenes.map(({ id }) => id))}
          close={adding.close}
        />
      )}
      <ol className="rows article-scenes">
        {scenes.map(({ id, links }) => {
          const name = refLabel(story, { kind: "scene", id });
          const scene = story.scenes.find((s) => s.id === id);
          // The one the scene is told through is there: say it once.
          const roles = links.filter(
            (link) => link !== "actor" || !links.includes("viewpoint"),
          );
          const items = (): MenuItem[] =>
            menuItems(
              ...menu({ kind: "scene", id }, { at: "row" }),
              SEPARATOR,
              ...(writable &&
              scene &&
              unlinkArticleCommands(story, scene, subject).length > 0
                ? [
                    {
                      label: "Unlink",
                      icon: Unlink,
                      run: () => void unlink(id, name),
                    },
                  ]
                : []),
            );
          return (
            <ActionRow key={id} name={name} items={items}>
              <span className="row-number num">
                {sceneNumbers.get(id)?.position}
              </span>
              <RecordRef subject={{ kind: "scene", id }} className="row-link">
                {name}
              </RecordRef>
              <span className="row-note article-role">
                {roles.map((link) => SCENE_ROLES[link]).join(", ")}
              </span>
              <span className="article-year row-end">
                <SceneYear scene={id} />
              </span>
            </ActionRow>
          );
        })}
      </ol>
    </section>
  );
}

/** Says which scene the article is in, and how. */
function LinkScene({
  subject,
  linked,
  close,
}: {
  subject: ArticleSubject;
  linked: ReadonlySet<string>;
  close: () => void;
}) {
  const { story } = useInspector();
  const { edit, pending } = useBibleEdits();
  const kinds = availableLinkKinds(subject.kind);
  const [sceneId, setSceneId] = useState(
    () => story.scenes.find((s) => !linked.has(s.id))?.id ?? "",
  );
  const [kind, setKind] = useState(defaultLinkKind(subject.kind));
  const scene = story.scenes.find((s) => s.id === sceneId) ?? story.scenes[0];
  if (!scene) return null;
  const save = async () => {
    const command = linkArticleCommand(story, scene, subject, kind);
    if (
      command === null ||
      (await edit(
        command,
        `Linked ${quoted(story, subject)} to ${refLabel(story, { kind: "scene", id: scene.id })}.`,
      ))
    )
      close();
  };
  return (
    <form
      className="article-link-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <select
        // biome-ignore lint/a11y/noAutofocus: the form opens where it was asked for
        autoFocus
        aria-label="Scene"
        value={scene.id}
        onChange={(event) => setSceneId(event.target.value)}
      >
        {story.scenes.map((item) => (
          <option key={item.id} value={item.id}>
            {numberedScene(story, item)}
          </option>
        ))}
      </select>
      <select
        aria-label="Link kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as ArticleLinkKind)}
      >
        {kinds.map((how) => (
          <option key={how} value={how}>
            {SCENE_ROLES[how]}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="button button-primary button-small"
        disabled={pending}
      >
        Link
      </button>
      <button
        type="button"
        className="button button-ghost button-small"
        onClick={close}
      >
        Cancel
      </button>
    </form>
  );
}
