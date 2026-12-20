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

/** Creation and summaries belong to records, including while no pane shows them. */
export function createArticles(bible: Bible, workspace: Workspace) {
  const drafts = new Map<
    string,
    { subject: ArticleSubject; draft: ReturnType<typeof createPageField> }
  >();
  const pendingNames = createStore<ReadonlyMap<string, string>>(new Map());
  const creation = createStore({
    pending: false,
    problem: null as string | null,
    saved: null as ArticleSubject | null,
  });
  const titleFocus = createStore<{ tab: string; paneId: string } | null>(null);
  workspace.tabs.subscribe(() => {
    const focus = titleFocus.get();
    if (!focus) return;
    const tabs = workspace.tabs.get();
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
    for (const { subject, draft } of drafts.values()) {
      const record = articleRecord(state.story, subject);
      if (record) draft.observe(record.summary ?? "");
    }
  });
  const open = (subject: ArticleSubject, paneId?: string) => {
    const state = bible.state.get();
    if (state.kind !== "ready" || !refExists(state.story, subject))
      return false;
    const pane = paneOf(workspace.tabs.get(), paneId);
    const tab = worldTab(formatRef(subject));
    workspace.commands.openSheet(tab, { paneId: pane.id });
    workspace.commands.keepTab(tab, pane.id);
    titleFocus.set({ tab, paneId: pane.id });
    return true;
  };
  const reopen = async () => {
    const saved = creation.get().saved;
    if (!saved || creation.get().pending) return;
    const origin = paneOf(workspace.tabs.get());
    let departed = false;
    const stop = workspace.tabs.subscribe(() => {
      const tabs = workspace.tabs.get();
      if (
        tabs.activePaneId !== origin.id ||
        tabs.panes.find((p) => p.id === origin.id)?.active !== origin.active
      )
        departed = true;
    });
    creation.set({ ...creation.get(), pending: true });
    await bible.refresh();
    stop();
    const opened = !departed && open(saved, origin.id);
    creation.set({
      pending: false,
      saved: opened ? null : saved,
      problem: opened
        ? null
        : (bible.error.get() ?? "The saved article is unavailable."),
    });
  };
  return {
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
    async create({
      inside,
      kind,
      destination,
      paneId,
    }: {
      inside?: string | undefined;
      kind?: ArticleKind;
      destination?: string | null | undefined;
      paneId?: string;
    } = {}) {
      if (workspace.readOnly || creation.get().pending) return;
      if (creation.get().saved) {
        await reopen();
        return;
      }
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
        creation.set({ pending: true, problem: null, saved: subject });
        await bible.refresh();
        stop();
        const opened =
          !departed &&
          workspace.tabs.get().panes.some((p) => p.id === origin.id) &&
          open(subject, origin.id);
        creation.set({
          pending: false,
          problem: opened ? null : bible.error.get(),
          saved: opened ? null : subject,
        });
      } finally {
        stop();
      }
    },
    reopen,
    dismissCreated() {
      if (!creation.get().pending)
        creation.set({ pending: false, saved: null, problem: null });
    },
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
