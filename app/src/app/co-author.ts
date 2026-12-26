/**
 * The co-author's sidebar (DESIGN.md, Co-author): whether it is open, which
 * conversation it shows, and what the next message in each is about.
 *
 * A conversation follows the writer from page to page, or stays pinned to one
 * thing. That is a choice about the message box and nothing in the world: it
 * is kept in this browser, with the open tabs. What a message was about is
 * stored with the message (`about`, docs/rebuild/talk-pages.md).
 */
import { err, ok, type Result } from "neverthrow";
import { NodeApi } from "platejs";
import { bibleScene } from "~/layers/bible";
import { parseRef } from "~/story/refs";
import { articleOfDocument } from "~/story/store";
import { refExists, resolveRef, type Story } from "~/story/story";
import type { TopicScope } from "~/talk/records";
import {
  firstMessageTitle,
  openTopicsOn,
  parseTarget,
  refTarget,
  type TopicTarget,
  targetText,
} from "~/talk/scope";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import {
  activeTab,
  isSheetTab,
  type KeyValueStore,
  SCRATCHPAD_TAB,
} from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import type { Scratchpad } from "./scratchpad";
import {
  containerOfTab,
  conversationOfTab,
  type OldConversation,
  worldTabAt,
} from "./tab-routes";
import { type AppTalk, type MessageSubject, nextEdited } from "./talk";

export type Aim =
  /** The page that is open, except the one (`without`) it was taken off. */
  | { readonly kind: "follow"; readonly without: string | null }
  /** One thing, whatever is open. Null is what the conversation is about. */
  | { readonly kind: "pinned"; readonly to: TopicTarget | null };

const FOLLOW: Aim = { kind: "follow", without: null };
const PINNED: Aim = { kind: "pinned", to: null };

export interface CoAuthorState {
  readonly open: boolean;
  /** The list temporarily covers the active conversation. */
  readonly list: boolean;
  /** The active conversation, or null for a new one. */
  readonly showing: string | null;
  /** The new conversation the list's message box begins: a draft's ID. */
  readonly fresh: string;
  readonly aims: ReadonlyMap<string, Aim>;
}

/** What the message box names. */
export interface BoxSubject {
  readonly mode: "following" | "pinned";
  readonly of: TopicTarget | TopicScope;
  /** What the open page is, when it is something a message can be about. */
  readonly page: TopicTarget | null;
  /** The writer took the page off, so it goes by the world. */
  readonly off: boolean;
  /** The writer edited what is sent for it, so it can't be changed. */
  readonly held: boolean;
}

export interface CoAuthor {
  readonly state: Store<CoAuthorState>;
  /** Set while the message box should take the caret, which clears it. */
  readonly wantsCaret: WritableStore<boolean>;
  setOpen(open: boolean): void;
  /** Opens a conversation, or with null the list. */
  show(id: string | null, options?: { readonly focus?: boolean }): void;
  /** Opens a new conversation that stays on `about`, with the caret in it. */
  discuss(about: TopicScope): void;
  /** Opens a new conversation that follows the writer. */
  begin(): void;
  /** What the message box of `id` names now. */
  subject(id: string): BoxSubject;
  /** The same, settled for a message being sent now. */
  settle(id: string): Promise<Result<MessageSubject, string>>;
  follow(id: string): void;
  /** Keeps `id` on what its box names now. */
  pin(id: string): void;
  /** Takes off what its box names, or puts the open page back. */
  setPage(id: string, on: boolean): void;
  /** Sends what is typed, beginning the conversation if it is a new one. */
  say(id: string, message: string): Promise<boolean>;
  discard(id: string): void;
  /** Opens what an address or a tab from before the sidebar led to. */
  showOld(old: OldConversation): void;
}

/**
 * What a tab's page is, for a message or a conversation: the Scratchpad, a
 * chapter, a scene, or any record. Null for a page that is none of the
 * world's things, such as Home or Trash.
 */
export function targetOfTab(
  tab: string | null,
  story: Story | null,
): TopicTarget | null {
  if (tab === null || story === null) return null;
  if (tab === SCRATCHPAD_TAB) return { kind: "scratchpad" };
  const container = containerOfTab(tab);
  if (container?.kind === "chapter")
    return story.chapters.some((c) => c.id === container.id)
      ? { kind: "chapter", chapter: container.id }
      : null;
  const at = worldTabAt(tab);
  if (at === null) {
    if (isSheetTab(tab)) return null;
    const scene = bibleScene(story, tab)?.sceneId;
    if (scene !== undefined) return { kind: "scene", scene };
    // An article's prose open in a document tab is the article's page.
    const article = articleOfDocument(story, tab);
    return article === undefined ? null : refTarget(article.ref);
  }
  const ref = parseRef(at);
  if (ref.isErr()) return null;
  const record = resolveRef(story, ref.value);
  return refExists(story, record) ? refTarget(record) : null;
}

// Named as every key of this store is, for the old product name.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:co-author`;
/** Choices kept for conversations the writer hasn't opened in a long time. */
const KEPT = 200;

interface Saved {
  readonly open: boolean;
  readonly showing: string | null;
  readonly aims: ReadonlyMap<string, Aim>;
}

export function loadCoAuthor(store: KeyValueStore, worldId: string): Saved {
  const nothing: Saved = { open: false, showing: null, aims: new Map() };
  let saved: unknown;
  try {
    saved = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return nothing;
  }
  if (typeof saved !== "object" || saved === null) return nothing;
  const { open, showing, aims } = saved as Record<string, unknown>;
  const read = (value: unknown): Aim | null => {
    if (value === "follow") return FOLLOW;
    if (value === "own") return PINNED;
    const to = typeof value === "string" ? parseTarget(value) : null;
    return to && { kind: "pinned", to };
  };
  return {
    open: open === true,
    showing: typeof showing === "string" ? showing : null,
    aims: new Map(
      Object.entries(
        typeof aims === "object" && aims !== null ? aims : {},
      ).flatMap(([id, value]) => {
        const aim = read(value);
        return aim ? [[id, aim] as const] : [];
      }),
    ),
  };
}

const textOfAim = (aim: Aim) =>
  aim.kind === "follow"
    ? "follow"
    : aim.to === null
      ? "own"
      : targetText(aim.to);

export function createCoAuthor(input: {
  readonly keyValue: KeyValueStore;
  readonly workspace: Workspace;
  readonly bible: Bible;
  readonly talk: AppTalk;
  readonly scratchpad: Pick<Scratchpad, "state" | "open">;
}): CoAuthor {
  const { keyValue, workspace, bible, talk, scratchpad } = input;
  const { worldId } = workspace;
  const saved = loadCoAuthor(keyValue, worldId);
  const isStored = (id: string) =>
    talk.topics.get().some((topic) => topic.id === id);
  const wantsCaret = createStore(false);
  const state = createStore<CoAuthorState>({
    ...saved,
    list: false,
    showing:
      saved.showing !== null && isStored(saved.showing) ? saved.showing : null,
    fresh: talk.draft({ kind: "world" }),
  });

  let written = "";
  function save() {
    const { open, showing, aims } = state.get();
    // A new conversation isn't stored, so nothing is kept of it either.
    const text = JSON.stringify({
      open,
      showing: showing !== null && isStored(showing) ? showing : null,
      aims: Object.fromEntries(
        [...aims]
          .filter(([id]) => isStored(id))
          .slice(-KEPT)
          .map(([id, aim]) => [id, textOfAim(aim)]),
      ),
    });
    if (text === written) return;
    written = text;
    try {
      keyValue.setItem(keyFor(worldId), text);
    } catch (cause) {
      // Losing it loses no writing.
      console.warn(
        `Could not save the co-author's state for ${worldId}`,
        cause,
      );
    }
  }
  const set = (change: Partial<CoAuthorState>) => {
    state.set({ ...state.get(), ...change });
    save();
  };
  /** What the next request would be is read again for another subject. */
  const reread = (id: string) => void talk.refreshNext(id);
  const setAim = (id: string, aim: Aim) => {
    const aims = new Map(state.get().aims);
    aims.delete(id);
    aims.set(id, aim);
    set({ aims });
    reread(id);
  };

  const story = () => {
    const read = bible.state.get();
    return read.kind === "ready" ? read.story : null;
  };
  const tabNow = () => activeTab(workspace.tabs.get());

  /** What `id` is about as a whole. */
  const ownScope = (id: string): TopicScope =>
    talk.drafts.get().get(id) ??
    talk.topics.get().find((topic) => topic.id === id)?.scope ?? {
      kind: "world",
    };
  const aimOf = (id: string): Aim =>
    state.get().aims.get(id) ??
    (ownScope(id).kind === "world" ? FOLLOW : PINNED);

  const padText = () =>
    (scratchpad.state.get().editor?.children ?? [])
      .map((node) => NodeApi.string(node))
      .join("\n");

  function subject(id: string): BoxSubject {
    const tab = tabNow();
    const page = targetOfTab(tab, story());
    const aim = aimOf(id);
    const mode = aim.kind === "follow" ? "following" : "pinned";
    const held = talk.heldSubject(id);
    if (held)
      return {
        mode,
        of: held.about ?? held.scope,
        page,
        off: false,
        held: true,
      };
    if (aim.kind === "pinned")
      return {
        mode,
        of: aim.to ?? ownScope(id),
        page,
        off: false,
        held: false,
      };
    const off = page !== null && aim.without === tab;
    // An empty Scratchpad has nothing in it for a message to be about.
    const nothing =
      page?.kind === "scratchpad" &&
      scratchpad.state.get().editor !== null &&
      padText().trim() === "";
    return {
      mode,
      of: page === null || off || nothing ? { kind: "world" } : page,
      page,
      off,
      held: false,
    };
  }

  async function settle(id: string): Promise<Result<MessageSubject, string>> {
    const isNew = talk.drafts.get().has(id);
    // Read before anything is waited for: the page may change meanwhile.
    const { mode, of } = subject(id);
    const own = ownScope(id);
    let text = padText();
    let about: TopicScope;
    if (of.kind === "scratchpad" && !("excerpt" in of)) {
      if (scratchpad.state.get().editor === null) {
        await scratchpad.open();
        text = padText();
      }
      if (text.trim() === "" && mode === "following")
        return ok({ scope: own, about: { kind: "world" } });
      if (text.trim() === "")
        return err(
          "The Scratchpad is empty. Write something there, or unpin this conversation from it.",
        );
      about = { kind: "scratchpad", choice: "whole-page", excerpt: text };
    } else about = of as TopicScope;
    if (!isNew) return ok({ scope: own, about });
    // One that follows is about the world, and its messages about pages.
    return ok(
      mode === "following"
        ? { scope: { kind: "world" }, about }
        : { scope: about },
    );
  }

  const focus = () => wantsCaret.set(true);
  const isUntouched = (id: string) =>
    (talk.unsent.get().get(id)?.text ?? "") === "" &&
    talk.heldSubject(id) === null;

  /** The list's own draft, made about `scope`, with what is typed in it. */
  function restart(scope: TopicScope, aim: Aim) {
    let { fresh } = state.get();
    // What is sent was edited for another subject, so that one stays.
    if (talk.heldSubject(fresh)) fresh = talk.draft(scope);
    else talk.rescope(fresh, scope);
    set({ fresh, showing: null, list: false, open: true });
    setAim(fresh, aim);
    focus();
  }

  // Another page is another subject, for every conversation that follows.
  let tab = tabNow();
  workspace.tabs.subscribe(() => {
    if (tabNow() === tab) return;
    tab = tabNow();
    const { aims, fresh, showing } = state.get();
    if ([...aims.values()].some((aim) => aim.kind === "follow" && aim.without))
      set({
        aims: new Map(
          [...aims].map(([id, aim]) => [
            id,
            aim.kind === "follow" ? FOLLOW : aim,
          ]),
        ),
      });
    for (const id of new Set([fresh, showing]))
      if (id !== null && aimOf(id).kind === "follow") reread(id);
  });
  talk.topics.subscribe(save);

  // Keep an active conversation, including a draft the writer has touched.
  // Only choose a page match on entry, never while navigating the world.
  function land() {
    const { showing, fresh, aims } = state.get();
    if (
      showing !== null ||
      aims.has(fresh) ||
      !isUntouched(fresh) ||
      nextEdited(talk.nextTurns.get().get(fresh)) ||
      talk.slips.get().has(fresh)
    ) {
      set({ open: true, list: false });
      return;
    }
    const current = story();
    const at = tabNow();
    const page = targetOfTab(at, current);
    const latest = () =>
      page &&
      openTopicsOn(
        talk.topics.get(),
        talk.subjects.get(),
        page,
        current ?? undefined,
      ).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const match = latest();
    set({
      open: true,
      showing: match?.id ?? null,
      list: !match && talk.readOnly,
    });
    // The first message index can still be loading when a world opens.
    // A late match must never displace a choice or anything already typed.
    const entered = state.get();
    const subjects = talk.subjects.get();
    if (page && !match)
      void talk.subjectsReady().then(() => {
        if (
          state.get() !== entered ||
          tabNow() !== at ||
          subjects === talk.subjects.get() ||
          !isUntouched(fresh) ||
          talk.nextTurns.get().has(fresh) ||
          talk.slips.get().has(fresh)
        )
          return;
        const found = latest();
        if (found) set({ showing: found.id, list: false });
      });
  }

  const coAuthor: CoAuthor = {
    state,
    wantsCaret,
    setOpen(open) {
      if (state.get().open === open) return;
      if (open) land();
      else set({ open });
    },
    show(id, options) {
      if (id === null) {
        const { fresh } = state.get();
        if (talk.slips.get().has(fresh)) talk.showSlip(fresh, null);
        set({ list: true, open: true });
      } else
        set({
          showing: id === state.get().fresh ? null : id,
          list: false,
          open: true,
        });
      if (options?.focus) focus();
    },
    discuss(about) {
      restart(about, PINNED);
    },
    begin() {
      const { fresh } = state.get();
      if (isUntouched(fresh)) restart({ kind: "world" }, FOLLOW);
      else {
        set({ showing: null, list: false, open: true });
        focus();
      }
    },
    subject,
    settle,
    follow(id) {
      if (talk.drafts.get().has(id)) talk.rescope(id, { kind: "world" });
      setAim(id, FOLLOW);
    },
    pin(id) {
      const { of } = subject(id);
      const own = ownScope(id);
      setAim(
        id,
        "excerpt" in of || of.kind === "passage" || of === own
          ? PINNED
          : { kind: "pinned", to: of },
      );
    },
    setPage(id, on) {
      if (!on && talk.drafts.get().has(id)) talk.rescope(id, { kind: "world" });
      setAim(id, on ? FOLLOW : { kind: "follow", without: tabNow() });
    },
    say(id, message) {
      if (!talk.drafts.get().has(id)) return talk.send(id, message);
      const started = talk.start(id, firstMessageTitle(message), message);
      if (state.get().fresh === id) {
        const fresh = talk.draft({ kind: "world" });
        set({ fresh, showing: id, list: false });
      }
      return started;
    },
    discard(id) {
      const wasFresh = state.get().fresh === id;
      talk.discardDraft(id);
      const aims = new Map(state.get().aims);
      aims.delete(id);
      set({
        aims,
        showing: wasFresh ? state.get().showing : null,
        ...(wasFresh ? { fresh: talk.draft({ kind: "world" }) } : {}),
      });
    },
    showOld({ topic, about }) {
      if (topic !== null) coAuthor.show(topic);
      else if (about && about.kind !== "world" && about.kind !== "scratchpad")
        coAuthor.discuss(about);
      else coAuthor.show(null);
    },
  };

  // Conversations were tabs before they had the sidebar.
  const tabs = workspace.tabs.get();
  const was = tabs.active === null ? null : conversationOfTab(tabs.active);
  for (const each of tabs.open)
    if (conversationOfTab(each)) void workspace.commands.closeTab(each);
  if (was) coAuthor.showOld(was);
  else if (saved.open) land();
  return coAuthor;
}
