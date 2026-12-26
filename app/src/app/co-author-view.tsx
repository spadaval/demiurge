/**
 * The co-author's sidebar (DESIGN.md, Co-author): the conversations, one of
 * them, and the message box, which names what the next message is about. It
 * stands beside every page and stays as it is while the page changes.
 */
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  Ellipsis,
  MessageSquarePlus,
  MessagesSquare,
  PanelRightClose,
  Pin,
  ReceiptText,
  Square,
  X,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type CallSoFar, createTeller, lookedLine } from "~/agent/doing";
import type { AgentTurn } from "~/agent/inspect";
import { closeOnEscape, nextTurnEdits } from "~/generate/agent-slip";
import { ContextViewer } from "~/generate/context-viewer";
import { activeModel, modelIds } from "~/generate/providers";
import type { Story } from "~/story/story";
import { isRaised } from "~/talk/inbox";
import {
  type ModelAuthor,
  subjectOf,
  type TalkMessage,
  type Topic,
  type TopicScope,
} from "~/talk/records";
import { sameScope, topicsOn } from "~/talk/scope";
import type { TopicView, TurnStop } from "~/talk/talk";
import type { BoxSubject } from "./co-author";
import {
  PassageQuote,
  SubjectIcon,
  SubjectLink,
  subjectName,
  useStoryNow,
} from "./co-author-parts";
import { ComposerBox } from "./composer";
import { useServices, useSlow, useStore } from "./hooks";
import { useRowRename } from "./inline-rename";
import { keys, MenuButton, useMenu } from "./menu";
import { useObjectMenu } from "./object-menus";
import { useReferences } from "./references";
import { ReplyText } from "./reply-text";
import { useRow } from "./row";
import { RunChange, useTopicRuns } from "./run-change";
import { subscribeEditor } from "./sources-model";
import { SYNC_WORDS } from "./sync-words";
import {
  type NextTurn,
  nextEdited,
  type RunningTurn,
  type Unfinished,
  unfinishedTalk,
} from "./talk";
import { useTitleKeys } from "./title-keys";
import { when } from "./when";
import "./co-author.css";

export const CO_AUTHOR_KEY = keys("⌘J", "Ctrl+J");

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

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

// ---------------------------------------------------------------- The frame

/** Its place beside the page. Closed, it is not there at all. */
export function CoAuthor() {
  const { coAuthor } = useServices();
  const { open } = useStore(coAuthor.state);
  return open ? <Sidebar /> : null;
}

/** Puts the caret back in the page the sidebar stands beside. */
export function focusThePage() {
  const page = document.querySelector(".pane");
  (
    page?.querySelector<HTMLElement>(".prose[contenteditable=true]") ??
    (page as HTMLElement | null)
  )?.focus({ preventScroll: true });
}

function Sidebar() {
  const { coAuthor, talk } = useServices();
  const { showing: active, list: isList, fresh } = useStore(coAuthor.state);
  const showing = isList ? null : (active ?? fresh);
  const topics = useStore(talk.topics);
  const raised = topics.filter(isRaised).length;
  // Neither has anything to show or to start until there is a model.
  const needsModel = useNeedsModel();
  const isBegun = [...useStore(talk.drafts).keys()].some((id) => id !== fresh);
  const isBare = needsModel && topics.length === 0 && !isBegun;
  const aside = useRef<HTMLElement>(null);
  const was = useRef(showing);
  // What had the focus went with the conversation or the list it was in. It
  // goes to the conversation opened, or back to the row it was opened from,
  // and not to a message box, which would bring up a phone's keyboard.
  useEffect(() => {
    const left = was.current;
    was.current = showing;
    if (left === showing || document.activeElement !== document.body) return;
    aside.current
      ?.querySelector<HTMLElement>(
        showing === null
          ? `[data-conversation="${CSS.escape(left ?? "")}"]`
          : ".thread-scroll",
      )
      ?.focus({ preventScroll: showing !== null });
  }, [showing]);
  return (
    <aside
      ref={aside}
      id="co-author"
      className="co-author"
      aria-label="Co-author"
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        // Out of a message to the conversation, whose head is one Tab back
        // however long it is, and out of anything else to the page.
        const messages = (event.target as Element).closest<HTMLElement>(
          ".thread-scroll",
        );
        if (messages && messages !== event.target)
          messages.focus({ preventScroll: true });
        else focusThePage();
      }}
    >
      <header className="co-author-head">
        <h2>Co-author</h2>
        {!isBare && (
          <>
            <button
              type="button"
              className="icon-button co-author-all"
              aria-label={
                raised > 0
                  ? `All conversations, ${raised} raised by the co-author`
                  : "All conversations"
              }
              title="All conversations"
              aria-pressed={isList}
              onClick={() => coAuthor.show(isList ? (active ?? fresh) : null)}
            >
              <MessagesSquare size={16} aria-hidden="true" />
              {raised > 0 && !isList && <span className="co-author-dot" />}
            </button>
            <button
              type="button"
              className="icon-button co-author-new"
              aria-label="New conversation"
              title="New conversation"
              disabled={talk.readOnly}
              onClick={() => coAuthor.begin()}
            >
              <MessageSquarePlus size={16} aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          className="icon-button co-author-hide"
          aria-label="Close the co-author"
          title={`Close (${CO_AUTHOR_KEY})`}
          onClick={() => coAuthor.setOpen(false)}
        >
          <PanelRightClose size={16} aria-hidden="true" />
        </button>
      </header>
      {showing === null ? (
        <Conversations key="list" fresh={fresh} />
      ) : (
        <Conversation key={showing} id={showing} />
      )}
    </aside>
  );
}

/**
 * Takes the caret when the writer asks for the co-author, which is the
 * message box's to take. Where there is none, what stands in its place takes
 * it, so that the key always comes in here and closes it from here.
 */
function useCaret(
  ref: RefObject<HTMLElement | null>,
  options: { readonly takes?: boolean; readonly within?: string } = {},
) {
  const { takes = true, within } = options;
  const { wantsCaret } = useServices().coAuthor;
  const isWanted = useStore(wantsCaret);
  useEffect(() => {
    if (!isWanted || !takes) return;
    wantsCaret.set(false);
    const to = within
      ? ref.current?.querySelector<HTMLElement>(within)
      : ref.current;
    to?.focus();
  }, [isWanted, takes, wantsCaret, within, ref]);
}

/** What waits to be sent or saved, by conversation. */
function useUnfinished(): ReadonlyMap<string, Unfinished> {
  const { talk } = useServices();
  useStore(talk.unsent);
  useStore(talk.nextTurns);
  return unfinishedTalk(talk);
}

/** What the message box names, kept in step with the page. */
function useSubject(id: string): BoxSubject {
  const { coAuthor, talk, workspace, scratchpad } = useServices();
  useStore(coAuthor.state);
  useStore(workspace.tabs);
  useStore(talk.nextTurns);
  useStore(talk.drafts);
  useStore(talk.topics);
  useStoryNow();
  const { editor } = useStore(scratchpad.state);
  const subject = coAuthor.subject(id);
  // An empty Scratchpad can't be asked about, and it may be typed in now.
  const [, setWritten] = useState(0);
  const watches = subject.page?.kind === "scratchpad";
  useEffect(() => {
    if (!editor || !watches) return;
    return subscribeEditor(editor, () => setWritten((n) => n + 1));
  }, [editor, watches]);
  return subject;
}

// ----------------------------------------------------------------- The list

/** Rows drawn at once. A world can have years of conversations. */
const ROWS = 40;

function ReadProblem() {
  const { talk, bible } = useServices();
  const readProblem = useStore(bible.error);
  const problem = useStore(talk.problem) ?? readProblem;
  return (
    problem && (
      <p className="co-author-problem" role="alert">
        {problem}{" "}
        <button
          type="button"
          className="text-action"
          onClick={() => void Promise.all([talk.refresh(), bible.refresh()])}
        >
          Try again
        </button>
      </p>
    )
  );
}

function Conversations({ fresh }: { fresh: string }) {
  const { talk, bible } = useServices();
  const topics = useStore(talk.topics);
  const subjects = useStore(talk.subjects);
  const unfinished = useUnfinished();
  const running = useStore(talk.running);
  const errors = useStore(talk.errors);
  const slip = useStore(talk.slips).get(fresh);
  const scroll = useRef<HTMLDivElement>(null);
  useCaret(scroll, { takes: talk.readOnly });
  const needsModel = useNeedsModel();
  const story = useStoryNow();
  const readProblem = useStore(bible.error);
  const problem = useStore(talk.problem) ?? readProblem;
  const { page: target } = useSubject(fresh);
  const on = new Set(
    target && target.kind !== "world"
      ? topicsOn(topics, subjects, target, story ?? undefined)
      : [],
  );
  const isOpen = (topic: Topic) => topic.status === "open";
  // What is being sent or saved goes by itself. The rest waits for the writer.
  const waiting = new Map(
    [...unfinished].filter(
      ([id, { message, isEdited }]) =>
        message !== "" || (isEdited ? !running.has(id) : errors.has(id)),
    ),
  );
  const isStored = new Set(topics.map(({ id }) => id));
  const begun = [...waiting].filter(([id]) => !isStored.has(id));
  // By the date each row shows, in every group.
  const all = [...topics].sort((a, b) => lastAt(b) - lastAt(a));
  const left = all.filter(({ id }) => waiting.has(id));
  const newest = all.filter(({ id }) => !waiting.has(id));
  const about = newest.filter((topic) => on.has(topic) && isOpen(topic));
  const rest = newest.filter((topic) => !on.has(topic) && isOpen(topic));
  const closed = newest.filter((topic) => !isOpen(topic));
  return (
    <>
      <div className="co-author-body">
        <div
          ref={scroll}
          className="co-author-scroll conversations"
          tabIndex={talk.readOnly ? -1 : undefined}
        >
          <ReadProblem />
          {waiting.size > 0 && (
            <ListSection name="Unfinished">
              {begun.map(([id, what]) => (
                <Begun key={id} id={id} what={what} />
              ))}
              {left.map((topic) => (
                <Row
                  key={topic.id}
                  topic={topic}
                  story={story}
                  isNamed={false}
                  waits={waitingFor(waiting.get(topic.id))}
                />
              ))}
            </ListSection>
          )}
          {target && about.length > 0 && (
            <Listed
              name={`About ${subjectName(story, target)}`}
              topics={about}
              story={story}
              // Words from the Scratchpad are said apart from all of it.
              {...(target.kind === "scratchpad" ? {} : { on: target })}
            />
          )}
          {rest.length > 0 && (
            <Listed
              name={about.length > 0 ? "Everything else" : "Conversations"}
              topics={rest}
              story={story}
            />
          )}
          {closed.length > 0 && (
            <details className="closed-conversations">
              <summary>
                Resolved and archived{" "}
                <span className="count">{closed.length}</span>
              </summary>
              <Listed topics={closed} story={story} />
            </details>
          )}
          {topics.length === 0 &&
            waiting.size === 0 &&
            !problem &&
            !needsModel && (
              <div className="co-author-empty">
                <p>
                  Ask about the page you are on, or say what to change in the
                  world and it is changed. You can take back what it did in one
                  step.
                </p>
                <p>
                  It reads what the message box names, and looks up the rest of
                  the world itself.
                </p>
              </div>
            )}
        </div>
        {slip?.kind === "next" && <NextSlip id={fresh} />}
      </div>
      {!talk.readOnly && <Composer id={fresh} view={undefined} />}
    </>
  );
}

function ListSection({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{name}</h3>
      <ol>{children}</ol>
    </section>
  );
}

function Listed({
  name,
  topics,
  story,
  on,
}: {
  name?: string;
  topics: readonly Topic[];
  story: Story | null;
  /** What they are all about, which the name says. */
  on?: TopicScope;
}) {
  const [count, setCount] = useState(ROWS);
  const rows = topics
    .slice(0, count)
    .map((topic) => (
      <Row
        key={topic.id}
        topic={topic}
        story={story}
        isNamed={on !== undefined && sameScope(topic.scope, on)}
      />
    ));
  const left = topics.length - count;
  return (
    <>
      {name === undefined ? (
        <ol>{rows}</ol>
      ) : (
        <ListSection name={name}>{rows}</ListSection>
      )}
      {left > 0 && (
        <button
          type="button"
          className="button button-ghost button-small"
          onClick={() => setCount(count + ROWS)}
        >
          Show {Math.min(left, ROWS)} more of {left}
        </button>
      )}
    </>
  );
}

/** What a conversation waits for, in the words of its row. */
function waitingFor(what: Unfinished | undefined): string | undefined {
  if (!what) return undefined;
  if (what.message !== "") return "Message not sent";
  return what.isEdited ? "What is sent was edited" : "New name not saved";
}

/** A conversation begun and not stored yet, by what is typed in it. */
function Begun({ id, what }: { id: string; what: Unfinished }) {
  const { coAuthor } = useServices();
  const story = useStoryNow();
  const { of } = useSubject(id);
  return (
    <li className="conversation-row">
      <button
        type="button"
        className="conversation-open"
        data-conversation={id}
        onClick={() => coAuthor.show(id, { focus: true })}
      >
        <span className="conversation-title">
          {what.message || "Nothing written yet"}
        </span>
        <span className="conversation-about">
          {subjectName(story, of)}
          {what.isEdited && " · what is sent was edited"}
        </span>
      </button>
    </li>
  );
}

/** When a conversation last went on, or was closed. */
const lastAt = (topic: Topic) => topic.closedAt ?? topic.updatedAt;

const Row = memo(function Row({
  topic,
  story,
  isNamed,
  waits,
}: {
  topic: Topic;
  story: Story | null;
  /** The list it is in says what it is about. */
  isNamed: boolean;
  /** What the writer left unfinished in it. */
  waits?: string | undefined;
}) {
  const { talk, coAuthor } = useServices();
  const doing = useStore(talk.running).get(topic.id)?.doing;
  const itemsFor = useObjectMenu();
  const menu = useMenu();
  const target = { kind: "topic", id: topic.id } as const;
  const rename = useRowRename(target);
  const canRename = !talk.readOnly && topic.status === "open";
  const items = () =>
    itemsFor(target, {
      at: "row",
      ...(canRename ? { rename: rename.start } : {}),
    });
  const about = [
    waits ?? null,
    isNamed ? null : subjectName(story, topic.scope),
    topic.startedBy.kind === "model"
      ? `raised by ${topic.startedBy.profile}`
      : null,
  ].filter((part) => part !== null);
  const at = lastAt(topic);
  const context = menu.context(topic.title, items);
  const { onKeyDown, ...row } = useRow<HTMLLIElement>(
    target,
    canRename && !rename.renaming ? rename.start : undefined,
  );
  return (
    <li
      {...row}
      className="conversation-row"
      data-raised={isRaised(topic) || undefined}
      onContextMenu={context.onContextMenu}
      onKeyDown={(event) => {
        onKeyDown(event);
        if (!event.defaultPrevented) context.onKeyDown(event);
      }}
    >
      {rename.renaming ? (
        rename.field(topic.title)
      ) : (
        <button
          type="button"
          className="conversation-open"
          data-conversation={topic.id}
          onClick={() => coAuthor.show(topic.id)}
        >
          <span className="conversation-title">{topic.title}</span>
          <span className="conversation-about">
            {doing ?? (
              <>
                {about.map((part) => (
                  <span key={part}>{part}</span>
                ))}
                <time
                  dateTime={new Date(at).toISOString()}
                  title={TIME.format(at)}
                >
                  {when(at)}
                </time>
              </>
            )}
          </span>
        </button>
      )}
      <MenuButton label={`Actions for ${topic.title}`} items={items} />
      {menu.node}
    </li>
  );
});

// --------------------------------------------------------- One conversation

function Conversation({ id }: { id: string }) {
  const { talk, coAuthor } = useServices();
  const view = useStore(talk.views).get(id);
  const isDraft = useStore(talk.drafts).has(id);
  const missing = useStore(talk.missing).has(id);
  const error = useStore(talk.readErrors).get(id);
  useEffect(() => {
    if (!isDraft) void talk.open(id);
  }, [talk, id, isDraft]);
  const unread = useRef<HTMLButtonElement>(null);
  const isUnread = view === undefined && !isDraft;
  useCaret(unread, {
    takes: isUnread && (missing || error !== undefined),
  });
  if (isUnread)
    return (
      <div className="co-author-body">
        {(missing || error) && (
          <div className="co-author-empty" role="alert">
            <p>{missing ? "This conversation is no longer here." : error}</p>
            <button
              ref={unread}
              type="button"
              className="button"
              onClick={() =>
                missing ? coAuthor.show(null) : void talk.open(id)
              }
            >
              {missing ? "All conversations" : "Try again"}
            </button>
          </div>
        )}
      </div>
    );
  return <Thread id={id} view={view} />;
}

/** Messages drawn at first, and added as the writer scrolls up to them. */
const MESSAGES = 24;

function Thread({ id, view }: { id: string; view: TopicView | undefined }) {
  const { talk } = useServices();
  const running = useStore(talk.running).get(id);
  const slip = useStore(talk.slips).get(id);
  const topic = view?.topic;
  const messages = view?.messages ?? NO_MESSAGES;
  const isOpen = topic === undefined || topic.status === "open";
  const body = useRef<HTMLDivElement>(null);
  const { first, earlier } = useEarlier(body, messages.length);
  const shown = messages.slice(first);
  useStaysAtEnd(body, running !== undefined);
  useCaret(body, { takes: !isOpen || talk.readOnly });
  return (
    <>
      {topic && <ThreadHead topic={topic} running={running !== undefined} />}
      <div className="co-author-body">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the arrow keys have to reach it */}
        <div className="co-author-scroll thread-scroll" ref={body} tabIndex={0}>
          <div className="thread">
            {!topic && !running && <ReadProblem />}
            {first > 0 && (
              <button
                type="button"
                className="button button-ghost button-small thread-earlier"
                onClick={earlier}
              >
                {plural(first, "earlier message")}
              </button>
            )}
            {topic && first === 0 && <PassageQuote scope={topic.scope} />}
            {view && topic ? (
              <Turns
                view={view}
                topic={topic}
                shown={shown}
                before={messages[first - 1]}
                running={running}
              />
            ) : null}
            {running && <RunningView turn={running} shown={messages.length} />}
            {running && !slip && <Doing id={id} />}
          </div>
        </div>
        {slip?.kind === "turn" && (
          <PastSlip id={id} message={messages[slip.message - 1]} />
        )}
        {slip?.kind === "next" && isOpen && <NextSlip id={id} />}
      </div>
      {!isOpen && topic ? (
        <Closed topic={topic} />
      ) : (
        !talk.readOnly && <Composer id={id} view={view} />
      )}
    </>
  );
}

const NO_MESSAGES: readonly TalkMessage[] = [];

/** Draws older messages as they are reached, with what is read kept still. */
function useEarlier(body: RefObject<HTMLDivElement | null>, count: number) {
  const [fromEnd, setFromEnd] = useState(MESSAGES);
  // New ones are drawn as well as those there already, not in place of them.
  const [known, setKnown] = useState(count);
  if (known !== count) {
    setKnown(count);
    if (known > 0 && count > known) setFromEnd(fromEnd + count - known);
  }
  const first = Math.max(0, count - fromEnd);
  const kept = useRef<{ message: Element; top: number } | null>(null);
  const earlier = useCallback(() => {
    const message = body.current?.querySelector(".turns > li");
    if (message)
      kept.current = { message, top: message.getBoundingClientRect().top };
    setFromEnd((now) => now + MESSAGES);
  }, [body]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the older ones are drawn
  useLayoutEffect(() => {
    const box = body.current;
    // By how far it moved, not by how much was added: the browser may have
    // moved the view along already.
    if (box && kept.current)
      box.scrollTop +=
        kept.current.message.getBoundingClientRect().top - kept.current.top;
    kept.current = null;
  }, [first, body]);
  useEffect(() => {
    const box = body.current;
    if (!box || first === 0) return;
    const onScroll = () => {
      if (box.scrollTop < 200) earlier();
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => box.removeEventListener("scroll", onScroll);
  }, [first, body, earlier]);
  return { first, earlier };
}

/**
 * Keeps the end of the conversation in sight as it grows, until the writer
 * scrolls up to read. What they send brings them back to the end.
 */
function useStaysAtEnd(
  body: RefObject<HTMLDivElement | null>,
  running: boolean,
) {
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const box = body.current;
    if (!box) return;
    const toEnd = () => {
      if (atEnd.current) box.scrollTop = box.scrollHeight;
    };
    // Only going up stops it. The text can grow between a scroll to the end and
    // that scroll's own event, which then finds itself short of the end.
    let last = box.scrollTop;
    const onScroll = () => {
      const isUp = box.scrollTop < last;
      last = box.scrollTop;
      if (box.scrollHeight - last - box.clientHeight < 48) atEnd.current = true;
      else if (isUp) atEnd.current = false;
    };
    // What a press opens is read from where it opens, not from its end.
    const onClick = (event: Event) => {
      if ((event.target as Element).closest("button, summary"))
        atEnd.current = false;
    };
    toEnd();
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("click", onClick, { capture: true });
    const forget = () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("click", onClick, { capture: true });
    };
    if (typeof ResizeObserver === "undefined") return forget;
    // The text grows, and the box shrinks under a phone's keyboard.
    const observer = new ResizeObserver(toEnd);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => {
      forget();
      observer.disconnect();
    };
  }, [body]);
  useLayoutEffect(() => {
    const box = body.current;
    if (!running || !box) return;
    atEnd.current = true;
    box.scrollTop = box.scrollHeight;
  }, [running, body]);
}

function ThreadHead({ topic, running }: { topic: Topic; running: boolean }) {
  const { talk, coAuthor } = useServices();
  const itemsFor = useObjectMenu();
  const unsent = useStore(talk.unsent).get(topic.id);
  const raised = useStore(talk.topics).some(isRaised);
  const isOpen = topic.status === "open";
  const typed = unsent?.renaming ? unsent.title : null;
  return (
    <div className="thread-head">
      <button
        type="button"
        className="icon-button"
        aria-label="Back to all conversations"
        title="All conversations"
        onClick={() => coAuthor.show(null)}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {/* Where the button that has it is out of the way. */}
        {raised && <span className="co-author-dot" />}
      </button>
      {/* A field can't end in an ellipsis, so a head of one line writes it. */}
      <div className="thread-name" data-title={typed ?? topic.title}>
        {isOpen ? (
          <TitleField topic={topic} typed={typed} />
        ) : (
          <h3 className="thread-title">{topic.title}</h3>
        )}
        {topic.startedBy.kind === "model" && (
          <p className="thread-meta">
            Raised by {topic.startedBy.profile}
            <span> · {DATE.format(topic.createdAt)}</span>
          </p>
        )}
      </div>
      <MenuButton
        label="Conversation actions"
        items={() => itemsFor({ kind: "topic", id: topic.id }, { at: "row" })}
        disabled={talk.readOnly || running}
      />
    </div>
  );
}

function TitleField({ topic, typed }: { topic: Topic; typed: string | null }) {
  const { talk, coAuthor } = useServices();
  const type = (title: string) =>
    talk.setUnsent(topic.id, { title, renaming: true });
  const on = useTitleKeys({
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
      coAuthor.wantsCaret.set(true);
      return true;
    },
  });
  return (
    // A textarea, so a long title wraps instead of running out of its field.
    <textarea
      className="bare-field thread-title"
      aria-label="Title"
      placeholder="Untitled conversation"
      rows={1}
      value={typed ?? topic.title}
      readOnly={talk.readOnly}
      onChange={(event) => type(event.target.value.replace(/\n+/g, " "))}
      onFocus={on.onFocus}
      onBlur={on.onBlur}
      onKeyDown={on.onKeyDown}
    />
  );
}

function Closed({ topic }: { topic: Topic }) {
  const { talk } = useServices();
  // Closing asks for it to be finished first. Another device can't know.
  const isUnfinished = useUnfinished().has(topic.id);
  return (
    <footer className="co-author-foot thread-closed">
      <Failure id={topic.id} />
      <p>
        {topic.status === "resolved" ? "Resolved" : "Archived"}{" "}
        {DATE.format(topic.closedAt ?? topic.updatedAt)}
        {isUnfinished &&
          ". You left something unfinished here. Reopen it to go on."}
      </p>
      <button
        type="button"
        className="button"
        disabled={talk.readOnly}
        onClick={() => void talk.setStatus(topic.id, "open")}
      >
        Reopen
      </button>
    </footer>
  );
}

// ---------------------------------------------------------------- The turns

const NO_CALLS: readonly CallSoFar[] = [];
/** Between two answers, long enough to say when the second one came. */
const A_WHILE = 60 * 60 * 1000;

/** The model that wrote a message, by the name the writer gave it. */
const voiceOf = (message: TalkMessage | undefined) =>
  message?.author.kind === "model" ? message.author.profile : null;

function Turns({
  view,
  topic,
  shown,
  before,
  running,
}: {
  view: TopicView;
  topic: Topic;
  shown: readonly TalkMessage[];
  /** The message before the first one shown. */
  before: TalkMessage | undefined;
  running: RunningTurn | undefined;
}) {
  const runs = useTopicRuns(view, shown, running !== undefined);
  const story = useStoryNow();
  const answered = new Set(shown.map((message) => runs.of(message)));
  let timed = Number.NEGATIVE_INFINITY;
  let last: TopicScope =
    before?.author.kind === "human" ? subjectOf(topic, before) : topic.scope;
  const isRunning = running !== undefined;
  return (
    <ol className="turns" aria-label="Messages">
      {shown.map((message, i) => {
        const of = subjectOf(topic, message);
        const isWriter = message.author.kind === "human";
        const moved = isWriter && !sameScope(of, last);
        if (isWriter) last = of;
        const change = runs.of(message);
        // The time is news after a while, and at the end.
        const isTimed =
          !isWriter &&
          (message === shown.at(-1) || message.createdAt - timed > A_WHILE);
        if (!isWriter) timed = message.createdAt;
        return (
          <Turn
            key={message.id}
            id={topic.id}
            message={message}
            about={moved || (isWriter && message.about) ? of : null}
            change={change}
            calls={(change && runs.calls.get(change)) || NO_CALLS}
            isNewVoice={voiceOf(message) !== voiceOf(shown[i - 2])}
            isTimed={isTimed}
            running={isRunning}
            story={story}
          />
        );
      })}
      {!running && view.stop && (
        <Stopped
          id={topic.id}
          stop={view.stop}
          change={answered.has(runs.last) ? null : runs.last}
        />
      )}
    </ol>
  );
}

const Turn = memo(function Turn({
  id,
  message,
  about,
  change,
  calls,
  isNewVoice,
  isTimed,
  running,
  story,
}: {
  id: string;
  message: TalkMessage;
  /** What it is about, where that has to be said. */
  about: TopicScope | null;
  /** The agent run that wrote it, as the change log knows it. */
  change: string | null;
  calls: readonly CallSoFar[];
  /** Another model than wrote the answer before it. */
  isNewVoice: boolean;
  /** Its foot says when it was. */
  isTimed: boolean;
  running: boolean;
  story: Story | null;
}) {
  const { author } = message;
  if (author.kind === "human")
    return <Said text={message.body} about={about} at={message.createdAt} />;
  return (
    <li className="turn-reply">
      <span className="visually-hidden">Co-author:</span>
      <Looked calls={calls} story={story} />
      <ReplyText text={message.body} story={story} />
      {message.endedByRemoval && (
        <p className="co-author-note">
          It removed something this conversation was reading, so it stopped
          there.
        </p>
      )}
      {change !== null && <RunChange change={change} running={running} />}
      <TurnFoot
        id={id}
        message={message}
        author={author}
        isNewVoice={isNewVoice}
        isTimed={isTimed}
      />
    </li>
  );
});

/** What the writer said, with what it was about under it. */
function Said({
  text,
  about,
  at,
}: {
  text: string;
  about: TopicScope | null;
  at?: number;
}) {
  return (
    <li
      className="turn-said"
      title={at === undefined ? undefined : TIME.format(at)}
    >
      <span className="visually-hidden">You:</span>
      <p>{text}</p>
      {about && (
        <>
          <PassageQuote scope={about} />
          <SubjectLink of={about} />
        </>
      )}
    </li>
  );
}

/** What a turn read, in one line. What it changed has a list of its own. */
function Looked({
  calls,
  story,
}: {
  calls: readonly CallSoFar[];
  story: Story | null;
}) {
  const teller = createTeller(() => story);
  const line = lookedLine(
    calls.flatMap((call) => {
      const deed = teller.tell(call);
      return deed ? [deed] : [];
    }),
  );
  return line === "" ? null : <p className="turn-looked">{line}</p>;
}

function TurnFoot({
  id,
  message,
  author,
  isNewVoice,
  isTimed,
}: {
  id: string;
  message: TalkMessage;
  author: ModelAuthor;
  isNewVoice: boolean;
  isTimed: boolean;
}) {
  const { talk } = useServices();
  const slip = useStore(talk.slips).get(id);
  const isOpen = slip?.kind === "turn" && slip.message === message.index;
  return (
    <p className="turn-foot" title={TIME.format(message.createdAt)}>
      {isNewVoice && <span>{author.profile}</span>}
      {isTimed && (
        <time dateTime={new Date(message.createdAt).toISOString()}>
          {TIME.format(message.createdAt)}
        </time>
      )}
      {author.requestId !== null && (
        <button
          type="button"
          className="text-action"
          aria-expanded={isOpen}
          onClick={() =>
            talk.showSlip(
              id,
              isOpen ? null : { kind: "turn", message: message.index },
            )
          }
        >
          What was sent
        </button>
      )}
    </p>
  );
}

/** Steps shown while it works; those before them are counted. */
const STEPS = 6;

function RunningView({ turn, shown }: { turn: RunningTurn; shown: number }) {
  const story = useStoryNow();
  const steps = turn.steps.slice(-STEPS);
  const earlier = turn.steps.length - steps.length;
  return (
    <ol className="turns" aria-label="Now">
      {turn.message !== null && shown <= turn.after && (
        <Said text={turn.message} about={turn.about ?? null} />
      )}
      {(steps.length > 0 || turn.text !== "") && (
        <li className="turn-reply" aria-busy="true">
          {steps.length > 0 && (
            <ul className="turn-steps">
              {earlier > 0 && <li>{plural(earlier, "step")} before this</li>}
              {steps.map((step, i) => (
                <li key={`${earlier + i} ${step}`}>{step}</li>
              ))}
            </ul>
          )}
          {turn.text !== "" && <ReplyText text={turn.text} story={story} />}
        </li>
      )}
    </ol>
  );
}

/** A turn that stopped before it was answered. */
function Stopped({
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
      ? ["Your message is saved, and has no answer yet.", "Try again"]
      : stop.reason === "model_error"
        ? ["The model didn’t answer. Your message is saved.", "Try again"]
        : ["It took as many steps as one answer may.", "Go on"];
  return (
    <li className="turn-reply">
      {change !== null && <RunChange change={change} running={false} />}
      <div className="turn-stopped" role="alert">
        <p>{text}</p>
        {stop.error && <p className="turn-stopped-why">{stop.error}</p>}
        <button
          type="button"
          className="button button-small"
          disabled={talk.readOnly}
          onClick={() => void talk.resume(id)}
        >
          {action}
        </button>
      </div>
    </li>
  );
}

// ------------------------------------------------------------ What was sent

/** What is sent or was sent, over the conversation it belongs to. */
function Slip({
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
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes it from anywhere in it, its own focus included
    <div
      ref={ref}
      className="co-author-slip agent-slip"
      tabIndex={-1}
      onKeyDown={closeOnEscape(onClose)}
    >
      {children}
    </div>
  );
}

function SlipProblem({
  problem,
  onClose,
}: {
  problem: string;
  onClose: () => void;
}) {
  return (
    <section className="context-viewer" aria-label="What is sent">
      <header className="context-viewer-header">
        <div className="request-slip-head">
          <h2 className="request-slip-title">What is sent</h2>
          <button
            type="button"
            className="icon-button request-slip-close"
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      <p className="context-viewer-note">{problem}</p>
    </section>
  );
}

function PastSlip({
  id,
  message,
}: {
  id: string;
  message: TalkMessage | undefined;
}) {
  const { talk } = useServices();
  const references = useReferences();
  const author = message?.author.kind === "model" ? message.author : null;
  const [turn, setTurn] = useState<
    { ok: true; turn: AgentTurn } | { ok: false; problem: string } | null
  >(null);
  useEffect(() => {
    if (!author) return;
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
  const close = () => talk.showSlip(id, null);
  if (!author || (turn === null && !slow)) return null;
  return (
    <Slip onClose={close}>
      {turn === null ? (
        <SlipProblem problem={SYNC_WORDS.fetching} onClose={close} />
      ) : turn.ok ? (
        <ContextViewer
          kind="turn"
          title={`Turn ${turn.turn.run.index}`}
          turn={turn.turn}
          profileLabel={author.profile}
          onOpen={references.open}
          describe={references.describe}
          onClose={close}
        />
      ) : (
        <SlipProblem problem={turn.problem} onClose={close} />
      )}
    </Slip>
  );
}

function NextSlip({ id }: { id: string }) {
  const { talk } = useServices();
  const running = useStore(talk.running).has(id);
  const next: NextTurn | undefined = useStore(talk.nextTurns).get(id);
  const slip = useStore(talk.slips).get(id);
  const close = () => talk.showSlip(id, null);
  if (next === undefined) return null;
  return (
    <Slip onClose={close}>
      {next.kind === "ready" ? (
        <ContextViewer
          kind="next"
          openModel={slip?.kind === "next" && !!slip.model}
          target={next.target}
          base={next.base}
          draft={next.draft}
          onDraftChange={(draft) => talk.setNextDraft(id, draft)}
          disabled={running || talk.readOnly}
          onClose={close}
        />
      ) : (
        <SlipProblem problem={next.message} onClose={close} />
      )}
    </Slip>
  );
}

// ---------------------------------------------------------- The message box

function Failure({ id }: { id: string }) {
  const { talk } = useServices();
  const error = useStore(talk.errors).get(id);
  if (error === undefined) return null;
  return (
    <p className="co-author-problem" role="alert">
      {error}{" "}
      <button
        type="button"
        className="text-action"
        onClick={() => talk.dismissError(id)}
      >
        Dismiss
      </button>
    </p>
  );
}

/**
 * One line for what it does now, with Stop. It stands under the turn it is
 * about, and at the edge of the conversation while that turn is out of sight.
 */
function Doing({ id }: { id: string }) {
  const { talk } = useServices();
  const turn = useStore(talk.running).get(id);
  if (!turn) return null;
  return (
    <div className="doing">
      <p>{turn.doing}</p>
      <button
        type="button"
        className="button button-small"
        onClick={() => talk.stop(id)}
      >
        <Square size={12} fill="currentColor" aria-hidden="true" />
        Stop
      </button>
    </div>
  );
}

/** What the next message is about, and whether it goes with the page. */
function SubjectChip({ id }: { id: string }) {
  const { coAuthor } = useServices();
  const story = useStoryNow();
  const { mode, of, page, off, held } = useSubject(id);
  const name = subjectName(story, of);
  const isPinned = mode === "pinned";
  const isWorld = of.kind === "world";
  return (
    <span className="subject" data-pinned={isPinned || undefined}>
      <span
        className="subject-chip"
        title={
          held
            ? "You edited what is sent for this, so this message stays about it."
            : isPinned
              ? `Pinned: stays about ${name} on every page`
              : page === null
                ? "This page is nothing a message can be about."
                : "Follows the page you are on"
        }
      >
        <SubjectIcon of={of} />
        <span className="subject-name">
          <span className="visually-hidden">
            {isPinned ? "Pinned to " : "About "}
          </span>
          {name}
        </span>
        {!held && !isWorld && (
          <button
            type="button"
            aria-label={`Take ${name} off this message`}
            title="Take it off, and ask about the whole world"
            onClick={() => coAuthor.setPage(id, false)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </span>
      {off && !held && page !== null && (
        <button
          type="button"
          className="text-action subject-back"
          aria-label={`Add ${subjectName(story, page)}`}
          title={`Ask about ${subjectName(story, page)} again`}
          onClick={() => coAuthor.setPage(id, true)}
        >
          Add this page
        </button>
      )}
      {/* About the whole world, it is that on every page already. */}
      {!held && (isPinned || !isWorld) && (
        <button
          type="button"
          className="icon-button"
          aria-pressed={isPinned}
          aria-label={isPinned ? "Pinned" : "Pin"}
          title={
            isPinned
              ? "Unpin, and follow the page you are on"
              : `Pin to ${name}, whatever page you go to`
          }
          onClick={() => (isPinned ? coAuthor.follow(id) : coAuthor.pin(id))}
        >
          <Pin
            size={16}
            fill={isPinned ? "currentColor" : "none"}
            aria-hidden="true"
          />
        </button>
      )}
    </span>
  );
}

/** Whether there is no model yet that could answer. */
function useNeedsModel(): boolean {
  const { talk, models } = useServices();
  return useStore(models.agent) === null && !talk.readOnly;
}

/** Where the message box will be, until there is a model to write to. */
function NeedsModel({ id, isAlone }: { id: string; isAlone: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useCaret(ref, { takes: isAlone, within: "a" });
  return (
    <footer ref={ref} className="co-author-foot needs-model">
      {isAlone && <Failure id={id} />}
      <p>
        With a model set up, the co-author answers questions about your world
        and changes it for you.
      </p>
      <Link className="button" to="/settings" search={{ section: "defaults" }}>
        Set up a model
      </Link>
    </footer>
  );
}

function Composer(props: { id: string; view: TopicView | undefined }) {
  const needsModel = useNeedsModel();
  const left = useUnfinished().get(props.id);
  if (!needsModel) return <Box {...props} />;
  // What was written before the model went can still be read and let go of.
  const isLeft = left !== undefined && (left.message !== "" || left.isEdited);
  return (
    <>
      <NeedsModel id={props.id} isAlone={!isLeft} />
      {isLeft && <Box {...props} />}
    </>
  );
}

/** Session choices use the same draft and scope as What is sent. Only
 * models on the active provider can run in this conversation. */
function ComposerModel({
  id,
  view,
}: {
  id: string;
  view: TopicView | undefined;
}) {
  const { talk, models } = useServices();
  const catalog = useStore(models.providers);
  const profile = useStore(models.agent);
  const running = useStore(talk.running).has(id);
  const next = useStore(talk.nextTurns).get(id);
  const menu = useMenu();
  if (!profile) return null;
  const source = activeModel(catalog.roles.agent)?.provider;
  const provider = catalog.providers.find((p) => p.name === source);
  const override =
    running && view?.topic.pending
      ? view.topic.pending.request.model
      : next?.kind === "ready"
        ? next.draft.model.trim()
        : view?.sessionModel === undefined
          ? talk.defaults.get(profile.name, "plan").model
          : view.sessionModel;
  const model = override || profile.model || "";
  const name = model || "Server default";
  const label = `Model, ${name}`;
  async function open(button: HTMLButtonElement, narrow: boolean) {
    if (
      !(await talk.prepareModel(id)) ||
      !button.isConnected ||
      talk.running.get().has(id)
    )
      return;
    const choices = new Set([
      profile?.model ?? "",
      ...(provider ? modelIds(provider) : []),
      model,
    ]);
    const items = [...choices]
      .filter((value) => value || !profile?.model)
      .map((value) => ({
        label: value || "Server default",
        checked: value === model,
        run() {
          if (value === model) return;
          const current = talk.nextTurns.get().get(id);
          if (current?.kind !== "ready" || talk.running.get().has(id)) return;
          talk.setNextDraft(id, {
            ...current.draft,
            model: value === profile?.model ? "" : value,
          });
        },
      }));
    menu.openUnder(button, narrow ? "Message actions" : label, [
      { kind: "heading", label: "Model" },
      ...items,
      {
        label: "Other model…",
        run: () => talk.showSlip(id, { kind: "next", model: true }),
      },
    ]);
  }
  return (
    <>
      <button
        type="button"
        className="button button-small button-ghost composer-model"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        disabled={running}
        onClick={(e) => void open(e.currentTarget, false)}
      >
        <span>{name.split("/").at(-1) || name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-button composer-actions"
        aria-label="Message actions"
        title={label}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        disabled={running}
        onClick={(e) => void open(e.currentTarget, true)}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {menu.node}
    </>
  );
}

function Box({ id, view }: { id: string; view: TopicView | undefined }) {
  const { talk, coAuthor } = useServices();
  const failed = useStore(talk.errors).has(id);
  const running = useStore(talk.running).has(id);
  const text = useStore(talk.unsent).get(id)?.text ?? "";
  const next = useStore(talk.nextTurns).get(id);
  const slip = useStore(talk.slips).get(id);
  const draft = useStore(talk.drafts).get(id);
  const { mode } = useSubject(id);
  const needsModel = useNeedsModel();
  const isEdited = nextEdited(next);
  const edits =
    next?.kind === "ready" ? nextTurnEdits(next.base, next.draft) : null;
  const blocked = talk.readOnly
    ? "This tab is read-only."
    : needsModel
      ? "Set up a model first."
      : running && !view
        ? "Wait until your first message is saved."
        : view?.topic.pending && !running
          ? "Send the last message again first."
          : text.trim() === ""
            ? "Write something first."
            : edits?.isErr()
              ? "Fix what is sent first."
              : null;
  const form = useRef<HTMLFormElement>(null);
  const submit = () => {
    if (blocked) return;
    // A first message opens its conversation, whose box is another one.
    const had = form.current?.contains(document.activeElement);
    void coAuthor.say(id, text);
    if (!view && had && document.activeElement?.matches("textarea"))
      coAuthor.wantsCaret.set(true);
  };
  useCaret(form, { within: "textarea" });
  // Only once there is something to lose.
  const discards =
    draft !== undefined &&
    !running &&
    (text !== "" || failed || isEdited || draft.kind === "passage");
  return (
    <footer className="co-author-foot">
      <Failure id={id} />
      {/* What is sent covers the turn it would stand under. */}
      {slip && <Doing id={id} />}
      {draft && mode === "pinned" && <PassageQuote scope={draft} />}
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
      >
        <ComposerBox
          label={
            running
              ? "Add to what it is doing"
              : view
                ? "Reply, or say what to change"
                : "Ask, or say what to change"
          }
          value={text}
          readOnly={talk.readOnly}
          onChange={(value) => talk.setUnsent(id, { text: value })}
          send={running ? "Add" : "Send"}
          blocked={blocked}
          shortcut={keys("⌘↩", "Ctrl+Enter")}
          ariaShortcut="Control+Enter Meta+Enter"
          actions={
            <>
              <ComposerModel id={id} view={view} />
              {discards && (
                <button
                  type="button"
                  className="button button-ghost button-small"
                  onClick={() => coAuthor.discard(id)}
                >
                  Discard
                </button>
              )}
              <button
                type="button"
                className="button button-ghost button-small composer-sent"
                aria-label={isEdited ? "What is sent, edited" : undefined}
                aria-expanded={slip?.kind === "next"}
                data-edited={isEdited || undefined}
                onClick={() =>
                  talk.showSlip(
                    id,
                    slip?.kind === "next" ? null : { kind: "next" },
                  )
                }
              >
                <ReceiptText size={16} aria-hidden="true" />
                What is sent
              </button>
            </>
          }
        >
          <SubjectChip id={id} />
        </ComposerBox>
      </form>
    </footer>
  );
}

// ------------------------------------------------------------ Read out loud

/** How long a line has to stand before it is worth reading out. */
const SETTLED = 1200;

/**
 * Tells a screen reader what the co-author is doing and when it is done. It
 * says a line once it has stood a moment, and never the reply as it streams.
 * It is there whether or not the sidebar is.
 */
export function CoAuthorStatus() {
  const { talk } = useServices();
  const running = useStore(talk.running);
  const [said, say] = useState("");
  const now = [...running.entries()].at(-1);
  const id = now?.[0] ?? null;
  const line = now?.[1].doing ?? "";
  const worked = useRef<string | null>(null);
  useEffect(() => {
    const before = worked.current;
    worked.current = id;
    if (id === null) {
      if (before === null) return;
      const isCut =
        talk.errors.get().has(before) ||
        talk.views.get().get(before)?.stop != null;
      say(
        isCut
          ? "The co-author stopped before it was done."
          : "The co-author is done.",
      );
      return;
    }
    const timer = setTimeout(() => say(line), before === null ? 0 : SETTLED);
    return () => clearTimeout(timer);
  }, [talk, id, line]);
  return (
    <output className="visually-hidden" aria-live="polite">
      {said}
    </output>
  );
}
