import { err, ok } from "neverthrow";
import { nanoid } from "platejs";
import type { StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import type { StoryStoreError } from "~/story/store";
import { loadStory } from "~/story/store";
import { refExists, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { type ArticleKind, wikiTree } from "~/story/wiki";
import { createStore } from "~/workspace/store";
import { paneOf, worldTab } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { type ArticleSubject, articleDraftKey } from "./article-drafts";
import type { Bible } from "./bible";
import { describeStorageError } from "./environment";
import { createPageField } from "./page-field";
import { ARTICLE_KINDS, flatFolders, suggestedKind } from "./wiki-model";

const message = (error: StoryStoreError) =>
  "message" in error ? error.message : describeStorageError(error);

interface CreationRequest {
  inside?: string | undefined;
  kind?: ArticleKind;
  destination?: string | null | undefined;
  paneId?: string;
}

/** Creation and summaries belong to records, including while no pane shows them. */
export function createArticles(bible: Bible, workspace: Workspace) {
  const drafts = new Map<
    string,
    { subject: ArticleSubject; draft: ReturnType<typeof createPageField> }
  >();
  const changed = createStore(0);
  const pendingNames = createStore<ReadonlyMap<string, string>>(new Map());
  const creation = createStore({
    pending: false,
    problem: null as string | null,
    saved: null as ArticleSubject | null,
  });
  // Only a failed read can turn a repeated request into a retry. A writer
  // who simply left the page can still explicitly open their saved article.
  let retry: CreationRequest | null = null;
  const dismissCreated = () => {
    if (creation.get().pending) return;
    retry = null;
    creation.set({ pending: false, problem: null, saved: null });
  };
  const titleFocus = createStore<{ tab: string; paneId: string } | null>(null);
  workspace.tabs.subscribe(() => {
    const tabs = workspace.tabs.get();
    const { saved, pending } = creation.get();
    if (saved && !pending && paneOf(tabs).active === worldTab(formatRef(saved)))
      dismissCreated();
    const focus = titleFocus.get();
    if (!focus) return;
    const pane = tabs.panes.find((p) => p.id === focus.paneId);
    if (tabs.activePaneId !== focus.paneId || pane?.active !== focus.tab)
      titleFocus.set(null);
  });
  const summary = (subject: ArticleSubject) => {
    const key = articleDraftKey(subject);
    let entry = drafts.get(key);
    if (!entry) {
      const draft = createPageField();
      entry = { subject, draft };
      drafts.set(key, entry);
      draft.state.subscribe(() => {
        changed.set(changed.get() + 1);
        const state = draft.state.get();
        const next = new Map(pendingNames.get());
        if (state.dirty || state.saving) {
          const reading = bible.state.get();
          const name =
            reading.kind === "ready"
              ? articleRecord(reading.story, subject)?.name
              : undefined;
          next.set(
            formatRef(subject),
            name ? `Summary for ${name}` : "Unfinished article summary",
          );
        } else next.delete(formatRef(subject));
        pendingNames.set(next);
      });
    }
    return entry.draft;
  };
  bible.state.subscribe(() => {
    const state = bible.state.get();
    if (state.kind !== "ready") return;
    const { saved, pending } = creation.get();
    if (saved && !pending && !refExists(state.story, saved)) dismissCreated();
    for (const { subject, draft } of drafts.values()) {
      const record = articleRecord(state.story, subject);
      if (record) draft.observe(record.summary ?? "");
    }
  });
  // Observe the entire write and refresh. Returning to the same tab still
  // counts as leaving, so a late completion cannot steal the writer's focus.
  const watchOrigin = (paneId?: string) => {
    const origin = paneOf(workspace.tabs.get(), paneId);
    let departed = false;
    const stop = workspace.tabs.subscribe(() => {
      const tabs = workspace.tabs.get();
      if (
        tabs.activePaneId !== origin.id ||
        tabs.panes.find((p) => p.id === origin.id)?.active !== origin.active
      )
        departed = true;
    });
    return { stop, destination: () => (departed ? null : origin.id) };
  };
  const refreshSaved = async (
    subject: ArticleSubject,
    origin: ReturnType<typeof watchOrigin>,
    request: CreationRequest | null,
  ) => {
    creation.set({ pending: true, problem: null, saved: subject });
    await bible.refresh();
    origin.stop();
    const problem = bible.error.get();
    retry = problem === null ? null : request;
    if (problem !== null) {
      creation.set({ pending: false, problem, saved: subject });
      return;
    }
    const state = bible.state.get();
    if (state.kind !== "ready" || !refExists(state.story, subject)) {
      creation.set({
        pending: false,
        problem: "The saved article is unavailable.",
        saved: null,
      });
      return;
    }
    const paneId = origin.destination();
    const tab = worldTab(formatRef(subject));
    if (paneId === null) {
      const alreadyOpen = paneOf(workspace.tabs.get()).active === tab;
      creation.set({
        pending: false,
        problem: null,
        saved: alreadyOpen ? null : subject,
      });
      return;
    }
    workspace.commands.openSheet(tab, { paneId });
    workspace.commands.keepTab(tab, paneId);
    titleFocus.set({ tab, paneId });
    creation.set({ pending: false, problem: null, saved: null });
  };
  const reopen = async () => {
    const { saved, pending } = creation.get();
    if (!saved || pending) return;
    await refreshSaved(saved, watchOrigin(), retry);
  };
  return {
    changed,
    peekSummary: (subject: ArticleSubject) =>
      drafts.get(articleDraftKey(subject))?.draft,
    summary,
    pendingNames,
    creation,
    titleFocus,
    pending: (subject: ArticleSubject) =>
      pendingNames.get().has(formatRef(subject)),
    hasPending: () => creation.get().pending || pendingNames.get().size > 0,
    saveSummary: (subject: ArticleSubject) =>
      summary(subject).save(async (text) => {
        if (workspace.readOnly) return err("This world is read-only.");
        // The command validates the active identity against the canonical graph.
        const result = await bible.execute({
          type: "setArticleMetadata",
          ref: subject,
          summary: text === "" ? null : text,
        });
        if (result.isErr()) return err(message(result.error));
        await bible.refresh();
        return ok(bible.error.get() === null);
      }),
    async create(request: CreationRequest = {}) {
      if (workspace.readOnly || creation.get().pending) return;
      const { inside, kind, destination, paneId } = request;
      if (
        retry &&
        retry.inside === inside &&
        retry.kind === kind &&
        retry.destination === destination &&
        retry.paneId === paneId
      ) {
        await reopen();
        return;
      }
      retry = null;
      const origin = watchOrigin(paneId);
      creation.set({ pending: true, problem: null, saved: null });
      try {
        const loaded = await loadStory(bible.storage);
        if (loaded.isErr()) {
          creation.set({
            pending: false,
            problem: message(loaded.error),
            saved: null,
          });
          return;
        }
        const story = activeStory(loaded.value);
        const article =
          kind ??
          (inside === undefined
            ? "person"
            : suggestedKind(
                story,
                flatFolders(wikiTree(story).folders),
                inside,
              ));
        const folderId = destination === undefined ? inside : destination;
        const filing = folderId === undefined ? {} : { folderId };
        const id = nanoid(10);
        const name = `Untitled ${ARTICLE_KINDS.find((k) => k.kind === article)?.label.toLowerCase() ?? "article"}`;
        const command: StoryCommand =
          article === "person" || article === "organization"
            ? {
                type: "addActor",
                id,
                name,
                kind: article,
                notes: "",
                ...filing,
              }
            : article === "object"
              ? { type: "addObject", id, name, notes: "", ...filing }
              : {
                  type: "addEntity",
                  id,
                  name,
                  kind: article,
                  notes: "",
                  ...filing,
                };
        const result = await bible.execute(command);
        if (result.isErr()) {
          creation.set({
            pending: false,
            problem: message(result.error),
            saved: null,
          });
          return;
        }
        const subject: ArticleSubject = {
          kind:
            article === "person" || article === "organization"
              ? "actor"
              : article === "object"
                ? "object"
                : "entity",
          id,
        };
        await refreshSaved(subject, origin, request);
      } finally {
        origin.stop();
      }
    },
    reopen,
    dismissCreated,
  };
}

export function articleRecord(story: Story, subject: ArticleSubject) {
  return (
    subject.kind === "actor"
      ? story.actors
      : subject.kind === "object"
        ? story.objects
        : story.entities
  ).find((r) => r.id === subject.id);
}
export type Articles = ReturnType<typeof createArticles>;
