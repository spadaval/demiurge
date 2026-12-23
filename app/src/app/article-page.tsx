/**
 * An actor, object or entity as a World article, on one page: its name, its
 * summary, its prose and the scenes it appears in, and beside them what the
 * story holds about it.
 */
import { PenLine, Plus, Trash2 } from "lucide-react";
import { nanoid } from "platejs";
import { type ReactNode, useId, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { countSeries, seriesTexts } from "~/story/counts";
import { membershipsInStoryOrder } from "~/story/order";
import { entityBacklinks, type SceneBacklinkKind } from "~/story/queries";
import { formatRef } from "~/story/refs";
import {
  type Actor,
  type Count,
  type Ref,
  SCENE_LINK_WORDS,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import { RecordTalk } from "./anchored-talk";
import {
  ArticleProse,
  type ArticleSubject,
  ArticleSummary,
  ArticleTitle,
} from "./article";
import { articleRecord } from "./articles";
import { useBibleEdits } from "./bible-edit";
import { CountValueForm, Gaps, RecordText, TextForm } from "./inspector-edits";
import {
  ActionRow,
  actor,
  articleKindLabel,
  drive,
  event,
  MembershipSpan,
  quoted,
  RecordRef,
  SceneYear,
  sameRef,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { MenuButton, type MenuItem, menuItems, SEPARATOR } from "./menu";
import { AddMotivation } from "./planning-cast";

export function ArticlePage({
  subject,
  live,
}: {
  subject: ArticleSubject;
  live: boolean;
}) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const menu = useRecordMenu();
  /** The line under the title, where the prose says whether it is saved. */
  const [meta, setMeta] = useState<HTMLElement | null>(null);
  return (
    <div className="page-sheet page-sheet-wide article-page">
      <header className="article-head inspector-head">
        <div className="page-head">
          <ArticleTitle subject={subject} />
          {writable && (
            <MenuButton
              label={`More actions for ${refLabel(story, subject)}`}
              items={() => menu(subject, { at: "page" })}
            />
          )}
          <div className="page-meta document-meta" ref={setMeta}>
            <span className="inspector-kind">
              {articleKindLabel(story, subject)}
            </span>
          </div>
        </div>
        <ArticleSummary subject={subject} />
      </header>
      <ArticleProse subject={subject} live={live} meta={meta} />
      {/* Keyed, so a form half written doesn't carry to the next article. */}
      <Infobox key={formatRef(subject)} subject={subject} />
      <div className="article-foot">
        <InManuscript subject={subject} />
        <RecordTalk subject={subject} />
      </div>
    </div>
  );
}

// ── Beside the article ───────────────────────────────────────────────────

/** One thing the story holds about the article, and the `+` that adds to it. */
function Part({
  title,
  add,
  children,
}: {
  title: string;
  add?: { readonly label: string; readonly run: () => void } | undefined;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="infobox-part" aria-labelledby={id}>
      <h2 id={id} className="infobox-title">
        {title}
        {add && (
          <button
            type="button"
            className="icon-button"
            aria-label={add.label}
            title={add.label}
            onClick={add.run}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        )}
      </h2>
      {children}
    </section>
  );
}

function Infobox({ subject }: { subject: ArticleSubject }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  /** The one form open here: a part's `+`, or a row by its ref. */
  const [open, setOpen] = useState<string | null>(null);
  const close = () => setOpen(null);
  const same = (ref: Ref) => sameRef(ref, subject);
  const record = articleRecord(story, subject);
  const person =
    subject.kind === "actor"
      ? story.actors.find((a) => a.id === subject.id)
      : undefined;
  const memberships = person ? membershipsInStoryOrder(story) : [];
  const memberOf = memberships.filter((m) => m.member === subject.id);
  const members = memberships.filter((m) => m.group === subject.id);
  const holds = person
    ? story.knowledge.filter((k) => k.actor === subject.id)
    : [];
  const knownTo = story.knowledge.filter((k) => same(k.what));
  const facts = story.facts.filter((f) => f.about.some(same));
  const events = story.participants.filter((p) => same(p.who));
  const questions = story.openQuestions.filter((q) => q.about.some(same));
  // A quantity is the article's when a fact states the two together.
  const counts = story.counts.filter((c) =>
    facts.some((f) => f.about.some((r) => r.kind === "count" && r.id === c.id)),
  );
  const name = quoted(story, subject);
  const notes = record?.notes ?? "";
  const plus = (part: string, label: string) =>
    writable ? { label, run: () => setOpen(part) } : undefined;
  const list = (rows: ReactNode) => <ul className="record-rows">{rows}</ul>;
  return (
    <aside className="infobox" aria-label="About this article">
      {person && (
        <Motivations
          actor={person}
          adding={open === "drive"}
          add={plus("drive", "Add motivation")}
          onClose={close}
        />
      )}
      {memberOf.length > 0 && (
        <Part title="Belongs to">
          {list(
            memberOf.map((m) => (
              <Row key={m.id} subject={actor(m.group)}>
                <MembershipSpan membership={m} />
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
                <MembershipSpan membership={m} />
              </Row>
            )),
          )}
        </Part>
      )}
      {(facts.length > 0 || writable) && (
        <Part title="Facts" add={plus("fact", "Add fact")}>
          {list(
            facts.map((f) =>
              open === `fact:${f.id}` ? (
                <li key={f.id}>
                  <TextForm
                    label={`Rewrite the fact ${quoted(story, { kind: "fact", id: f.id })}`}
                    placeholder="What is true"
                    submit="Save"
                    initial={f.text}
                    command={(text) => ({ type: "updateFact", id: f.id, text })}
                    done={(text) => `Rewrote the fact: ${text}`}
                    onClose={close}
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
                      run: () => setOpen(`fact:${f.id}`),
                    },
                  ]}
                />
              ),
            ),
          )}
          {open === "fact" && (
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
              onClose={close}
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
      {events.length > 0 && (
        <Part title="Events">
          {list(
            events.map((p) => (
              <Row key={p.event} subject={event(p.event)}>
                {p.role.trim() !== "" && (
                  <span className="row-note">{p.role}</span>
                )}
              </Row>
            )),
          )}
        </Part>
      )}
      {counts.length > 0 && (
        <Part title="Quantities">
          {list(
            counts.map((c) =>
              open === `count:${c.id}` ? (
                <li key={c.id}>
                  <CountValueForm count={c} onClose={close} />
                </li>
              ) : (
                <Row
                  key={c.id}
                  subject={{ kind: "count", id: c.id }}
                  items={[
                    {
                      label: "Set a value",
                      icon: PenLine,
                      run: () => setOpen(`count:${c.id}`),
                    },
                  ]}
                >
                  <LatestValue count={c} />
                </Row>
              ),
            ),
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
      <Aliases subject={subject} open={open} setOpen={setOpen} />
      {(notes.trim() !== "" || writable) && (
        <Part title="Notes">
          <RecordText
            subject={subject}
            field="notes"
            label="Notes"
            placeholder="Add notes"
            value={notes}
            command={(text) => notesCommand(subject, text)}
          />
        </Part>
      )}
      <Gaps subject={subject} />
    </aside>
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

function Motivations({
  actor: a,
  adding,
  add,
  onClose,
}: {
  actor: Actor;
  adding: boolean;
  add: Parameters<typeof Part>[0]["add"];
  onClose: () => void;
}) {
  const { story } = useInspector();
  const drives = story.drives.filter((d) => d.actorId === a.id);
  if (drives.length === 0 && !add) return null;
  return (
    <Part title="Motivations" add={add}>
      <ul className="record-rows">
        {drives.map((d) => (
          <Row key={d.id} subject={drive(d.id)} />
        ))}
      </ul>
      {adding && <AddMotivation actor={a} onClose={onClose} />}
    </Part>
  );
}

/** The article's other names, as the writer lists them. */
function Aliases({
  subject,
  open,
  setOpen,
}: {
  subject: ArticleSubject;
  open: string | null;
  setOpen: (form: string | null) => void;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const aliases = articleRecord(story, subject)?.aliases ?? [];
  if (aliases.length === 0 && !writable) return null;
  const set = (next: readonly string[]): StoryCommand => ({
    type: "setArticleMetadata",
    ref: subject,
    aliases: next.length > 0 ? [...next] : null,
  });
  // The list can change under an open form, so a name is found by its text.
  const editing = open?.startsWith("alias:") ? open.slice(6) : null;
  // One taken away meanwhile keeps its form, and what is typed in it.
  const listed =
    editing === null || aliases.includes(editing)
      ? aliases
      : [...aliases, editing];
  const form = (was: string) => (
    <li key={was}>
      <TextForm
        label={`Edit the name “${was}”`}
        placeholder="Another name"
        submit="Save"
        initial={was}
        command={(text) =>
          set(
            aliases.includes(was)
              ? aliases.map((a) => (a === was ? text : a))
              : [...aliases, text],
          )
        }
        done={(text) => `Saved the name “${text}”.`}
        onClose={() => setOpen(null)}
      />
    </li>
  );
  return (
    <Part
      title="Also called"
      add={
        writable
          ? { label: "Add another name", run: () => setOpen("alias") }
          : undefined
      }
    >
      <ul className="record-rows">
        {listed.map((alias) =>
          alias === editing ? (
            form(alias)
          ) : writable ? (
            <ActionRow
              key={alias}
              name={alias}
              items={() => [
                {
                  label: "Edit",
                  icon: PenLine,
                  run: () => setOpen(`alias:${alias}`),
                },
                {
                  label: "Remove",
                  icon: Trash2,
                  run: () =>
                    void edit(
                      set(aliases.filter((a) => a !== alias)),
                      `Removed the name “${alias}”.`,
                    ),
                },
              ]}
            >
              <span className="row-body">{alias}</span>
            </ActionRow>
          ) : (
            <li key={alias} className="record-row">
              {alias}
            </li>
          ),
        )}
      </ul>
      {open === "alias" && (
        <TextForm
          label={`Another name for ${quoted(story, subject)}`}
          placeholder="Another name"
          submit="Add"
          command={(text) => set([...aliases, text])}
          done={(text) => `Added the name “${text}”.`}
          onClose={() => setOpen(null)}
        />
      )}
    </Part>
  );
}

// ── In the manuscript ────────────────────────────────────────────────────

/** What the article is to a scene that links it. */
const ROLES: Record<SceneBacklinkKind, string> = {
  actor: "present",
  viewpoint: "viewpoint",
  depicts: "depicted",
  pressures: "under pressure",
  ...SCENE_LINK_WORDS,
};

function InManuscript({ subject }: { subject: ArticleSubject }) {
  const { story, sceneNumbers } = useInspector();
  const menu = useRecordMenu();
  const { scenes } = entityBacklinks(story, subject);
  if (scenes.length === 0) return null;
  return (
    <section className="article-backlinks" aria-labelledby="in-the-manuscript">
      <h2 id="in-the-manuscript" className="section-title">
        In the manuscript
      </h2>
      <ol className="rows article-scenes">
        {scenes.map(({ id, links }) => {
          const name = refLabel(story, { kind: "scene", id });
          // The one the scene is told through is there: say it once.
          const roles = links.filter(
            (link) => link !== "actor" || !links.includes("viewpoint"),
          );
          return (
            <ActionRow
              key={id}
              name={name}
              items={() => menu({ kind: "scene", id }, { at: "row" })}
            >
              <span className="row-number num">
                {sceneNumbers.get(id)?.position}
              </span>
              <RecordRef subject={{ kind: "scene", id }} className="row-link">
                {name}
              </RecordRef>
              <span className="row-note article-role">
                {roles.map((link) => ROLES[link]).join(", ")}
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
