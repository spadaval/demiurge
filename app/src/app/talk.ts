import { activeStory } from "~/story/trash";
/**
 * Talk pages as the app shows them: the world's topics and story bible (for
 * scope names and the World inbox), topics started but not yet stored, the
 * turn running in each topic, and what each command came to. The commands
 * are `talk/talk.ts`'s; this keeps what the views read in stores.
 */

import { err, ok, type Result } from "neverthrow";
import type { AgentDefaultsStore } from "~/agent/defaults";
import { type CallSoFar, createTeller, type Deed } from "~/agent/doing";
import { type AgentTurn, sessionTurns } from "~/agent/inspect";
import type { NextTurnEdits } from "~/agent/next-turn";
import { loadSessionLog, stepRecordId } from "~/agent/records";
import type { AgentEvent } from "~/agent/runner";
import {
  type NextTurnBase,
  type NextTurnDraft,
  nextTurnDraft,
  nextTurnEdits,
  type SlipTarget,
} from "~/generate/agent-slip";
import { labelOf, type ProfileStore } from "~/generate/profile";
import { buildRequest } from "~/llm/client";
import type { Fetch } from "~/llm/types";
import type { StorageAdapter } from "~/storage/types";
import { loadStory } from "~/story/store";
import type { Story } from "~/story/story";
import {
  createSubjectReader,
  type ModelAuthor,
  type Topic,
  type TopicScope,
  type TopicStatus,
  type TopicSubjects,
} from "~/talk/records";
import { findTopicPrompt, firstMessageTitle, passageStale } from "~/talk/scope";
import {
  createTalk,
  describeTalkError,
  type Talk,
  type TalkError,
  type TalkOptions,
  type TopicView,
  type TurnOptions,
  type TurnOutcome,
} from "~/talk/talk";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import { createPendingEdits } from "./pending-edits";

/** What the running turn of a topic has done so far. */
export interface RunningTurn {
  /** The writer's message the turn answers; null when trying a turn again. */
  readonly message: string | null;
  /**
   * How many messages the topic held when the turn began. The writer's
   * message is shown from here until a loaded view holds more than this,
   * which means it has been stored and shows as a turn of its own.
   */
  readonly after: number;
  /** What `message` is about, when that isn't what the conversation is. */
  readonly about?: TopicScope;
  /** What it does now: `Reading Mara Vance…` (`agent/doing.ts`). */
  readonly doing: string;
  /** What it has done, in the order it did it: `Read Mara Vance`. */
  readonly steps: readonly string[];
  /** The model's text so far, streamed. */
  readonly text: string;
}

/** A topic's unsent writing. */
export interface Unsent {
  readonly title: string;
  readonly renaming?: boolean;
  readonly text: string;
}

const NOTHING_UNSENT: Unsent = { title: "", text: "" };

/**
 * The agent slip open on a topic sheet, in its gloss column: a past model
 * turn's (by the message's index) or the next turn's, beside the composer.
 * One at a time; it stays open while the writer follows its references.
 */
export type TopicSlip =
  | { kind: "turn"; message: number }
  | { kind: "next"; model?: boolean };

/** What a message is about, settled when the writer presses Send. */
export interface MessageSubject {
  /** What a conversation begun with it is about. */
  readonly scope: TopicScope;
  /** What the message is about, when that isn't its conversation's scope. */
  readonly about?: TopicScope;
}

/** The next-turn slip's request and the writer's edits of it. */
export type NextTurn =
  | {
      kind: "ready";
      /** What the request was read for. */
      subject: MessageSubject;
      base: NextTurnBase;
      target: SlipTarget;
      draft: NextTurnDraft;
    }
  /** It can't be read now (no model is set up, say): why. */
  | { kind: "problem"; message: string };

export interface AppTalkOptions {
  readonly beforeContext?: TalkOptions["beforeContext"];
  readonly prose?: TalkOptions["prose"];
  readonly scripts?: TalkOptions["scripts"];
  readonly rules?: TalkOptions["rules"];
  /** The workspace's connected storage. */
  readonly storage: StorageAdapter;
  /** `storage` for showing a request or session, which may be fetched. */
  readonly behindText?: StorageAdapter;
  readonly profile: ProfileStore;
  /** What a topic's new agent session starts with (`agent/defaults.ts`). */
  readonly defaults: AgentDefaultsStore;
  /**
   * What the message now being sent in `id` is about. It has to look at the
   * page before it waits for anything, because the writer may go on to
   * another. Without it a message is about its conversation's scope.
   */
  readonly subject?: (id: string) => Promise<Result<MessageSubject, string>>;
  readonly readOnly: boolean;
  readonly fetch?: Fetch;
  readonly now?: () => number;
  readonly newId?: () => string;
}

export interface AppTalk {
  /** Topic changes that can run independently of a model turn. */
  hasPendingEdits(): boolean;
  readonly readOnly: boolean;
  /**
   * The profile defaults new topic sessions start from, which Settings
   * edits (`agent/defaults.ts`).
   */
  readonly defaults: AgentDefaultsStore;
  /** Every stored topic, newest first. */
  readonly topics: Store<readonly Topic[]>;
  /** What their messages are about, for `topicsOn`. */
  readonly subjects: Store<TopicSubjects>;
  /** Finishes indexing the messages of the topics listed so far. */
  subjectsReady(): Promise<void>;
  /** The story bible as last read; null until read or when it can't be. */
  readonly story: Store<Story | null>;
  /** Conversations begun and not sent yet, by ID: what each is about. */
  readonly drafts: Store<ReadonlyMap<string, TopicScope>>;
  /** Missing topic IDs are distinguished from failed reads. */
  readonly missing: Store<ReadonlySet<string>>;
  readonly readErrors: Store<ReadonlyMap<string, string>>;
  /**
   * Unsent messages and inline renames, kept for this world session. Only
   * discarding one clears it. Never stored.
   */
  readonly unsent: Store<ReadonlyMap<string, Unsent>>;
  setUnsent(id: string, change: Partial<Unsent>): void;
  /** Each opened topic as last loaded. */
  readonly views: Store<ReadonlyMap<string, TopicView>>;
  readonly running: Store<ReadonlyMap<string, RunningTurn>>;
  /** What the last command on a topic failed with, for the writer. */
  readonly errors: Store<ReadonlyMap<string, string>>;
  /** A failure reading the topics or the bible. */
  readonly problem: Store<string | null>;
  /** Reads the topics and the bible again. */
  refresh(): Promise<void>;
  /** Loads a stored topic's view. */
  open(id: string): Promise<void>;
  /** A topic about `scope`, not stored until its first message; its ID. */
  draft(scope: TopicScope): string;
  /** Makes a draft about something else, with what is typed in it. */
  rescope(id: string, scope: TopicScope): void;
  /**
   * What the next message is about whatever page is open: the writer edited
   * the context it was read with. Null while it goes by the page.
   */
  heldSubject(id: string): MessageSubject | null;
  /** Reads the next turn again, if it is being looked at or was edited. */
  refreshNext(id: string): Promise<void>;
  /** Forgets a draft, and what was typed and not sent. */
  discardDraft(id: string): void;
  /** Stores a drafted topic with its first message and runs the model's turn. */
  start(
    id: string,
    title: string,
    message: string,
    onStored?: () => void,
  ): Promise<boolean>;
  /**
   * Sends the writer's message. During a turn it is added to that turn, and
   * this resolves once it is stored.
   */
  send(id: string, message: string): Promise<boolean>;
  /** Tries a stopped turn again. */
  resume(id: string): Promise<void>;
  /** Stops the running turn. */
  stop(id: string): void;
  /** Resolves to why it was refused, or null. */
  rename(id: string, title: string): Promise<string | null>;
  /** Whether a new title for `id` has yet to be saved or refused. */
  savingTitle(id: string): boolean;
  setStatus(id: string, status: TopicStatus): Promise<void>;
  dismissError(id: string): void;
  /**
   * Whether a passage topic's anchor has gone stale: its block is gone from
   * the scene's document, or no longer holds the quoted text.
   */
  passageStale(scope: TopicScope): Promise<boolean>;
  /** The agent slip open on each topic's sheet. */
  readonly slips: Store<ReadonlyMap<string, TopicSlip>>;
  /** Opens a slip on topic `id`'s sheet, or with null puts it away. */
  showSlip(id: string, slip: TopicSlip | null): void;
  /**
   * Each topic's next turn as its slip shows it, read when the slip opens.
   * The writer's edits are sent with the composer's next Send, and kept
   * until then even while the slip is put away.
   */
  readonly nextTurns: Store<ReadonlyMap<string, NextTurn>>;
  setNextDraft(id: string, draft: NextTurnDraft): void;
  /** Read the next request only when opening the model menu. */
  prepareModel(id: string): Promise<boolean>;
  /** A model turn's request and trace, as stored, for its slip. */
  loadTurn(author: ModelAuthor): Promise<Result<AgentTurn, string>>;
}

/**
 * `draft` moved from `before` to `after` (a turn ran, or a new topic was
 * renamed): a field the writer hadn't edited takes the new value, and an
 * edited one is kept. An edited context keeps the packet it was edited
 * from, which is what the run records it as a revision of.
 */
function rebase(
  before: NextTurnBase,
  after: NextTurnBase,
  draft: NextTurnDraft,
): { base: NextTurnBase; draft: NextTurnDraft } {
  const was = nextTurnDraft(before);
  const now = nextTurnDraft(after);
  const keep = <K extends "systemPrompt" | "model" | "sampler" | "context">(
    key: K,
  ) => (draft[key] === was[key] ? now[key] : draft[key]);
  const edited = draft.context !== was.context;
  return {
    base: edited ? { ...after, packet: before.packet } : after,
    draft: {
      ...draft,
      systemPrompt: keep("systemPrompt"),
      model: keep("model"),
      sampler: keep("sampler"),
      context: edited ? draft.context : now.context,
    },
  };
}

const THINKING = "Thinking…";
const REPLYING = "Writing a reply…";
const IDLE: RunningTurn = {
  message: null,
  after: 0,
  doing: THINKING,
  steps: [],
  text: "",
};
/**
 * How long streamed text is gathered before it is shown. Each piece shown
 * draws the conversation again, beside a page the writer may be typing in.
 */
const GATHER = 60;

/** Whether the writer edited the context, which ties it to its subject. */
const contextEdited = (next: NextTurn | undefined) =>
  next?.kind === "ready" &&
  next.draft.context !== nextTurnDraft(next.base).context;

export function createAppTalk(options: AppTalkOptions): AppTalk {
  const topicEdits = createPendingEdits();
  const { storage, profile } = options;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const talk: Talk = createTalk({
    storage,
    ...(options.beforeContext ? { beforeContext: options.beforeContext } : {}),
    ...(options.prose ? { prose: options.prose } : {}),
    ...(options.scripts ? { scripts: options.scripts } : {}),
    ...(options.rules ? { rules: options.rules } : {}),
    defaults: options.defaults,
    model: () => {
      const current = profile.get();
      return current === null
        ? null
        : {
            binding: {
              profile: current,
              stream: true,
            },
            label: labelOf(current),
          };
    },
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  const topics = createStore<readonly Topic[]>([]);
  const subjects = createStore<TopicSubjects>(new Map());
  const readSubjects = createSubjectReader(storage);
  const story = createStore<Story | null>(null);
  const drafts = createStore<ReadonlyMap<string, TopicScope>>(new Map());
  const missing = createStore<ReadonlySet<string>>(new Set());
  const readErrors = createStore<ReadonlyMap<string, string>>(new Map());
  const views = createStore<ReadonlyMap<string, TopicView>>(new Map());
  const running = createStore<ReadonlyMap<string, RunningTurn>>(new Map());
  const errors = createStore<ReadonlyMap<string, string>>(new Map());
  const unsent = createStore<ReadonlyMap<string, Unsent>>(new Map());
  const setUnsent = (id: string, change: Partial<Unsent>) => {
    const before = unsent.get().get(id) ?? NOTHING_UNSENT;
    setIn(unsent, id, { ...before, ...change });
    // A new topic's prompt follows its first question.
    if (
      (change.text !== undefined || change.title !== undefined) &&
      drafts.get().has(id) &&
      !running.get().has(id) &&
      nextTurns.get().has(id)
    ) {
      void loadNext(id);
    }
  };
  const problem = createStore<string | null>(null);
  const controllers = new Map<string, AbortController>();
  /** Whether a running turn's question was stored, and when the turn is over. */
  const turns = new Map<
    string,
    { asked: Promise<boolean>; over: Promise<void> }
  >();
  const slips = createStore<ReadonlyMap<string, TopicSlip>>(new Map());
  const nextTurns = createStore<ReadonlyMap<string, NextTurn>>(new Map());
  /** The latest read of each topic's next turn, so an older one is dropped. */
  const nextReads = new Map<string, number>();

  /**
   * Reads topic `id`'s next turn again, keeping the writer's edits. A new
   * topic is read with its scope and the title typed so far.
   */
  async function loadNext(
    id: string,
    sending?: { title?: string | undefined; subject: MessageSubject },
  ): Promise<boolean> {
    const read = (nextReads.get(id) ?? 0) + 1;
    nextReads.set(id, read);
    const settled = sending ? ok(sending.subject) : await subjectFor(id);
    if (nextReads.get(id) !== read) return false;
    const isDraft = drafts.get().has(id);
    const request = settled.isErr()
      ? err({ kind: "invalid_scope" as const, message: settled.error })
      : await talk.nextTurn(
          id,
          isDraft
            ? {
                title:
                  sending?.title ??
                  firstMessageTitle(unsent.get().get(id)?.text ?? ""),
                scope: settled.value.scope,
              }
            : undefined,
          settled.value.about,
        );
    const current = profile.get();
    if (nextReads.get(id) !== read) return false;
    if (settled.isErr() || request.isErr() || current === null) {
      const message = request.isErr()
        ? describeTalkError(request.error)
        : describeTalkError({ kind: "no_model" });
      // A failed refresh cannot erase authored request edits and then send
      // the unedited defaults in their place.
      if (nextTurns.get().get(id)?.kind === "ready") setIn(errors, id, message);
      else setIn(nextTurns, id, { kind: "problem", message });
      return false;
    }
    const sent = buildRequest(
      current,
      { kind: "chat", messages: [] },
      { stream: true },
    );
    const target: SlipTarget = {
      profileLabel: labelOf(current),
      endpoint: sent.endpoint,
      url: sent.url,
    };
    const before = nextTurns.get().get(id);
    const fresh = request.value;
    let rebased =
      before?.kind === "ready"
        ? rebase(before.base, fresh, before.draft)
        : null;
    if (rebased && before?.kind === "ready" && isDraft) {
      const generated = findTopicPrompt(
        before.base.systemPrompt,
        before.subject.scope,
      );
      const updated = findTopicPrompt(fresh.systemPrompt, settled.value.scope);
      if (
        generated !== null &&
        updated !== null &&
        rebased.draft.systemPrompt.includes(generated)
      )
        rebased = {
          ...rebased,
          draft: {
            ...rebased.draft,
            systemPrompt: rebased.draft.systemPrompt.replace(
              generated,
              () => updated,
            ),
          },
        };
    }
    setIn(
      nextTurns,
      id,
      rebased
        ? { kind: "ready", subject: settled.value, target, ...rebased }
        : {
            kind: "ready",
            subject: settled.value,
            target,
            base: fresh,
            draft: nextTurnDraft(fresh),
          },
    );
    return true;
  }

  function heldSubject(id: string): MessageSubject | null {
    const next = nextTurns.get().get(id);
    return next?.kind === "ready" && contextEdited(next) ? next.subject : null;
  }

  /** What the next message in `id` is about, as the page is now. */
  async function subjectFor(
    id: string,
  ): Promise<Result<MessageSubject, string>> {
    const held = heldSubject(id);
    if (held) return ok(held);
    if (options.subject) return options.subject(id);
    return ok({ scope: drafts.get().get(id) ?? { kind: "world" } });
  }

  /** The next turn's edits to send, or why they can't be sent. */
  function editsFor(id: string): Result<NextTurnEdits | undefined, string> {
    const next = nextTurns.get().get(id);
    if (next?.kind !== "ready") return ok(undefined);
    const edits = nextTurnEdits(next.base, next.draft);
    return edits.isErr()
      ? err(`The next turn's request can't be sent: ${edits.error}`)
      : ok(edits.value);
  }

  // Run inside turn's lock. Take only the question that was sent before
  // refreshing a preview so typing during that read belongs to the next turn.
  async function prepareMessage(
    id: string,
    asked: Promise<Result<MessageSubject, string>>,
    title?: string,
  ) {
    setUnsent(id, { text: "" });
    const subject = await asked;
    if (subject.isErr())
      return err({ kind: "invalid_scope" as const, message: subject.error });
    const { scope, about } = subject.value;
    const now = running.get().get(id);
    if (now && about) setIn(running, id, { ...now, about });
    if (
      nextTurns.get().has(id) &&
      !(await loadNext(id, { title, subject: subject.value }))
    )
      return err({
        kind: "invalid_scope" as const,
        message:
          "What is sent could not be read again, so nothing went. Your message and your edits are kept. Try again.",
      });
    const edits = editsFor(id);
    if (edits.isErr())
      return err({ kind: "invalid_scope" as const, message: edits.error });
    return ok({
      submitted: nextTurns.get().get(id),
      scope,
      options: {
        ...(about ? { about } : {}),
        ...(edits.value ? { edits: edits.value } : {}),
      },
    });
  }

  // The composer stays editable during a send. A refusal returns both
  // pieces to the writer for review, without sending either automatically.
  function restoreQuestion(id: string, message: string) {
    const next = unsent.get().get(id)?.text;
    setUnsent(id, { text: next ? `${message}\n\n${next}` : message });
  }

  /** The question owns the submitted edits as soon as it commits, even
   * if the runner never started. A retry consumes no new draft. */
  function nextAfter(id: string, submitted: NextTurn | undefined) {
    if (nextTurns.get().get(id) !== submitted) return;
    nextReads.set(id, (nextReads.get(id) ?? 0) + 1);
    setIn(nextTurns, id, undefined);
    if (slips.get().get(id)?.kind === "next") void loadNext(id);
  }

  const setIn = <T>(
    store: WritableStore<ReadonlyMap<string, T>>,
    id: string,
    value: T | undefined,
  ) => {
    const next = new Map(store.get());
    if (value === undefined) next.delete(id);
    else next.set(id, value);
    store.set(next);
  };

  function draft(scope: TopicScope): string {
    const id = newId();
    setIn(drafts, id, structuredClone(scope));
    return id;
  }

  const fail = (id: string, error: TalkError) =>
    setIn(errors, id, describeTalkError(error));

  // A ledger, topic or reply read may already be in flight when the writer
  // renames. Carry only titles committed since that read started across it.
  let revision = 0;
  const renames = new Map<
    string,
    { revision: number; title: string; updatedAt: number }
  >();
  function withRename(topic: Topic, since: number): Topic {
    const change = renames.get(topic.id);
    if (!change || change.revision <= since) return topic;
    return {
      ...topic,
      title: change.title,
      updatedAt: Math.max(topic.updatedAt, change.updatedAt),
    };
  }

  // A successful title or status change can clear its own warning, but
  // must not dismiss a turn or request error that arrived meanwhile.
  const editProblems = new Map<string, string>();
  function editProblem(id: string, message?: string) {
    if (message !== undefined) {
      editProblems.set(id, message);
      setIn(errors, id, message);
    } else if (editProblems.has(id)) {
      if (errors.get().get(id) === editProblems.get(id))
        setIn(errors, id, undefined);
      editProblems.delete(id);
    }
  }

  const savingTitles = new Map<string, Promise<boolean>>();
  async function saveTitle(id: string, title: string) {
    const renamed = await topicEdits.track(talk.rename(id, title));
    if (renamed.isErr()) {
      editProblem(id, describeTalkError(renamed.error));
      return false;
    }
    editProblem(id);
    // Publish the committed title before releasing the input. Waiting on
    // another read here lets a second edit start from the previous title.
    const { title: saved, updatedAt } = renamed.value;
    const since = revision;
    renames.set(id, { revision: ++revision, title: saved, updatedAt });
    const view = views.get().get(id);
    if (view)
      setIn(views, id, { ...view, topic: withRename(view.topic, since) });
    topics.set(topics.get().map((topic) => withRename(topic, since)));
    if (unsent.get().get(id)?.title === title)
      setUnsent(id, { title: "", renaming: false });
    return true;
  }

  /**
   * Reads what the messages of `listed` are about. Nothing waits for it: the
   * first time it reads every message, and the world opens meanwhile.
   */
  let subjectsRead: Promise<void> = Promise.resolve();
  function showSubjects(listed: readonly Topic[]) {
    subjectsRead = subjectsRead.then(async () => {
      const read = await readSubjects(listed);
      if (read.isErr()) problem.set(describeTalkError(read.error));
      else if (read.value.size > 0 || subjects.get().size > 0)
        subjects.set(read.value);
    });
  }

  async function refresh() {
    const since = revision;
    const [listed, read] = await Promise.all([
      talk.list(),
      loadStory(storage).map(activeStory),
    ]);
    if (listed.isOk()) {
      topics.set(listed.value.map((topic) => withRename(topic, since)));
      showSubjects(listed.value);
    }
    if (read.isOk()) story.set(read.value);
    const failure = listed.isErr()
      ? describeTalkError(listed.error)
      : read.isErr()
        ? `The world could not be read. ${describeTalkError(read.error)}`
        : null;
    problem.set(failure);
  }

  async function open(id: string) {
    const previous = views.get().get(id);
    const loaded = await talk.load(id);
    // A later save or turn already published a newer copy.
    if (views.get().get(id) !== previous) return;
    const absent = new Set(missing.get());
    if (loaded.isOk()) {
      absent.delete(id);
      setIn(views, id, loaded.value);
      setIn(readErrors, id, undefined);
    } else if (loaded.error.kind === "no_topic") {
      absent.add(id);
      setIn(readErrors, id, undefined);
    } else {
      absent.delete(id);
      setIn(readErrors, id, describeTalkError(loaded.error));
    }
    missing.set(absent);
  }

  /** Runs a turn command, showing its progress, and records what it came to. */
  async function turn(
    id: string,
    command: (run: TurnOptions) => PromiseLike<Result<TurnOutcome, TalkError>>,
    message: string | null = null,
  ): Promise<boolean> {
    if (running.get().has(id)) return false;
    const controller = new AbortController();
    controllers.set(id, controller);
    const asked = Promise.withResolvers<boolean>();
    const over = Promise.withResolvers<void>();
    turns.set(id, { asked: asked.promise, over: over.promise });
    setIn(errors, id, undefined);
    const after = views.get().get(id)?.messages.length ?? 0;
    setIn(running, id, { ...IDLE, message, after });
    const teller = createTeller(story.get);
    // The calls the model is writing now, as far as they have come.
    const writing = new Map<number, CallSoFar>();
    /** The calls being answered, and the last one a script made. */
    const deeds = new Map<string, Deed | null>();
    let inner: CallSoFar | null = null;
    let gathered = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (change: Partial<RunningTurn>) => {
      const now = running.get().get(id);
      // Stopped, and settled since.
      if (!now || controllers.get(id) !== controller) return;
      setIn(running, id, {
        ...now,
        ...change,
        text: (change.text ?? now.text) + gathered,
      });
      gathered = "";
    };
    const flush = () => {
      timer = undefined;
      const call = [...writing.values()].filter(({ name }) => name).at(-1);
      const told = call && teller.tell(call, false);
      show({ doing: told ? `${told.now}…` : call ? THINKING : REPLYING });
    };
    const onEvent = (event: AgentEvent) => {
      if (event.kind === "delta") {
        gathered += event.delta.text;
        for (const piece of event.delta.toolCalls) {
          const call = writing.get(piece.index);
          writing.set(piece.index, {
            name: (call?.name ?? "") + (piece.name ?? ""),
            arguments: (call?.arguments ?? "") + piece.arguments,
          });
        }
        timer ??= setTimeout(flush, GATHER);
        return;
      }
      clearTimeout(timer);
      timer = undefined;
      switch (event.kind) {
        case "step": {
          const { response } = event.step;
          const calls = response.ok && response.completion.toolCalls.length > 0;
          writing.clear();
          show({});
          const text = running.get().get(id)?.text ?? "";
          // What it says after the calls is a paragraph of its own.
          if (calls && text !== "" && !text.endsWith("\n\n"))
            show({ text: `${text}\n\n` });
          return;
        }
        case "doing": {
          const { id: made, function: call } = event.call;
          const told = teller.tell(call);
          // What a script's last call made has its name by now.
          if (inner) teller.learn(inner);
          if ([...deeds.keys()].some((of) => made.startsWith(`${of}/`)))
            inner = call;
          else deeds.set(made, told);
          show({ doing: told ? `${told.now}…` : THINKING });
          return;
        }
        case "call": {
          const { call, result } = event.call;
          if (result.ok) teller.learn(call.function);
          if (inner) teller.learn(inner);
          inner = null;
          const did = result.ok ? deeds.get(call.id)?.done : undefined;
          deeds.delete(call.id);
          const steps = running.get().get(id)?.steps ?? [];
          show({
            doing: THINKING,
            ...(did && steps.at(-1) !== did ? { steps: [...steps, did] } : {}),
          });
          return;
        }
        case "summary":
          show({ doing: "Going over the conversation so far…" });
          return;
      }
    };
    const since = revision;
    // A turn tried again has its question already.
    if (message === null) asked.resolve(true);
    const outcome = await command({
      signal: controller.signal,
      onEvent,
      onStored: () => asked.resolve(true),
    });
    asked.resolve(false);
    clearTimeout(timer);
    controllers.delete(id);
    // Keep Send and Retry locked through reconciliation. Another question
    // here would change the message count used to settle this submission.
    let view: TopicView | undefined;
    if (outcome.isOk()) {
      const { log, status: _status, ...state } = outcome.value;
      view = { ...log, ...state };
    } else {
      fail(id, outcome.error);
      // A failed write may have committed. Keep the original error if
      // this was the first question and there is no stored topic to open.
      const loaded = await talk.load(id);
      if (loaded.isOk()) view = loaded.value;
    }
    // A rename can commit while the provider is answering. Read the latest
    // topic instead of publishing the turn's older snapshot over that edit.
    if (view) {
      const latest = await talk.load(id);
      const current = latest.isOk() ? latest.value : view;
      setIn(views, id, { ...current, topic: withRename(current.topic, since) });
    }
    await refresh();
    setIn(running, id, undefined);
    turns.delete(id);
    over.resolve();
    return outcome.isOk();
  }

  /** Adds a message to the turn running in a topic, or sends it after. */
  async function addToTurn(id: string, message: string): Promise<boolean> {
    const turn = turns.get(id);
    // As the page is now, however long the question takes to be stored.
    const asked = subjectFor(id);
    setUnsent(id, { text: "" });
    // The question may still be on its way. If it is refused, both go back.
    if (turn && !(await turn.asked)) {
      restoreQuestion(id, message);
      return false;
    }
    const subject = await asked;
    if (subject.isErr()) {
      setIn(errors, id, subject.error);
      restoreQuestion(id, message);
      return false;
    }
    const added = await talk.add(id, message, subject.value.about);
    if (added.isErr()) {
      fail(id, added.error);
      restoreQuestion(id, message);
      return false;
    }
    if (added.value === null) {
      await turn?.over;
      return send(id, message, asked);
    }
    // Another message, or the answer, may be read and shown meanwhile.
    const { index } = added.value;
    while ((views.get().get(id)?.messages.length ?? 0) < index) {
      const loaded = await talk.load(id);
      if (loaded.isErr()) break;
      if ((views.get().get(id)?.messages.length ?? 0) < index)
        setIn(views, id, loaded.value);
    }
    return true;
  }

  async function send(
    id: string,
    message: string,
    asked = subjectFor(id),
  ): Promise<boolean> {
    if (running.get().has(id)) return addToTurn(id, message);
    // Not told by the message count: another device's reply can raise it.
    let stored = false;
    let submitted: NextTurn | undefined;
    const done = await turn(
      id,
      async (run) => {
        const prepared = await prepareMessage(id, asked);
        if (prepared.isErr()) return err(prepared.error);
        submitted = prepared.value.submitted;
        return talk.send(id, message, {
          ...run,
          ...prepared.value.options,
          onStored: (...of) => {
            stored = true;
            run.onStored?.(...of);
          },
        });
      },
      message,
    );
    // Not stored: the writer's text and edits stay theirs to send.
    if (stored) nextAfter(id, submitted);
    else restoreQuestion(id, message);
    return done;
  }

  return {
    hasPendingEdits: topicEdits.pending,
    readOnly: options.readOnly,
    defaults: options.defaults,
    topics,
    subjects,
    subjectsReady: () => subjectsRead,
    story,
    drafts,
    missing,
    readErrors,
    views,
    running,
    errors,
    problem,
    refresh,
    open,
    draft,
    rescope(id, scope) {
      if (!drafts.get().has(id) || running.get().has(id)) return;
      setIn(drafts, id, structuredClone(scope));
    },
    heldSubject,
    async refreshNext(id) {
      if (
        slips.get().get(id)?.kind === "next" ||
        nextEdited(nextTurns.get().get(id))
      )
        await loadNext(id);
    },
    discardDraft(id) {
      if (running.get().has(id)) return;
      setIn(errors, id, undefined);
      setIn(drafts, id, undefined);
      setIn(unsent, id, undefined);
      setIn(slips, id, undefined);
      nextReads.set(id, (nextReads.get(id) ?? 0) + 1);
      setIn(nextTurns, id, undefined);
    },
    unsent,
    setUnsent,
    async start(id, title, message, onStored) {
      if (running.get().has(id)) return false;
      if (!drafts.get().has(id)) return false;
      const asked = subjectFor(id);
      let submitted = nextTurns.get().get(id);
      let announced = false;
      const announce = () => {
        if (announced) return;
        announced = true;
        onStored?.();
      };
      // Lock before asynchronous request preparation, including rapid Send.
      const done = await turn(
        id,
        async (run) => {
          const prepared = await prepareMessage(id, asked, title);
          if (prepared.isErr()) return err(prepared.error);
          submitted = prepared.value.submitted;
          const { scope } = prepared.value;
          return talk.start(
            { id, title, scope, message },
            {
              ...run,
              ...prepared.value.options,
              onStored(topic, question) {
                run.onStored?.(topic, question);
                setIn(views, id, {
                  topic,
                  messages: [question],
                  stop: null,
                });
                topics.set([
                  topic,
                  ...topics.get().filter((other) => other.id !== id),
                ]);
                setIn(drafts, id, undefined);
                setUnsent(id, { title: "" });
                nextAfter(id, submitted);
                announce();
              },
            },
          );
        },
        message,
      );
      if (
        views.get().has(id) ||
        topics.get().some((topic) => topic.id === id)
      ) {
        // Stored once it got that far, whatever the turn came to.
        setIn(drafts, id, undefined);
        nextAfter(id, submitted);
        announce();
        // Newer message text, request edits and rename drafts stay theirs.
      } else {
        // Nothing was stored: the writer's text stays theirs to send.
        restoreQuestion(id, message);
      }
      return done;
    },
    send: (id, message) => send(id, message),
    async resume(id) {
      await turn(id, (run) => talk.resume(id, run));
      if (
        slips.get().get(id)?.kind === "next" &&
        !nextEdited(nextTurns.get().get(id))
      )
        await loadNext(id);
    },
    stop(id) {
      controllers.get(id)?.abort();
    },
    async rename(id, title) {
      const saving = saveTitle(id, title);
      savingTitles.set(id, saving);
      try {
        return (await saving)
          ? null
          : (editProblems.get(id) ?? "The title could not be saved.");
      } finally {
        if (savingTitles.get(id) === saving) savingTitles.delete(id);
      }
    },
    async setStatus(id, status) {
      const release = topicEdits.hold();
      try {
        if (status !== "open") {
          // Clicking Resolve or Archive blurs the title before the click.
          // Wait for its save, then check what the writer has edited since.
          const saving = savingTitles.get(id);
          if (saving && !(await saving)) return;
          const draft = unsent.get().get(id);
          if (
            savingTitles.has(id) ||
            draft?.renaming ||
            draft?.text ||
            nextEdited(nextTurns.get().get(id))
          ) {
            editProblem(
              id,
              "Finish the title, and send or clear what you have typed, before closing this conversation.",
            );
            return;
          }
        }
        const set = await talk.setStatus(id, status);
        editProblem(id, set.isErr() ? describeTalkError(set.error) : undefined);
        await Promise.all([open(id), refresh()]);
      } finally {
        release();
      }
    },
    savingTitle: (id) => savingTitles.has(id),
    dismissError: (id) => setIn(errors, id, undefined),
    slips,
    showSlip(id, slip) {
      setIn(slips, id, slip ?? undefined);
      if (slip?.kind === "next") void loadNext(id);
    },
    nextTurns,
    async prepareModel(id) {
      if (nextTurns.get().get(id)?.kind === "ready") return true;
      if (await loadNext(id)) return true;
      if (nextTurns.get().get(id)?.kind === "problem")
        setIn(slips, id, { kind: "next" });
      return false;
    },
    setNextDraft(id, draft) {
      const next = nextTurns.get().get(id);
      if (next?.kind === "ready") setIn(nextTurns, id, { ...next, draft });
    },
    async loadTurn(author) {
      const { session, requestId } = author;
      if (session === null || requestId === null) {
        return err("This turn has no stored request.");
      }
      const log = await loadSessionLog(options.behindText ?? storage, session);
      if (log.isErr()) return err(describeTalkError(log.error));
      const step = log.value.steps.find(
        (s) => stepRecordId(session, s.index) === requestId,
      );
      const found = sessionTurns(log.value).find(
        (t) => t.run.index === step?.run,
      );
      return found === undefined
        ? err(
            "This turn hasn't reached the server from the device it was sent on. It does once this world is open and online there.",
          )
        : ok(found);
    },
    async passageStale(scope) {
      if (scope.kind !== "passage") return false;
      const document = await storage.documents.load(scope.documentId);
      // A document that can't be read isn't known to have changed.
      if (document.isErr()) return document.error.kind === "not_found";
      return passageStale(document.value.content, scope);
    },
  };
}

/** What a conversation holds that is neither sent nor saved. */
export interface Unfinished {
  /** What is typed in its message box. */
  readonly message: string;
  /** What is sent with the next message was edited. */
  readonly isEdited: boolean;
  /** A new name for it was typed and isn't saved. */
  readonly isRenamed: boolean;
}

/**
 * The conversations that leaving the world would lose something from. The
 * guards ask this and the co-author's list shows it, so that whatever holds
 * the writer here can be found, sent and discarded.
 */
export function unfinishedTalk({
  unsent,
  nextTurns,
}: Pick<AppTalk, "unsent" | "nextTurns">): ReadonlyMap<string, Unfinished> {
  const next = nextTurns.get();
  const typed = unsent.get();
  const found = new Map<string, Unfinished>();
  for (const id of new Set([...typed.keys(), ...next.keys()])) {
    const { text, title, renaming } = typed.get(id) ?? NOTHING_UNSENT;
    const message = text.trim();
    const isEdited = nextEdited(next.get(id));
    const isRenamed = renaming === true || title !== "";
    if (message !== "" || isEdited || isRenamed)
      found.set(id, { message, isEdited, isRenamed });
  }
  return found;
}

/** Whether the writer has edited the next turn's request. */
export function nextEdited(next: NextTurn | undefined): boolean {
  if (next?.kind !== "ready") return false;
  return (
    JSON.stringify(next.draft) !== JSON.stringify(nextTurnDraft(next.base))
  );
}
