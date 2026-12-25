/**
 * Discussions: the list of them, for the World or one subject, and each one's
 * page. Both end in the same composer. Each keeps its scope, attributed turns
 * and request history.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { AgentTurn, Reference } from "~/agent/inspect";
import { closeOnEscape, nextTurnEdits } from "~/generate/agent-slip";
import { ContextViewer } from "~/generate/context-viewer";
import { parseRef } from "~/story/refs";
import type { Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { isRaised } from "~/talk/inbox";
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
import { activeTab, type TabsState } from "~/workspace/tabs";
import { useShowTopic } from "./anchored-talk";
import { isArticleSubject } from "./article-drafts";
import { ComposerBox } from "./composer";
import { useServices, useSlow, useStore } from "./hooks";
import { useRowRename } from "./inline-rename";
import { recordName } from "./inspector-parts";
import { keys, MenuButton, useMenu } from "./menu";
import { useObjectMenu } from "./object-menus";
import { OnPageFrame } from "./page-frame";
import { useRow } from "./row";
import { RunChange, useTopicRuns } from "./run-change";
import { ScratchpadInputPreview } from "./scratchpad-input-preview";
import { SYNC_WORDS } from "./sync-words";
import { isDiscussionsTab, talkTab, topicTab } from "./tab-routes";
import { type NextTurn, nextEdited, type RunningTurn } from "./talk";
import { useTitleKeys } from "./title-keys";
import { when } from "./when";

// ------------------------------------------------------------------ shared

const DATE = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const formatDate = (ms: number) => DATE.format(ms);
const formatTime = (ms: number) => TIME.format(ms);

/** Who said it: the writer, or a model by its profile's name. */
const authorLabel = (author: TalkAuthor) =>
  author.kind === "human" ? "You" : author.profile;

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

// ------------------------------------------------------------------- list

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** A discussion page's tab title, retaining its subject identity. */
export function talkPageTitle(story: Story | null, subject: string): string {
  const target = parseTarget(subject);
  if (target === null || target.kind === "world") return "Discussions";
  if (target.kind === "scratchpad") return "Scratchpad discussions";
  if (story === null) return "Discussions";
  return `Discussions: ${scopeName(story, target).name}`;
}

/** What a discussion is about, then who raised it or how long it is. */
const aboutTopic = (story: Story | null, topic: Topic) =>
  `${aboutLine(story, topic.scope)} · ${
    topic.startedBy.kind === "model"
      ? `raised by ${topic.startedBy.profile}`
      : plural(topic.messages, "message")
  }`;

function TopicRow({ topic, story }: { topic: Topic; story: Story | null }) {
  const { talk } = useServices();
  const itemsFor = useObjectMenu();
  const menu = useMenu();
  const target = { kind: "topic", id: topic.id } as const;
  const rename = useRowRename(target);
  const items = () =>
    itemsFor(target, {
      at: "row",
      ...(talk.readOnly || topic.status !== "open"
        ? {}
        : { rename: rename.start }),
    });
  const at = topic.closedAt ?? topic.updatedAt;
  const context = menu.context(topic.title, items);
  const { onKeyDown, ...row } = useRow<HTMLLIElement>(
    target,
    talk.readOnly || topic.status !== "open" || rename.renaming
      ? undefined
      : rename.start,
  );
  return (
    <li
      {...row}
      className="row topic-row"
      onContextMenu={context.onContextMenu}
      onKeyDown={(event) => {
        onKeyDown(event);
        if (!event.defaultPrevented) context.onKeyDown(event);
      }}
    >
      {isRaised(topic) && (
        <span className="topic-dot" title="Raised by the model" />
      )}
      <div className="topic-row-body">
        {rename.renaming ? (
          rename.field(topic.title)
        ) : (
          <Link
            to="/topic/$topicId"
            params={{ topicId: topic.id }}
            className="topic-row-title"
          >
            {topic.title}
          </Link>
        )}
        <p className="topic-row-about">{aboutTopic(story, topic)}</p>
      </div>
      <div className="topic-row-end">
        <time dateTime={new Date(at).toISOString()} title={formatTime(at)}>
          {when(at)}
        </time>
        <MenuButton label={`Actions for ${topic.title}`} items={items} />
      </div>
      {menu.node}
    </li>
  );
}

/** The groups of a list of discussions, in order. */
const GROUPS = [
  "World",
  "Scenes",
  "Chapters",
  "Passages",
  "Scratchpad",
  "Articles",
  "Records",
] as const;

function groupOf({ scope }: Topic): (typeof GROUPS)[number] {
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

/** Discussions as rows, under headings only when they are of several kinds. */
function TopicList({
  topics,
  story,
}: {
  topics: readonly Topic[];
  story: Story | null;
}) {
  const id = useId();
  const groups = GROUPS.flatMap((name) => {
    const listed = topics.filter((topic) => groupOf(topic) === name);
    return listed.length === 0 ? [] : [{ name, listed }];
  });
  const rows = (listed: readonly Topic[]) => (
    <ol className="rows">
      {listed.map((topic) => (
        <TopicRow key={topic.id} topic={topic} story={story} />
      ))}
    </ol>
  );
  return (
    <div className="topic-list">
      {groups.length < 2
        ? rows(topics)
        : groups.map(({ name, listed }) => (
            <section
              key={name}
              className="topic-group"
              aria-labelledby={id + name}
            >
              <h2 className="section-title" id={id + name}>
                {name}
              </h2>
              {rows(listed)}
            </section>
          ))}
    </div>
  );
}

/**
 * The discussions about one subject, or with the World as the subject all of
 * them, and the composer that starts another. Resolved and archived ones
 * wait behind a filter.
 */
export function TalkPage({ subject }: { subject: string }) {
  const { talk, bible } = useServices();
  const topics = useStore(talk.topics);
  const subjects = useStore(talk.subjects);
  // The subject may have been created, removed or restored since the last
  // discussion. Use the same active story as the page that opened it.
  const current = useStore(bible.state);
  const story = current.kind === "ready" ? current.story : null;
  const composer = useStore(talk.composers).get(subject);
  const readProblem = useStore(bible.error);
  const problem = useStore(talk.problem) ?? readProblem;
  const [filter, setFilter] = useState<"open" | "closed">("open");
  const target = parseTarget(subject);
  const scope = target === null ? null : targetScope(target);
  const world = target?.kind === "world";
  const invalid = story && scope ? topicScopeProblem(story, scope) : undefined;
  useEffect(() => {
    if (!composer && scope && story && !invalid && !problem && !talk.readOnly)
      talk.anchor(scope);
  }, [composer, scope, story, invalid, problem, talk]);
  if (target === null) {
    return (
      <div className="page-empty" role="alert">
        <p>“{subject}” names nothing that can be discussed.</p>
      </div>
    );
  }

  const on = world
    ? topics
    : topicsOn(topics, subjects, target, story ?? undefined);
  const open = on.filter((topic) => topic.status === "open");
  const closed = on.filter((topic) => topic.status !== "open");
  const shown = filter === "closed" && closed.length > 0 ? closed : open;
  const choice = (
    which: "open" | "closed",
    name: string,
    listed: readonly Topic[],
  ) => (
    <button
      type="button"
      className="topic-filter"
      aria-pressed={(shown === closed) === (which === "closed")}
      onClick={() => setFilter(which)}
    >
      {name} <span className="count">{listed.length}</span>
    </button>
  );
  return (
    <article className="page-sheet talk-page" aria-label="Discussions">
      <header className="page-head">
        <h1 className="page-title">Discussions</h1>
        {closed.length > 0 && (
          <div className="topic-filters">
            {choice("open", "Open", open)}
            {choice("closed", "Closed", closed)}
          </div>
        )}
        {scope && !world && <ScopeLine scope={scope} />}
      </header>
      {problem ? (
        <p className="notice notice-error" role="alert">
          {problem}{" "}
          <button
            type="button"
            className="notice-action"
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
      {shown.length > 0 ? (
        <TopicList topics={shown} story={story} />
      ) : (
        (on.length > 0 || talk.readOnly) && (
          <p className="empty">Nothing open.</p>
        )
      )}
      {target.kind === "scratchpad" && !composer && (
        <p className="empty">
          A link grants no access to the pad. Choose what to discuss in{" "}
          <Link to="/scratchpad" className="ref">
            Scratchpad
          </Link>
          .
        </p>
      )}
      {composer && !talk.readOnly ? (
        <SubjectComposer
          id={composer}
          unavailable={Boolean(problem || invalid || !story)}
        />
      ) : null}
    </article>
  );
}

/** Keep the actual legacy tab hosting a World composer, including preview tabs. */
function composerTab(state: TabsState, scope: TopicScope) {
  const tab = activeTab(state);
  return scope.kind === "world" && tab && isDiscussionsTab(tab)
    ? tab
    : talkTab(discussionSubject(scope));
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
        <p className="empty">
          What this draft is about can’t be read. Your words stay in this tab.
        </p>
        {message && <p className="turn-body">{message}</p>}
        <DiscardDraft id={id} />
      </div>
    );
  }
  return draft ? <DraftSheet key={id} id={id} scope={draft} /> : null;
}

function DiscardDraft({ id }: { id: string }) {
  const { talk } = useServices();
  return (
    <button
      type="button"
      className="button button-ghost button-small"
      onClick={() => talk.discardDraft(id)}
    >
      Discard draft
    </button>
  );
}

// ------------------------------------------------------------- topic sheet

/** A discussion's page: a stored one, or one still being drafted. */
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
    return (
      <article className="page-sheet topic-page">
        <header className="page-head">
          <h1 className="page-title">New discussion</h1>
          <ScopeLine scope={draft} />
        </header>
        <DraftSheet key={topicId} id={topicId} scope={draft} />
      </article>
    );
  }
  if (view === undefined) {
    return missing ? (
      <div className="page-empty" role="alert">
        <p>
          This discussion was not saved or is no longer here. Unsent drafts end
          with their session.
        </p>
        <Link to="/talk" className="ref">
          Start a discussion
        </Link>
      </div>
    ) : error ? (
      <div className="page-empty" role="alert">
        <p>{error}</p>
        <button
          type="button"
          className="button"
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
function ScopeLine({
  scope,
  children,
}: {
  scope: TopicScope;
  /** What else the line says, after what it is about. */
  children?: ReactNode;
}) {
  const { bible } = useServices();
  const current = useStore(bible.state);
  const story = current.kind === "ready" ? current.story : null;
  if (story === null) {
    return (
      <p className="page-meta">
        <span className="topic-scope">{aboutLine(null, scope)}</span>
        {children}
      </p>
    );
  }
  const { kind, name } = scopeName(story, scope);
  return (
    <p className="page-meta">
      <span className="topic-scope">
        {kind}
        {name !== "" && (
          <>
            {" · "}
            <ScopeRef story={story} scope={scope} />
          </>
        )}
      </span>
      {children}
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
          The passage has changed. Restore it or start a new discussion to go
          on.
        </p>
      )}
    </>
  );
}

/** What the model is given for a scope, said in the composer. */
function seesLine(scope: TopicScope, story: Story | null): string {
  switch (scope.kind) {
    case "scratchpad":
      return "Sees only this excerpt and what is said here";
    case "chapter":
      return "Sees this chapter with its planned and written scenes";
    case "world":
      return `Sees the premise, ${story?.scenes.length ? `${plural(story.scenes.length, "scene")}, ` : ""}questions and contradictions`;
    case "scene":
      return "Sees this scene and what it touches";
    case "passage":
      return "Sees this passage, its scene and what it touches";
    case "record":
      return "Sees this record, its article and what it touches";
  }
}

/** What the empty composer asks for. */
function promptFor(scope: TopicScope, started: boolean): string {
  if (started) return "Reply";
  switch (scope.kind) {
    case "scratchpad":
      return "Discuss this excerpt";
    case "world":
      return "Start a discussion about the world";
    case "record":
      return "Start a discussion about this";
    default:
      return `Start a discussion about this ${scope.kind}`;
  }
}

function TopicTitleField({
  topic,
  typed,
}: {
  topic: Topic;
  /** What is typed; null while the stored title shows. */
  typed: string | null;
}) {
  const { talk } = useServices();
  const field = useRef<HTMLTextAreaElement>(null);
  const type = (title: string) =>
    talk.setUnsent(topic.id, { title, renaming: true });
  const keys = useTitleKeys({
    text: typed,
    stored: topic.title,
    saving: () => talk.savingTitle(topic.id),
    type,
    discard: () => talk.setUnsent(topic.id, { title: "", renaming: false }),
    save: () => {
      const title = (typed ?? "").trim();
      // Saved, it is let go only if it is what is still typed.
      type(title);
      void talk.rename(topic.id, title);
    },
    next: () => {
      const reply = field.current
        ?.closest(".topic-page")
        ?.querySelector<HTMLElement>(".composer textarea");
      if (reply) reply.focus();
      else field.current?.blur();
      return reply !== undefined;
    },
  });
  return (
    // A textarea, so a long title wraps instead of running out of its field.
    <textarea
      ref={field}
      className="page-title bare-field topic-title-field"
      aria-label="Title"
      placeholder="Untitled discussion"
      rows={1}
      value={typed ?? topic.title}
      readOnly={talk.readOnly}
      onChange={(event) => type(event.target.value.replace(/\n+/g, " "))}
      onFocus={keys.onFocus}
      onBlur={keys.onBlur}
      onKeyDown={keys.onKeyDown}
    />
  );
}

/** A first question, held only in memory on its subject's discussion sheet. */
function DraftSheet({ id, scope }: { id: string; scope: TopicScope }) {
  const { talk, workspace } = useServices();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const stored = () => {
    if (!mounted.current) return;
    const active = document.activeElement;
    if (!active || active === document.body || sheet.current?.contains(active))
      talk.replyFocus.set(id);
    // The draft is the discussion now, so its tab is too.
    workspace.commands.replaceTab(
      composerTab(workspace.tabs.get(), scope),
      topicTab(id),
    );
  };
  const running = useStore(talk.running).get(id);
  const label = useModelLabel();
  const sheet = useNewTurnInView(running !== undefined);
  return (
    <div className="topic-sheet" ref={sheet}>
      <div className="topic-head">
        <PassageQuote scope={scope} />
      </div>
      {running && (
        <ol className="turns">
          <RunningTurnView id={id} turn={running} label={label} shown={0} />
        </ol>
      )}
      <Composer
        id={id}
        scope={scope}
        autoFocus
        send={(text) => talk.start(id, firstMessageTitle(text), text, stored)}
      />
    </div>
  );
}

/** The name of the model set up now, if one is. */
function useModelLabel(): string | null {
  const { models } = useServices();
  const profile = useStore(models.agent);
  return profile ? (profile.label ?? profile.name) : null;
}

/** The composer is always in sight, so what was just sent has to come to it. */
function useNewTurnInView(running: boolean) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = sheet.current?.closest(".page");
    if (running && page) page.scrollTop = page.scrollHeight;
  }, [running]);
  return sheet;
}

function TopicSheet({ view }: { view: TopicView }) {
  const { talk } = useServices();
  const { topic, messages, stop } = view;
  const label = useModelLabel();
  const itemsFor = useObjectMenu();
  const running = useStore(talk.running).get(topic.id);
  const unsent = useStore(talk.unsent).get(topic.id);
  const sheet = useNewTurnInView(running !== undefined);
  const open = topic.status === "open";
  const runs = useTopicRuns(view);
  const answered = new Set(messages.map((message) => runs.of(message)));
  // The draft this was is gone, and focus with it: carry on where it was.
  const [replies] = useState(() => talk.replyFocus.get() === topic.id);
  useEffect(() => {
    if (replies) talk.replyFocus.set(null);
  }, [replies, talk]);
  return (
    <article className="page-sheet topic-page" aria-label={topic.title}>
      <div className="topic-sheet" ref={sheet}>
        <header className="topic-head">
          <div className="page-head">
            <div className="topic-title-row">
              {open ? (
                <TopicTitleField
                  topic={topic}
                  typed={unsent?.renaming ? unsent.title : null}
                />
              ) : (
                <h1 className="page-title">{topic.title}</h1>
              )}
              {open && (
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={talk.readOnly || running !== undefined}
                  onClick={() => void talk.setStatus(topic.id, "resolved")}
                >
                  Resolve
                </button>
              )}
              <MenuButton
                label="Discussion actions"
                items={() =>
                  itemsFor({ kind: "topic", id: topic.id }, { at: "page" })
                }
                disabled={talk.readOnly || running !== undefined}
              />
            </div>
            <ScopeLine scope={topic.scope}>
              <span className="topic-started">
                {topic.startedBy.kind === "model"
                  ? ` · Raised by ${topic.startedBy.profile}`
                  : ""}
                {` · ${formatDate(topic.createdAt)}`}
              </span>
            </ScopeLine>
          </div>
          <PassageQuote scope={topic.scope} />
        </header>
        <ol className="turns">
          {messages.map((message) => (
            <Turn
              key={message.id}
              topicId={topic.id}
              message={message}
              change={runs.of(message)}
              running={running !== undefined}
            />
          ))}
          {running && (
            <RunningTurnView
              id={topic.id}
              turn={running}
              label={label}
              shown={messages.length}
            />
          )}
          {!running && stop && (
            <StoppedTurn
              id={topic.id}
              stop={stop}
              change={answered.has(runs.last) ? null : runs.last}
            />
          )}
        </ol>
        {open ? (
          <Composer
            id={topic.id}
            scope={topic.scope}
            autoFocus={replies}
            send={(text) => talk.send(topic.id, text)}
          />
        ) : (
          <div className="topic-closed">
            <TopicError id={topic.id} />
            <p>
              {topic.status === "resolved" ? "Resolved" : "Archived"}{" "}
              {formatDate(topic.closedAt ?? topic.updatedAt)}
              <button
                type="button"
                className="button"
                disabled={talk.readOnly}
                onClick={() => void talk.setStatus(topic.id, "open")}
              >
                Reopen
              </button>
            </p>
          </div>
        )}
      </div>
    </article>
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

function Turn({
  topicId,
  message,
  change,
  running,
}: {
  topicId: string;
  message: TalkMessage;
  /** The agent run that wrote it, as the change log knows it. */
  change: string | null;
  running: boolean;
}) {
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
        </div>
        <TalkBody text={message.body} />
        {message.endedByRemoval && (
          <p className="notice">
            The edit removed material from this discussion, so the turn ended
            here. Check the tool results below.
          </p>
        )}
        <ToolCalls calls={message.calls} />
        {change !== null && <RunChange change={change} running={running} />}
        {requested && (
          <button
            type="button"
            className="button button-ghost button-small turn-action"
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
 * What a turn sends or sent, in the side column. Closing it goes back to
 * what opened it.
 */
function SlipHost({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body && opener?.isConnected)
        (opener as HTMLElement).focus({ preventScroll: true });
    };
  }, []);
  return (
    <OnPageFrame>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the slip from anywhere in it, its own focus included */}
      <div
        ref={ref}
        className="side-panel topic-slip"
        tabIndex={-1}
        onKeyDown={closeOnEscape(onClose)}
      >
        {children}
      </div>
    </OnPageFrame>
  );
}

/**
 * Following a reference from the slip: a record's detail in the World tab,
 * or a scene's document tab. The topic's tab and its slip stay as they are.
 */
export function useReferences() {
  const { talk, workspace } = useServices();
  const story = useStore(talk.story);
  const documents = useStore(workspace.documents);
  const navigate = useNavigate();
  const sceneOf = (id: string) => story?.scenes.find((s) => s.id === id);
  const sceneName = (id: string) => {
    if (story === null) return `scene:${id}`;
    return sceneOf(id) === undefined
      ? `scene:${id}`
      : recordName(story, { kind: "scene", id });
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
  const slow = useSlow(turn === null);
  if (turn === null && !slow) return null;
  return (
    <SlipHost onClose={onClose}>
      {turn === null ? (
        <SlipProblem
          title="Request"
          problem={SYNC_WORDS.fetching}
          onClose={onClose}
        />
      ) : turn.ok ? (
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
            className="icon-button request-slip-close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            <span className="visually-hidden">Close</span>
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
    <SlipHost onClose={close}>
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
 * "Context": shows or puts away the next turn's slip, from the
 * composer line.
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
      title={closed ? "Reopen this discussion first." : "What the model sees"}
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
          </div>
          <output className="turn-status">{turn.status}</output>
          {turn.text !== "" && <TalkBody text={turn.text} />}
          <ToolCalls calls={turn.calls} />
          <button
            type="button"
            className="button button-small turn-action"
            onClick={() => talk.stop(id)}
          >
            Stop
          </button>
        </div>
      </li>
    </>
  );
}

/** A turn that stopped before the model answered. */
function StoppedTurn({
  id,
  stop,
  change,
}: {
  id: string;
  stop: TurnStop;
  /** What it did before it stopped, if no answer shows that. */
  change: string | null;
}) {
  const { talk } = useServices();
  const [text, action] =
    stop.reason === "unanswered"
      ? ["Your message is saved, but it has no answer yet.", "Try again"]
      : stop.reason === "model_error"
        ? [
            `The model call failed: ${stop.error ?? "no reason given"}.`,
            "Try again",
          ]
        : ["The model took as many steps as one answer may.", "Go on"];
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
        {change !== null && <RunChange change={change} running={false} />}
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
  const { talk, models, bible, workspace } = useServices();
  const current = useStore(bible.state);
  const story = current.kind === "ready" ? current.story : null;
  const failed = useStore(talk.errors).has(id);
  const profile = useStore(models.agent);
  const needsModel = profile === null;
  const running = useStore(talk.running).has(id);
  const text = useStore(talk.unsent).get(id)?.text ?? "";
  const next = useStore(talk.nextTurns).get(id);
  const slipShown = useStore(talk.slips).get(id)?.kind === "next";
  const view = useStore(talk.views).get(id);
  const pending = view?.topic.pending;
  const savedModel = view
    ? view.scratchpad?.model
    : scope.kind === "scratchpad" && profile
      ? talk.defaults.get(profile.name, "plan").model
      : undefined;
  const setText = (value: string) => {
    talk.setUnsent(id, { text: value });
    const draft = talk.drafts.get().get(id);
    if (draft)
      workspace.commands.keepTab(composerTab(workspace.tabs.get(), draft));
  };
  const edits =
    next?.kind === "ready" ? nextTurnEdits(next.base, next.draft) : null;
  const blocked = talk.readOnly
    ? "This tab is read-only."
    : running && !view
      ? "Wait until your first message is saved."
      : pending && !running
        ? "Send the last message again first."
        : text.trim() === ""
          ? "Write something first."
          : edits?.isErr()
            ? "Fix what the model will see first."
            : null;
  // Only once there is something to lose: words, a chosen excerpt, or edits.
  const discards =
    view === undefined &&
    (text !== "" ||
      failed ||
      scope.kind === "passage" ||
      scope.kind === "scratchpad" ||
      nextEdited(next));
  // The talk service clears what is sent, and keeps what wasn't taken.
  const submit = async () => {
    if (!blocked) await send(text);
  };
  return (
    <div className="composer-entry">
      <TopicError id={id} />
      {scope.kind === "scratchpad" && (
        <div className="process-preview scratchpad-history">
          <p>
            Model:{" "}
            {next?.kind === "ready"
              ? next.draft.model || next.base.profileModel || "Server default"
              : profile
                ? savedModel || profile.model || "Server default"
                : "Not set up"}{" "}
            · {profile?.label ?? profile?.name ?? "No model"}
          </p>
          {!view && <p>There is no earlier conversation.</p>}
          <details>
            <summary>What was said before</summary>
            <pre>
              {JSON.stringify(view?.scratchpad?.history ?? [], null, 2)}
            </pre>
          </details>
        </div>
      )}
      {slipShown && <NextSlip id={id} next={next} />}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        <ComposerBox
          label={promptFor(scope, view !== undefined)}
          value={text}
          autoFocus={autoFocus}
          readOnly={talk.readOnly}
          onChange={setText}
          send={running ? "Add" : "Send"}
          blocked={blocked}
          shortcut={keys("⌘↩", "Ctrl+Enter")}
          ariaShortcut="Control+Enter Meta+Enter"
          actions={discards && !running && <DiscardDraft id={id} />}
        >
          <span className="composer-sees">{seesLine(scope, story)}</span>
          {needsModel && !talk.readOnly ? (
            <Link
              className="button button-ghost button-small"
              to="/settings"
              search={{ section: "defaults" }}
            >
              Set up a model
            </Link>
          ) : (
            <NextTurnAction
              id={id}
              className="button button-ghost button-small"
            />
          )}
        </ComposerBox>
      </form>
    </div>
  );
}
