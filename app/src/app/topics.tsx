import { ScratchpadInputPreview } from "./scratchpad-input-preview";
/**
 * Talk pages in the Night Edition (DESIGN.md, Topics): the World inbox and the resolved-and-archived ledger sheets, and the
 * topic sheet with its turns and composer. Every topic is about one thing;
 * there is no conversation without a topic, and no composer anywhere but at
 * the foot of an open topic's sheet.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import {
  type ReactNode,
  use,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AgentTurn, Reference } from "~/agent/inspect";
import { nextTurnEdits } from "~/generate/agent-slip";
import { ContextViewer } from "~/generate/context-viewer";
import { storyContradictions } from "~/story/contradictions";
import { parseRef } from "~/story/refs";
import type { Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { worldInbox } from "~/talk/inbox";
import type {
  ModelAuthor,
  TalkAuthor,
  TalkMessage,
  Topic,
  TopicScope,
  TurnCall,
} from "~/talk/records";
import {
  currentRef,
  discussionSubject,
  firstMessageTitle,
  parseTarget,
  SCOPE_GROUPS,
  scopeLine,
  scopeName,
  targetScope,
  topicScopeProblem,
  topicsOn,
} from "~/talk/scope";
import type { TopicView, TurnStop } from "~/talk/talk";
import { useShowTopic } from "./anchored-talk";
import { isArticleSubject } from "./article-drafts";
import { PaneIdContext, useOpenBeside } from "./beside";
import { useServices, useStore } from "./hooks";
import { Empty, LedgerGroup, LedgerRow, ViewLink } from "./inspector";
import { contradictionKind } from "./inspector-model";
import { talkTab, topicTab } from "./tab-routes";
import { type NextTurn, nextEdited, type RunningTurn } from "./talk";

// ------------------------------------------------------------------ shared

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const formatDate = (ms: number) => DATE.format(ms);
const formatTime = (ms: number) => TIME.format(ms);

/** `You`, or `Model · Planner`. */
export const authorLabel = (author: TalkAuthor) =>
  author.kind === "human" ? "You" : `Model · ${author.profile}`;

/** The topics and the inbox, read from the talk service. */
function useTalk() {
  const { talk } = useServices();
  const topics = useStore(talk.topics);
  const story = useStore(talk.story);
  const inbox = useMemo(
    () => worldInbox(topics, story === null ? [] : storyContradictions(story)),
    [topics, story],
  );
  return { talk, topics, story, inbox };
}

/** The scope a topic's about line and head name. */
const aboutLine = (story: Story | null, scope: TopicScope) =>
  story === null
    ? scope.kind === "world"
      ? "World"
      : SCOPE_GROUPS[scope.kind]
    : scopeLine(story, scope);

/** Opens a new world topic in a tab of its own. */
export function useNewTopic() {
  const { talk } = useServices();
  const show = useShowTopic();
  return () => show(talk.anchor({ kind: "world" }));
}

// ----------------------------------------------------------------- ledgers

const startedLine = (topic: Topic) =>
  `${topic.startedBy.kind === "model" ? `Model · ${topic.startedBy.profile}` : "You"}, ${formatDate(topic.createdAt)}`;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * A ledger sheet's head, in the inspector's form. Not the inspector's
 * `SheetHead`, which reports bible edits made on its sheet; nothing on these
 * sheets edits the bible.
 */
function SheetHead({ title, children }: { title: string; children: string }) {
  return (
    <header className="sheet-head inspector-head">
      <h1 className="sheet-title">{title}</h1>
      <p className="inspector-lede">{children}</p>
    </header>
  );
}

/** A topic's title as a reference to its topic tab. */
function TopicRef({ topic }: { topic: Topic }) {
  return (
    <Link to="/topic/$topicId" params={{ topicId: topic.id }} className="ref">
      {topic.title}
    </Link>
  );
}

/** Everything waiting on the writer (DESIGN.md, World inbox sheet). */
export function InboxPage() {
  const { story, inbox } = useTalk();
  const topics = inbox.filter((item) => item.kind === "topic").length;
  const kept = inbox.length - topics;
  return (
    <article className="sheet ledger-sheet" aria-label="World inbox">
      <SheetHead title="World inbox">
        {`${plural(topics, "topic")} the model raised, ${plural(kept, "contradiction")} kept.`}
      </SheetHead>
      <div className="ledger">
        {inbox.length === 0 ? (
          <Empty>Nothing is waiting on you.</Empty>
        ) : (
          <LedgerGroup label="Waiting" count={inbox.length}>
            {inbox.map((item) =>
              item.kind === "topic" ? (
                <li key={item.key} className="ledger-row">
                  <div className="ledger-body">
                    <p className="ledger-kind">Topic</p>
                    <p className="ledger-lead">
                      <TopicRef topic={item.topic} />
                    </p>
                    <p className="ledger-line">
                      {aboutLine(story, item.topic.scope)}
                    </p>
                  </div>
                  <span className="ledger-meta">{startedLine(item.topic)}</span>
                </li>
              ) : (
                <li key={item.key} className="ledger-row">
                  <div className="ledger-body">
                    <p className="ledger-kind">Contradiction</p>
                    <p className="ledger-lead">
                      <ViewLink view="contradictions">
                        {item.contradiction.message}
                      </ViewLink>
                    </p>
                    <p className="ledger-line">
                      {contradictionKind(item.contradiction)}
                    </p>
                  </div>
                  <span className="ledger-meta">kept</span>
                </li>
              ),
            )}
          </LedgerGroup>
        )}
      </div>
    </article>
  );
}

/** Topics no longer open, grouped by status. */
export function ClosedTopicsPage() {
  const { story, topics } = useTalk();
  const resolved = topics.filter((topic) => topic.status === "resolved");
  const archived = topics.filter((topic) => topic.status === "archived");
  const groups = [
    { label: "Resolved", topics: resolved },
    { label: "Archived", topics: archived },
  ];
  return (
    <article className="sheet ledger-sheet" aria-label="Resolved and archived">
      <SheetHead title="Resolved and archived">
        {`${resolved.length} resolved, ${archived.length} archived.`}
      </SheetHead>
      <div className="ledger">
        {resolved.length + archived.length === 0 ? (
          <Empty>No topics are resolved or archived yet.</Empty>
        ) : (
          groups.map(({ label, topics: listed }) =>
            listed.length === 0 ? null : (
              <LedgerGroup key={label} label={label} count={listed.length}>
                {listed.map((topic) => (
                  <LedgerRow
                    key={topic.id}
                    lead={<TopicRef topic={topic} />}
                    lines={[aboutLine(story, topic.scope)]}
                    meta={formatDate(topic.closedAt ?? topic.updatedAt)}
                  />
                ))}
              </LedgerGroup>
            ),
          )
        )}
      </div>
    </article>
  );
}

/** A topic's about line: its scope, and who raised it if the model did. */
const aboutTopic = (story: Story | null, topic: Topic) =>
  `${aboutLine(story, topic.scope)}${
    topic.startedBy.kind === "model" ? " · raised by model" : ""
  }`;

/** An open topic as a ledger row: its title, then its about line. */
function OpenTopicRow({ topic, story }: { topic: Topic; story: Story | null }) {
  return (
    <LedgerRow
      lead={<TopicRef topic={topic} />}
      lines={[aboutTopic(story, topic)]}
      meta={startedLine(topic)}
    />
  );
}

/** A ledger group whose Label row carries an action at its right. */
function ActionGroup({
  label,
  action,
  children,
}: {
  label: string;
  action: ReactNode;
  children: ReactNode;
}) {
  const id = `ledger-${label.toLowerCase().replaceAll(/[^a-z]+/g, "-")}`;
  return (
    <section className="ledger-group" aria-labelledby={id}>
      <div className="ledger-label">
        <h2 id={id}>{label}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A Talk page's tab title: "World Talk", or "Talk: 4 The Ferry". */
export function talkPageTitle(story: Story | null, subject: string): string {
  const target = parseTarget(subject);
  if (target === null) return "Talk";
  if (target.kind === "world") return "World Talk";
  if (target.kind === "scratchpad") return "Scratchpad discussions";
  if (story === null) return "Talk";
  return `Talk: ${scopeName(story, target).name}`;
}

/**
 * A subject's Talk page (DESIGN.md, Talk pages): the subject as a reference
 * in the head, its open topics under a Label whose action is "New topic",
 * then its resolved and archived ones. `world` is World Talk, the village
 * pump. A subject with no topics says so in one sentence.
 */
export function TalkPage({ subject }: { subject: string }) {
  const { talk, bible } = useServices();
  const topics = useStore(talk.topics);
  // The subject may have been created, removed or restored since the last
  // discussion. Use the same active story as the page that opened it.
  const current = useStore(bible.state);
  const story = current.kind === "ready" ? current.story : null;
  const page = useRef<HTMLElement>(null);
  const show = useShowTopic();
  const composer = useStore(talk.composers).get(subject);
  const readProblem = useStore(bible.error);
  const problem = useStore(talk.problem) ?? readProblem;
  const target = parseTarget(subject);
  const scope = target === null ? null : targetScope(target);
  const invalid = story && scope ? topicScopeProblem(story, scope) : undefined;
  const on =
    target === null ? [] : topicsOn(topics, target, story ?? undefined);
  useEffect(() => {
    if (
      !composer &&
      on.length === 0 &&
      scope &&
      story &&
      !invalid &&
      !problem &&
      !talk.readOnly
    )
      talk.anchor(scope);
  }, [composer, on.length, scope, story, invalid, problem, talk]);
  if (target === null) {
    return (
      <div className="page-empty" role="alert">
        <p>“{subject}” names nothing that has a Talk page.</p>
      </div>
    );
  }

  const open = on.filter((topic) => topic.status === "open");
  const closed = on.filter((topic) => topic.status !== "open");
  const world = target.kind === "world";
  const name =
    story === null || scope === null ? null : scopeName(story, scope);
  const title = world ? "World Talk" : "Talk";
  return (
    <article
      ref={page}
      className="sheet ledger-sheet talk-page"
      aria-label={title}
    >
      <header className="sheet-head inspector-head">
        <h1 className="sheet-title">
          {world ? (
            "World Talk"
          ) : (
            <>
              {"Talk · "}
              {name?.kind ?? (scope ? SCOPE_GROUPS[scope.kind] : "Scratchpad")}
              {story !== null &&
                scope !== null &&
                name !== null &&
                name.name !== "" && (
                  <>
                    {" "}
                    <ScopeRef story={story} scope={scope} />
                  </>
                )}
            </>
          )}
        </h1>
        <p className="inspector-lede">
          {world
            ? "Topics about the whole world: the village pump."
            : `${plural(open.length, "open topic")}, ${closed.length} resolved or archived.`}
        </p>
      </header>
      {problem ? (
        <p className="notice notice-error" role="alert">
          {problem}{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => void Promise.all([talk.refresh(), bible.refresh()])}
          >
            Try again
          </button>
        </p>
      ) : invalid ? (
        <p className="notice" role="alert">
          {invalid}
        </p>
      ) : null}
      {target.kind === "scratchpad" && !composer && (
        <p className="inspector-lede">
          A link grants no access to the pad.{" "}
          <Link to="/scratchpad" className="ref">
            Open Scratchpad
          </Link>{" "}
          and choose Discuss selection or Discuss whole page to preview a fresh
          discussion.
        </p>
      )}
      {composer && !talk.readOnly ? (
        <SubjectComposer
          id={composer}
          unavailable={Boolean(problem || invalid || !story)}
        />
      ) : null}
      <div className="ledger">
        <ActionGroup
          label="Open"
          action={
            talk.readOnly || problem || invalid || !story || !scope ? null : (
              <button
                type="button"
                className="text-action ledger-action"
                onClick={() => {
                  const id = talk.anchor(scope);
                  if (id === composer) {
                    page.current
                      ?.querySelector<HTMLTextAreaElement>(".composer textarea")
                      ?.focus();
                  } else void show(id);
                }}
              >
                New topic
              </button>
            )
          }
        >
          {on.length === 0 ? (
            <Empty>
              {world
                ? "No one has started a world topic yet."
                : "No one has started a topic about this yet."}
            </Empty>
          ) : open.length === 0 ? (
            <Empty>No topic here is open.</Empty>
          ) : (
            <ol className="ledger-rows">
              {open.map((topic) => (
                <OpenTopicRow key={topic.id} topic={topic} story={story} />
              ))}
            </ol>
          )}
        </ActionGroup>
        {closed.length > 0 && (
          <LedgerGroup label="Resolved and archived" count={closed.length}>
            {closed.map((topic) => (
              <LedgerRow
                key={topic.id}
                lead={<TopicRef topic={topic} />}
                lines={[aboutTopic(story, topic)]}
                meta={`${topic.status === "resolved" ? "Resolved" : "Archived"} ${formatDate(topic.closedAt ?? topic.updatedAt)}`}
              />
            ))}
          </LedgerGroup>
        )}
      </div>
    </article>
  );
}

/** Draft IDs and quotes stay in memory; only a durable topic gets a link. */
function SubjectComposer({
  id,
  unavailable,
}: {
  id: string;
  unavailable: boolean;
}) {
  const { talk } = useServices();
  const draft = useStore(talk.drafts).get(id);
  const message = useStore(talk.unsent).get(id)?.text;
  if (draft && unavailable) {
    return (
      <div className="topic-sheet">
        <p>
          This draft is waiting for its subject. Your question stays in this tab
          until you discard it or reload.
        </p>
        {message && <p className="turn-body">{message}</p>}
        <button
          type="button"
          className="text-action discussion-discard"
          onClick={() => talk.discardDraft(id)}
        >
          Discard discussion draft
        </button>
      </div>
    );
  }
  return draft ? <DraftSheet key={id} id={id} scope={draft} /> : null;
}

/** The groups of the open-topics index, in order (DESIGN.md, Talk pages). */
const OPEN_GROUPS = [
  "World",
  "Scenes",
  "Chapters",
  "Passages",
  "Scratchpad",
  "Articles",
  "Records",
] as const;

/** The open-topics index group a topic is listed under. */
function openGroupOf(topic: Topic): (typeof OPEN_GROUPS)[number] {
  const { scope } = topic;
  switch (scope.kind) {
    case "scratchpad":
      return "Scratchpad";
    case "chapter":
      return "Chapters";
    case "world":
      return "World";
    case "scene":
      return "Scenes";
    case "passage":
      return "Passages";
    case "record": {
      const ref = parseRef(scope.ref);
      return ref.isOk() && isArticleSubject(ref.value) ? "Articles" : "Records";
    }
  }
}

/**
 * The cross-story index of open topics (DESIGN.md, Talk pages): every open
 * topic, grouped by what it is about, with the World inbox reached from its
 * head while anything waits there, and the resolved and archived ones last.
 */
export function OpenTopicsPage() {
  const { topics, story, inbox } = useTalk();
  const open = topics.filter((topic) => topic.status === "open");
  return (
    <article className="sheet ledger-sheet" aria-label="Open topics">
      <header className="sheet-head inspector-head">
        <h1 className="sheet-title">Open topics</h1>
        <p className="inspector-lede">
          {`${plural(open.length, "open topic")}.`}
          {inbox.length > 0 && (
            <>
              {" "}
              <Link to="/inbox" className="ref">
                World inbox
              </Link>{" "}
              <span className="num">· {inbox.length}</span>
            </>
          )}
        </p>
      </header>
      <div className="ledger">
        {open.length === 0 ? (
          <Empty>No topic is open.</Empty>
        ) : (
          OPEN_GROUPS.map((group) => {
            const listed = open.filter((topic) => openGroupOf(topic) === group);
            return listed.length === 0 ? null : (
              <LedgerGroup key={group} label={group} count={listed.length}>
                {listed.map((topic) => (
                  <OpenTopicRow key={topic.id} topic={topic} story={story} />
                ))}
              </LedgerGroup>
            );
          })
        )}
        <p className="ledger-more">
          <Link to="/topics/closed" className="ref">
            Resolved and archived
          </Link>
        </p>
      </div>
    </article>
  );
}

// ------------------------------------------------------------- topic sheet

/** A talk page: a stored topic, or one drafted with "New topic". */
export function TopicPage({ topicId }: { topicId: string }) {
  const { talk } = useServices();
  const views = useStore(talk.views);
  const drafts = useStore(talk.drafts);
  const draft = drafts.get(topicId);
  const view = views.get(topicId);
  const missing = useStore(talk.missing).has(topicId);
  const error = useStore(talk.readErrors).get(topicId);
  useEffect(() => {
    if (draft !== undefined) return;
    void talk.open(topicId);
  }, [talk, topicId, draft]);

  if (draft !== undefined && view === undefined) {
    return <DraftSheet key={topicId} id={topicId} scope={draft} />;
  }
  if (view === undefined) {
    return missing ? (
      <div className="page-empty" role="alert">
        <p>
          This discussion was not saved or is no longer available. Unsent drafts
          from an earlier session are not restored.
        </p>
        <Link to="/talk" className="ref">
          Start a discussion on World Talk
        </Link>
      </div>
    ) : error ? (
      <div className="page-empty" role="alert">
        <p>{error}</p>
        <button
          type="button"
          className="text-action"
          onClick={() => void talk.open(topicId)}
        >
          Try again
        </button>
      </div>
    ) : null;
  }
  return <TopicSheet key={topicId} view={view} />;
}

/** The scope line at a topic's head, the scope itself a reference. */
function ScopeLine({ scope }: { scope: TopicScope }) {
  const { bible } = useServices();
  const current = useStore(bible.state);
  const story = current.kind === "ready" ? current.story : null;
  if (story === null) {
    return <p className="topic-scope">{aboutLine(null, scope)}</p>;
  }
  const { kind, name } = scopeName(story, scope);
  return (
    <p className="topic-scope">
      {kind}
      {name !== "" && (
        <>
          {" · "}
          <ScopeRef story={story} scope={scope} />
        </>
      )}
    </p>
  );
}

/**
 * A scope's scene or record as a reference (DESIGN.md, References): a scene
 * with prose opens its document, anything else its detail in the World tab,
 * and one the bible no longer has is plain text marked "(removed)". Nothing
 * for the world.
 */
function ScopeRef({ story, scope }: { story: Story; scope: TopicScope }) {
  const { name, removed } = scopeName(story, scope);
  if (name === "") return null;
  if (scope.kind === "scratchpad")
    return (
      <Link to="/scratchpad" className="ref">
        {name}
      </Link>
    );
  const scene =
    scope.kind === "scene" || scope.kind === "passage"
      ? story.scenes.find((s) => s.id === scope.scene)
      : undefined;
  if (removed) return <span className="ref-removed">{name} (removed)</span>;
  if (scope.kind === "chapter")
    return (
      <Link to="/chapter" search={{ id: scope.chapter }} className="ref">
        {name}
      </Link>
    );
  if (scene?.documentId !== undefined) {
    return (
      <Link
        to="/doc/$documentId"
        params={{ documentId: scene.documentId }}
        className="ref"
      >
        {name}
      </Link>
    );
  }
  return (
    <Link
      to="/world"
      search={{
        // A folded record's topic opens the record it went to.
        at:
          scope.kind === "record"
            ? currentRef(story, scope.ref)
            : `scene:${scene?.id ?? ""}`,
      }}
      className="ref"
    >
      {name}
    </Link>
  );
}

/** A passage topic's anchor, quoted, and whether it has gone stale. */
function PassageQuote({ scope }: { scope: TopicScope }) {
  const { talk } = useServices();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let current = true;
    void talk.passageStale(scope).then((value) => {
      if (current) setStale(value);
    });
    return () => {
      current = false;
    };
  }, [talk, scope]);
  if (scope.kind === "scratchpad")
    return <ScratchpadInputPreview text={scope.excerpt} />;
  if (scope.kind !== "passage") return null;
  return (
    <>
      <blockquote className="excerpt">{scope.quote}</blockquote>
      {stale && (
        <p className="topic-stale">
          The passage changed. This note stays with the scene. Restore the
          passage or start a new discussion to send another message.
        </p>
      )}
    </>
  );
}

/** What the model is given for a scope, said before the composer. */
function seesLine(scope: TopicScope): string {
  switch (scope.kind) {
    case "scratchpad":
      return "The model sees the immutable chosen excerpt above and this discussion’s saved history, including model replies and tool results. Additional automatic context: none. Edits to the pad are never reread. Choose another excerpt to start a separate thread. Ordinary discussion tools remain available.";
    case "chapter":
      return "The model sees this chapter and its active planned and written scenes in telling order, including their prose, and this topic. Scratchpad and Trash are excluded.";
    case "world":
      return "The model sees the premise, the scenes, the open questions and the contradictions, and this topic.";
    case "scene":
      return "The model sees this scene, what the reader knows before it, its events and people, what it touches, and this topic.";
    case "passage":
      return "The model sees this passage, its scene, what the reader knows before it, what the scene touches, and this topic.";
    case "record":
      return "The model sees this record, its linked article prose when available, what it touches, the scenes that touch it, and this topic. Scratchpad and Trash are excluded.";
  }
}

function TopicTitleField({
  value,
  onChange,
  onCommit,
  readOnly,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  readOnly: boolean;
  autoFocus?: boolean;
}) {
  return (
    <input
      className="topic-title-field"
      aria-label="Topic title"
      placeholder="Name this topic"
      value={value}
      readOnly={readOnly}
      // biome-ignore lint/a11y/noAutofocus: optional explicit title focus
      autoFocus={autoFocus}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

/** A first question, held only in memory on its subject's discussion sheet. */
function DraftSheet({ id, scope }: { id: string; scope: TopicScope }) {
  const { talk, workspace } = useServices();
  const paneId = use(PaneIdContext);
  const openBeside = useOpenBeside();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const stored = () => {
    if (
      !mounted.current ||
      (paneId !== undefined && workspace.tabs.get().activePaneId !== paneId)
    )
      return;
    workspace.commands.keepTab(talkTab(discussionSubject(scope)), paneId);
    openBeside(topicTab(id), true);
    workspace.commands.keepTab(topicTab(id), paneId);
  };
  const running = useStore(talk.running).get(id);
  const label = useModelLabel();
  return (
    <div className="topic-sheet">
      <header className="topic-head">
        <ScopeLine scope={scope} />
        <PassageQuote scope={scope} />
        <div className="topic-title-row">
          <h2 className="sheet-title">New discussion</h2>
          <span className="topic-status">Open</span>
        </div>
      </header>
      {running ? (
        <ol className="turns">
          <RunningTurnView id={id} turn={running} label={label} shown={0} />
        </ol>
      ) : (
        <p className="turns-empty">
          No turns yet. Say what this topic should settle.
        </p>
      )}
      <TopicError id={id} />
      <Composer
        id={id}
        scope={scope}
        autoFocus
        send={(text) => talk.start(id, firstMessageTitle(text), text, stored)}
      />
      {!running && (
        <button
          type="button"
          className="text-action discussion-discard"
          onClick={() => talk.discardDraft(id)}
        >
          Discard discussion draft
        </button>
      )}
    </div>
  );
}

/** `Model · <profile label>` for the model set up now, if one is. */
function useModelLabel(): string | null {
  const { models } = useServices();
  const profile = useStore(models.agent);
  return profile ? `Model · ${profile.label ?? profile.name}` : null;
}

function TopicSheet({ view }: { view: TopicView }) {
  const { talk } = useServices();
  const { topic, messages, stop } = view;
  const label = useModelLabel();
  const running = useStore(talk.running).get(topic.id);
  const unsent = useStore(talk.unsent).get(topic.id);
  const title = unsent?.renaming ? unsent.title : topic.title;
  const setTitle = (value: string) =>
    talk.setUnsent(topic.id, { title: value, renaming: true });
  const open = topic.status === "open";
  const commit = () => {
    if (title.trim() !== topic.title) void talk.rename(topic.id, title);
    else if (unsent?.renaming)
      talk.setUnsent(topic.id, { title: "", renaming: false });
  };
  return (
    <div className="topic-sheet">
      <header className="topic-head">
        <ScopeLine scope={topic.scope} />
        <PassageQuote scope={topic.scope} />
        <div className="topic-title-row">
          {open ? (
            <TopicTitleField
              value={title}
              onChange={setTitle}
              onCommit={commit}
              readOnly={talk.readOnly}
            />
          ) : (
            <h1 className="sheet-title">{topic.title}</h1>
          )}
          <span className="topic-status">
            {open
              ? "Open"
              : topic.status === "resolved"
                ? "Resolved"
                : "Archived"}
          </span>
          <StatusActions topic={topic} running={running !== undefined} />
        </div>
        <p className="topic-started">
          {topic.startedBy.kind === "model"
            ? `Raised by the model (${topic.startedBy.profile})`
            : "Started by you"}{" "}
          on {formatDate(topic.createdAt)}.
        </p>
      </header>
      <ol className="turns">
        {messages.map((message) => (
          <Turn key={message.id} topicId={topic.id} message={message} />
        ))}
        {running && (
          <RunningTurnView
            id={topic.id}
            turn={running}
            label={label}
            shown={messages.length}
          />
        )}
        {!running && stop && <StoppedTurn id={topic.id} stop={stop} />}
      </ol>
      <TopicError id={topic.id} />
      {open ? (
        <Composer
          id={topic.id}
          scope={topic.scope}
          send={(text) => talk.send(topic.id, text)}
        />
      ) : (
        <p className="topic-closed">
          {topic.status === "resolved" ? "Resolved" : "Archived"} on{" "}
          {formatDate(topic.closedAt ?? topic.updatedAt)}.{" "}
          <button
            type="button"
            className="text-action"
            disabled={talk.readOnly}
            onClick={() => void talk.setStatus(topic.id, "open")}
          >
            Reopen
          </button>
        </p>
      )}
    </div>
  );
}

function StatusActions({ topic, running }: { topic: Topic; running: boolean }) {
  const { talk } = useServices();
  const disabled = talk.readOnly || running;
  if (topic.status !== "open") {
    return (
      <span className="topic-actions">
        <button
          type="button"
          className="text-action"
          disabled={disabled}
          onClick={() => void talk.setStatus(topic.id, "open")}
        >
          Reopen
        </button>
      </span>
    );
  }
  return (
    <span className="topic-actions">
      <button
        type="button"
        className="text-action"
        disabled={disabled}
        onClick={() => void talk.setStatus(topic.id, "resolved")}
      >
        Resolve
      </button>
      <button
        type="button"
        className="text-action"
        disabled={disabled}
        onClick={() => void talk.setStatus(topic.id, "archived")}
      >
        Archive
      </button>
    </span>
  );
}

/** A turn's body in the Talk setting: paragraphs at blank lines. */
function TalkBody({ text }: { text: string }) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  return (
    <div className="turn-body">
      {paragraphs.map((paragraph, i) => (
        // Paragraphs of a stored message never reorder.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <p key={i}>{paragraph}</p>
      ))}
    </div>
  );
}

/** The fold under a model turn: its tool calls, by name, with one-line results. */
function ToolCalls({ calls }: { calls: readonly TurnCall[] }) {
  if (calls.length === 0) return null;
  const names = [...new Set(calls.map((call) => call.name))].join(", ");
  return (
    <details className="turn-calls">
      <summary>
        {calls.length} tool {calls.length === 1 ? "call" : "calls"} · {names}
      </summary>
      <ol>
        {calls.map((call, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: calls are a fixed record
          <li key={i}>
            <code className="code">{call.name}</code>{" "}
            <span className="turn-call-result">
              {call.ok ? call.summary : `Failed: ${call.summary}`}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Turn({ topicId, message }: { topicId: string; message: TalkMessage }) {
  const { talk } = useServices();
  const slip = useStore(talk.slips).get(topicId);
  const { author } = message;
  const model = author.kind === "model";
  const requested = model && author.requestId !== null;
  const open = slip?.kind === "turn" && slip.message === message.index;
  return (
    <li className="turn-entry">
      <div className={model ? "turn turn-model" : "turn"}>
        <div className="turn-head">
          <span className="turn-author">{authorLabel(author)}</span>
          <time
            className="turn-time"
            dateTime={new Date(message.createdAt).toISOString()}
          >
            {formatTime(message.createdAt)}
          </time>
          {requested && (
            <button
              type="button"
              className="text-action"
              aria-expanded={open}
              onClick={() =>
                talk.showSlip(
                  topicId,
                  open ? null : { kind: "turn", message: message.index },
                )
              }
            >
              Request
            </button>
          )}
        </div>
        <TalkBody text={message.body} />
        {message.endedByRemoval && (
          <p className="notice">
            The edit removed material from this discussion. The turn ended here.
            Check the tool results below before continuing.
          </p>
        )}
        <ToolCalls calls={message.calls} />
      </div>
      {open && author.kind === "model" && (
        <TurnSlip
          author={author}
          onClose={() => talk.showSlip(topicId, null)}
        />
      )}
    </li>
  );
}

// ------------------------------------------------------------- agent slip

/**
 * The gloss column's one note on a topic sheet: the agent slip, beside the
 * turn it explains on a leader, or beside the composer for the next turn.
 * At 860px and below it follows its turn (or comes before the composer)
 * under a hairline instead (DESIGN.md, Topics).
 */
function SlipHost({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.scrollIntoView?.({ block: "nearest" });
    element.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} className="topic-slip" tabIndex={-1}>
      {children}
    </div>
  );
}

/**
 * Following a reference from the slip: a record's detail in the World tab,
 * or a scene's document tab. The topic's tab and its slip stay as they are.
 */
function useReferences() {
  const { talk, workspace } = useServices();
  const story = useStore(talk.story);
  const documents = useStore(workspace.documents);
  const navigate = useNavigate();
  const sceneOf = (id: string) => story?.scenes.find((s) => s.id === id);
  const sceneName = (id: string) => {
    if (story === null) return `scene:${id}`;
    const index = story.scenes.findIndex((s) => s.id === id);
    return index === -1
      ? `scene:${id}`
      : `${index + 1} ${refLabel(story, { kind: "scene", id })}`;
  };
  const describe = (reference: Reference): string => {
    if (reference.kind === "prose") {
      const words = reference.text.trim().split(/\s+/);
      const excerpt =
        words.length <= 6
          ? reference.text.trim()
          : `${words.slice(0, 6).join(" ")}…`;
      const name = sceneName(reference.scene);
      return excerpt === "" ? name : `${name} · “${excerpt}”`;
    }
    const ref = parseRef(reference.ref);
    if (ref.isErr() || story === null) return reference.ref;
    return ref.value.kind === "scene"
      ? sceneName(ref.value.id)
      : refLabel(story, ref.value);
  };
  const openDocument = (documentId: string | null | undefined) =>
    documentId != null && documents.some((d) => d.id === documentId)
      ? documentId
      : null;
  const open = (reference: Reference) => {
    const scene =
      reference.kind === "prose"
        ? reference.scene
        : parseRef(reference.ref).match(
            (ref) => (ref.kind === "scene" ? ref.id : null),
            () => null,
          );
    const documentId =
      reference.kind === "prose"
        ? openDocument(
            reference.documentId ?? sceneOf(reference.scene)?.documentId,
          )
        : scene === null
          ? null
          : openDocument(sceneOf(scene)?.documentId);
    if (documentId !== null) {
      void navigate({ to: "/doc/$documentId", params: { documentId } });
      return;
    }
    const at =
      reference.kind === "prose" ? `scene:${reference.scene}` : reference.ref;
    void navigate({ to: "/world", search: { at } });
  };
  return { describe, open };
}

/** A past model turn's slip: what it sent, and the tool calls it made. */
function TurnSlip({
  author,
  onClose,
}: {
  author: ModelAuthor;
  onClose: () => void;
}) {
  const { talk } = useServices();
  const references = useReferences();
  const [turn, setTurn] = useState<
    { ok: true; turn: AgentTurn } | { ok: false; problem: string } | null
  >(null);
  useEffect(() => {
    let current = true;
    void talk.loadTurn(author).then((loaded) => {
      if (!current) return;
      setTurn(
        loaded.isOk()
          ? { ok: true, turn: loaded.value }
          : { ok: false, problem: loaded.error },
      );
    });
    return () => {
      current = false;
    };
  }, [talk, author]);
  if (turn === null) return null;
  return (
    <SlipHost>
      {turn.ok ? (
        <ContextViewer
          kind="turn"
          title={`Turn ${turn.turn.run.index}`}
          turn={turn.turn}
          profileLabel={author.profile}
          onOpen={references.open}
          describe={references.describe}
          onClose={onClose}
        />
      ) : (
        <SlipProblem title="Request" problem={turn.problem} onClose={onClose} />
      )}
    </SlipHost>
  );
}

/** A slip that can't show its request: why, with Close. */
function SlipProblem({
  title,
  problem,
  onClose,
}: {
  title: string;
  problem: string;
  onClose: () => void;
}) {
  return (
    <section className="context-viewer agent-slip" aria-label={title}>
      <header className="context-viewer-header">
        <div className="request-slip-head">
          <h2 className="request-slip-title">{title}</h2>
          <button
            type="button"
            className="request-slip-close"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </header>
      <p className="context-viewer-note">{problem}</p>
    </section>
  );
}

/** The next turn's slip, beside the composer whose Send sends its edits. */
function NextSlip({ id, next }: { id: string; next: NextTurn | undefined }) {
  const { talk } = useServices();
  const running = useStore(talk.running).has(id);
  const close = () => talk.showSlip(id, null);
  if (next === undefined) return null;
  return (
    <SlipHost>
      {next.kind === "ready" ? (
        <ContextViewer
          kind="next"
          target={next.target}
          base={next.base}
          draft={next.draft}
          onDraftChange={(draft) => talk.setNextDraft(id, draft)}
          disabled={running || talk.readOnly}
          onClose={close}
        />
      ) : (
        <SlipProblem title="Next turn" problem={next.message} onClose={close} />
      )}
    </SlipHost>
  );
}

/**
 * "Context": shows or puts away the next turn's slip. On the composer line
 * and in the masthead.
 */
export function NextTurnAction({
  id,
  className,
}: {
  id: string;
  className: string;
}) {
  const { talk } = useServices();
  const shown = useStore(talk.slips).get(id)?.kind === "next";
  const edited = nextEdited(useStore(talk.nextTurns).get(id));
  const stored = useStore(talk.views).get(id)?.topic;
  // Only an open topic has a composer, and so a next turn.
  const closed = stored !== undefined && stored.status !== "open";
  return (
    <button
      type="button"
      className={className}
      aria-expanded={shown && !closed}
      disabled={closed}
      title={closed ? "Reopen this topic to talk in it." : undefined}
      onClick={() => talk.showSlip(id, shown ? null : { kind: "next" })}
    >
      {edited ? "Context · edited" : "Context"}
    </button>
  );
}

function RunningTurnView({
  id,
  turn,
  label,
  shown,
}: {
  id: string;
  turn: RunningTurn;
  label: string | null;
  /** How many stored messages the sheet shows above the running turn. */
  shown: number;
}) {
  const { talk } = useServices();
  return (
    <>
      {turn.message !== null && shown <= turn.after && (
        <li className="turn-entry">
          <div className="turn">
            <div className="turn-head">
              <span className="turn-author">You</span>
            </div>
            <TalkBody text={turn.message} />
          </div>
        </li>
      )}
      <li className="turn-entry">
        <div className="turn turn-model" aria-busy="true">
          <div className="turn-head">
            <span className="turn-author">{label ?? "Model"}</span>
            <button
              type="button"
              className="text-action"
              onClick={() => talk.stop(id)}
            >
              Stop
            </button>
          </div>
          <output className="turn-status">{turn.status}</output>
          {turn.text !== "" && <TalkBody text={turn.text} />}
          <ToolCalls calls={turn.calls} />
        </div>
      </li>
    </>
  );
}

/** A turn that stopped before the model answered. */
function StoppedTurn({ id, stop }: { id: string; stop: TurnStop }) {
  const { talk } = useServices();
  const [text, action] =
    stop.reason === "unanswered"
      ? [
          "Your message is saved without an answer. Retry its saved turn.",
          "Try again",
        ]
      : stop.reason === "model_error"
        ? [
            `The model call failed: ${stop.error ?? "no reason given"}.`,
            "Try again",
          ]
        : stop.reason === "step_limit"
          ? ["The model made as many calls as one turn may.", "Go on"]
          : ["The turn stopped before the model answered.", "Go on"];
  return (
    <li className="turn-entry">
      <div className="turn turn-model">
        <div className="turn-head">
          <span className="turn-author">Model</span>
        </div>
        <p className="notice notice-error turn-failure" role="alert">
          {text}{" "}
          <button
            type="button"
            className="notice-dismiss"
            disabled={talk.readOnly}
            onClick={() => void talk.resume(id)}
          >
            {action}
          </button>
        </p>
      </div>
    </li>
  );
}

function TopicError({ id }: { id: string }) {
  const { talk } = useServices();
  const error = useStore(talk.errors).get(id);
  if (error === undefined) return null;
  return (
    <p className="notice notice-error topic-error" role="alert">
      {error}{" "}
      <button
        type="button"
        className="notice-dismiss"
        onClick={() => talk.dismissError(id)}
      >
        Dismiss
      </button>
    </p>
  );
}

/** The one composer: at the foot of an open topic's turns. */
function Composer({
  id,
  scope,
  autoFocus = false,
  send,
}: {
  id: string;
  scope: TopicScope;
  autoFocus?: boolean;
  send: (text: string) => Promise<boolean>;
}) {
  const { talk, models, workspace } = useServices();
  const paneId = use(PaneIdContext);
  const profile = useStore(models.agent);
  const needsModel = profile === null;
  const running = useStore(talk.running).has(id);
  const text = useStore(talk.unsent).get(id)?.text ?? "";
  const next = useStore(talk.nextTurns).get(id);
  const slipShown = useStore(talk.slips).get(id)?.kind === "next";
  const view = useStore(talk.views).get(id);
  const pending = view?.topic.pending;
  useEffect(() => {
    if (scope.kind === "scratchpad" && !running && profile)
      void talk.refreshNext(id);
  }, [talk, id, scope.kind, running, profile]);
  const setText = (value: string) => {
    talk.setUnsent(id, { text: value });
    const draft = talk.drafts.get().get(id);
    if (draft)
      workspace.commands.keepTab(talkTab(discussionSubject(draft)), paneId);
  };
  const field = useId();
  const edits =
    next?.kind === "ready" ? nextTurnEdits(next.base, next.draft) : null;
  const blocked = talk.readOnly
    ? "This tab is read-only."
    : running
      ? "A turn is running."
      : pending
        ? "Try the saved turn again before sending a new message."
        : text.trim() === ""
          ? "Write something to send."
          : edits?.isErr()
            ? "Fix the next turn's request first."
            : null;
  // The talk service clears what is sent, and keeps what wasn't taken.
  const submit = async () => {
    if (!blocked) await send(text);
  };
  return (
    <div className="composer-entry">
      {scope.kind === "scratchpad" && (
        <div className="process-preview scratchpad-history">
          <p>
            Model:{" "}
            {next?.kind === "ready"
              ? next.draft.model || next.base.profileModel || "Server default"
              : (profile?.model ?? "Not set up")}{" "}
            · {profile?.label ?? profile?.name ?? "Agent & Talk"}
          </p>
          <p>
            {view
              ? "Replies keep the original excerpt. The saved conversation below accompanies subsequent sends."
              : "This fresh discussion has no earlier conversation. Review the chosen text above before Send."}
          </p>
          <details>
            <summary>History accompanying sends</summary>
            {next?.kind === "ready" ? (
              <pre>{JSON.stringify(next.base.history ?? [], null, 2)}</pre>
            ) : (
              <p>{next?.message ?? "Reading saved history…"}</p>
            )}
          </details>
        </div>
      )}
      {slipShown && <NextSlip id={id} next={next} />}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="composer-sees">
          {seesLine(scope)}{" "}
          {needsModel && !talk.readOnly ? (
            <Link
              className="text-action"
              to="/settings"
              search={{ section: "defaults" }}
            >
              Set up Agent &amp; Talk
            </Link>
          ) : (
            <NextTurnAction id={id} className="text-action" />
          )}
        </p>
        <label htmlFor={field} className="visually-hidden">
          Your message
        </label>
        <textarea
          id={field}
          value={text}
          // biome-ignore lint/a11y/noAutofocus: first-message action focuses its composer
          autoFocus={autoFocus}
          readOnly={talk.readOnly}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void submit();
            }
          }}
        />
        <div className="composer-actions">
          <button
            type="submit"
            className="button button-primary"
            disabled={blocked !== null}
            title={blocked ?? "Send (Ctrl+Enter)"}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
