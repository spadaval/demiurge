/**
 * An actor, object or entity as a World article, on one page: its name, its
 * summary, its prose and the scenes it appears in, and beside them what the
 * story holds about it.
 */

import { PenLine, Trash2, Unlink } from "lucide-react";
import { nanoid } from "platejs";
import { type ReactNode, useId, useMemo, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { countSeries, seriesTexts } from "~/story/counts";
import { membershipsInStoryOrder } from "~/story/order";
import { entityBacklinks } from "~/story/queries";
import { formatRef } from "~/story/refs";
import { numberedScene } from "~/story/scene-numbers";
import type { Actor, Count, Ref } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import { RecordTalk } from "./anchored-talk";
import {
  ArticleProse,
  type ArticleSubject,
  ArticleSummary,
  ArticleTitle,
  useArticleSession,
} from "./article";
import { articleRecord } from "./articles";
import { useBibleEdits } from "./bible-edit";
import { Citations } from "./citations";
import { type Forms, type OpenForm, useForms } from "./form-drafts";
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
import { useMentions } from "./sources";
import {
  type ArticleLinkKind,
  availableLinkKinds,
  defaultLinkKind,
  linkArticleCommand,
  unlinkArticleCommands,
} from "./sources-model";
import { SCENE_ROLES } from "./story-words";
import { AddButton, type PartFrame } from "./tool-panel";

export function ArticlePage({ subject }: { subject: ArticleSubject }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const menu = useRecordMenu();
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
          <div className="page-meta document-meta">
            <span className="inspector-kind">
              {articleKindLabel(story, subject)}
            </span>
          </div>
        </div>
        <ArticleSummary subject={subject} />
      </header>
      <ArticleProse subject={subject} />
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
function Part({ title, add, children }: PartFrame) {
  const id = useId();
  return (
    <section className="infobox-part" aria-labelledby={id}>
      <h2 id={id} className="infobox-title">
        {title}
        {add && <AddButton add={add} />}
      </h2>
      {children}
    </section>
  );
}

function Infobox({ subject }: { subject: ArticleSubject }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  /** The forms open here: a part's `+`, or a row by its ref. */
  const forms = useForms(`article:${formatRef(subject)}`);
  const newFact = forms.open("fact");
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
    writable ? { label, run: () => forms.show(part) } : undefined;
  const list = (rows: ReactNode) => <ul className="record-rows">{rows}</ul>;
  return (
    <aside className="infobox" aria-label="About this article">
      {person && (
        <Motivations
          actor={person}
          adding={forms.open("drive")}
          add={plus("drive", "Add motivation")}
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
      <Aliases subject={subject} forms={forms} />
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
      <OfText subject={subject} />
      <Gaps subject={subject} frame={Part} />
    </aside>
  );
}

/** What its text names and what it cites, once there is any. */
function OfText({ subject }: { subject: ArticleSubject }) {
  const session = useArticleSession(subject);
  return (
    session && (
      <>
        <Mentions subject={subject} session={session} />
        <Citations session={session} frame={Part} />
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
      <ul className="record-rows">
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

function Motivations({
  actor: a,
  adding,
  add,
}: {
  actor: Actor;
  adding: OpenForm | null;
  add: Parameters<typeof Part>[0]["add"];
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
      {adding && <AddMotivation actor={a} form={adding} />}
    </Part>
  );
}

/** The article's other names, as the writer lists them. */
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
  if (aliases.length === 0 && !writable) return null;
  const set = (next: readonly string[]): StoryCommand => ({
    type: "setArticleMetadata",
    ref: subject,
    aliases: next.length > 0 ? [...next] : null,
  });
  // The list can change under an open form, so a name is found by its text.
  const edited = forms.named("alias:");
  // One taken away meanwhile keeps its form, and what is typed in it.
  const listed = [...aliases, ...edited.filter((a) => !aliases.includes(a))];
  const another = forms.open("alias");
  const editing = (was: string, form: OpenForm) => (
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
        form={form}
      />
    </li>
  );
  return (
    <Part
      title="Also called"
      add={
        writable
          ? { label: "Add another name", run: () => forms.show("alias") }
          : undefined
      }
    >
      <ul className="record-rows">
        {listed.map((alias) => {
          const form = forms.open(`alias:${alias}`);
          return form ? (
            editing(alias, form)
          ) : writable ? (
            <ActionRow
              key={alias}
              name={alias}
              items={() => [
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
          );
        })}
      </ul>
      {another && (
        <TextForm
          label={`Another name for ${quoted(story, subject)}`}
          placeholder="Another name"
          submit="Add"
          command={(text) => set([...aliases, text])}
          done={(text) => `Added the name “${text}”.`}
          form={another}
        />
      )}
    </Part>
  );
}

// ── In the manuscript ────────────────────────────────────────────────────

function InManuscript({ subject }: { subject: ArticleSubject }) {
  const { story, sceneNumbers } = useInspector();
  const { edit, writable } = useBibleEdits();
  const menu = useRecordMenu();
  const [adding, setAdding] = useState(false);
  const { scenes } = entityBacklinks(story, subject);
  const linkable = writable && story.scenes.length > 0;
  if (scenes.length === 0 && !linkable) return null;
  const name = quoted(story, subject);
  const unlink = async (id: string, from: string) => {
    const scene = story.scenes.find((s) => s.id === id);
    if (!scene) return;
    for (const command of unlinkArticleCommands(story, scene, subject))
      if (!(await edit(command, `Unlinked ${name} from ${from}.`))) return;
  };
  return (
    <section className="article-backlinks" aria-labelledby="in-the-manuscript">
      <h2 id="in-the-manuscript" className="section-title">
        In the manuscript
        {linkable && !adding && (
          <AddButton
            add={{ label: "Link a scene", run: () => setAdding(true) }}
          />
        )}
      </h2>
      {adding && (
        <LinkScene
          subject={subject}
          linked={new Set(scenes.map(({ id }) => id))}
          close={() => setAdding(false)}
        />
      )}
      {scenes.length === 0 && !adding && (
        <p className="row-note">No scenes linked yet.</p>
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
