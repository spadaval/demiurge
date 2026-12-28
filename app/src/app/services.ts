import { err, ok } from "neverthrow";
import { type Account, noAccount } from "~/account/account";
import { createAgentDefaultsStore } from "~/agent/defaults";
import { createRuleSandbox } from "~/agent/rule-sandbox";
import { createScriptSandbox } from "~/agent/script-sandbox";
import { createProviderStore } from "~/generate/providers";
import { createSharedSettings } from "~/generate/shared-settings";
import { createLayerStore } from "~/layers/state";
import type { Fetch } from "~/llm/types";
import { createWorldRules, type WorldRulesService } from "~/story/rules";
import { registerTrashGuard, watchBeats } from "~/story/store";
import { trashedDocuments } from "~/story/trash";
import { prepareWiki } from "~/story/wiki";
import { readingBodies } from "~/sync/bodies";
import type { SyncTransport } from "~/sync/transport";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createFind } from "~/workspace/find";
import type { KeyValueStore } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { createWriting } from "~/workspace/writing";
import { createAppAgentMarks } from "./agent-marks";
import { type AppUpdate, createAppUpdate } from "./app-update";
import { createArticleDrafts, isArticleSubject } from "./article-drafts";
import { createArticles } from "./articles";
import { createBeatFolds } from "./beat-folding";
import { createBible } from "./bible";
import { createCoAuthor } from "./co-author";
import { createDocumentWork } from "./document-work";
import { documentDraftKey } from "./draft-key";
import type { Environment } from "./environment";
import { createFolders } from "./folders";
import { createFormDrafts } from "./form-drafts";
import { createGeneration } from "./generation";
import type { HistorySession } from "./history-session";
import type { AppServices } from "./hooks";
import { importUrl } from "./import-mode";
import type { LayerSource } from "./layers";
import { createAppManuscript } from "./manuscript";
import { createManuscriptPages } from "./manuscript-pages";
import { createObjects, objectOfKey, storedName } from "./objects";
import { createPageViewStore } from "./page-view";
import { createRecordDrafts } from "./record-drafts";
import { createRenames } from "./renames";
import { createRuleChecks } from "./rule-checks";
import { createRuleEdits } from "./rule-edits";
import { createRulesViewStore } from "./rules-view";
import { createScratchpad } from "./scratchpad";
import { createScratchpadProcess } from "./scratchpad-process";
import { createSidebarStore } from "./sidebar";
import { createSimulations } from "./simulations";
import { createStorageNoticeStore } from "./storage-notice";
import { createStoryReviews } from "./story-reviews";
import { createAppTrees } from "./story-trees";
import { createAppSync } from "./sync";
import { describeBodyError } from "./sync-words";
import { createAppTalk } from "./talk";
import { createTimelineViewStore } from "./timeline-view";
import { createTitleDrafts } from "./title-drafts";
import { createTrash } from "./trash";
import { createAppUndo, refreshViews } from "./undo";
import { createWhatNext } from "./what-next";
import {
  createReviewWork,
  holdsOffSync,
  preventDeparture,
} from "./work-guards";
import { createAppWorldStore, loadLegacyAliases } from "./world";
import { createWorldFile } from "./world-file";
import { createWorldHome } from "./world-home";
import type { WorldManagement } from "./world-management";
import { createWritingMetadata } from "./writing-metadata";

export interface AppServicesInput {
  readonly workspace: Workspace;
  /** Workspace UI state and configuration per world (localStorage in the browser). */
  readonly keyValue: KeyValueStore;
  readonly layerSource: LayerSource;
  readonly environment: Environment;
  readonly history?: HistorySession;
  /** Sends generation requests. Defaults to the global `fetch`. */
  readonly fetch?: Fetch;
  /** Loads the import page. Defaults to reloading the page with `?import`. */
  readonly openImport?: () => void;
  /** Per-tab update controller. Defaults to an idle controller in tests. */
  readonly appUpdate?: AppUpdate;
  readonly worlds?: WorldManagement;
  /** Who is signed in. Defaults to a site without accounts. */
  readonly account?: Account;
  /** Runs the world's rules. Defaults to the browser's sandbox. */
  readonly rules?: WorldRulesService;
  /** Reaches the server worlds sync with. Without it nothing here syncs. */
  readonly transport?: SyncTransport;
}

/** Creates the app's services around a workspace and loads what they show. */
export async function createAppServices(
  input: AppServicesInput,
): Promise<AppServices> {
  const { workspace, keyValue } = input;
  const bible = createBible(
    createConnectedStorage(workspace.connection, workspace.readOnly),
  );
  // An open document saves its scene's beats with its prose, not through
  // `bible.storage`.
  workspace.documentChanges.subscribe(() => {
    const change = workspace.documentChanges.get();
    if (change?.kind === "saved" && change.beats) void bible.refresh();
  });
  // For showing what was sent to a model, which may be on another device.
  const behindText = input.transport
    ? readingBodies(
        {
          storage: bible.storage,
          transport: input.transport,
          off: () => sync.state.get().mode === "off",
        },
        describeBodyError,
      )
    : bible.storage;
  const world = createAppWorldStore(workspace, bible.storage);
  if (!workspace.readOnly) {
    // Starter folders and legacy world entries become bible records once,
    // before the first read. A failure leaves the bible as it was: a story
    // that won't load is reported by the read below, so only a failed
    // write is worth a warning here.
    const prepared = await prepareWiki(bible.storage);
    if (
      prepared.isErr() &&
      (prepared.error.kind === "failure" || prepared.error.kind === "read_only")
    ) {
      console.warn(
        `Could not prepare the World Wiki for world ${workspace.worldId}`,
        prepared.error,
      );
    }
  }
  const legacyAliases = await loadLegacyAliases(world);
  const manuscript = createAppManuscript(workspace, world, bible);
  const providers = createProviderStore(keyValue, workspace.worldId);
  const { prose: profile, agent, ideas } = providers.profiles;
  const defaults = createAgentDefaultsStore(keyValue, workspace.worldId);
  // Talk turns write the bible through the bible service's storage, so what
  // the model changes shows in open scenes and the World inspector at once.
  const ruleChecks = createRuleChecks({
    bible,
    service: input.rules ?? createWorldRules({ sandbox: createRuleSandbox() }),
  });
  const rules = ruleChecks.service;
  const talk = createAppTalk({
    storage: bible.storage,
    behindText,
    async beforeContext() {
      await workspace.flushAll();
      const saves = await Promise.all(
        [...workspace.loaded.get()].map((id) => workspace.session(id)?.flush()),
      );
      // What is typed after Send is no part of the message, so only a save
      // that failed stands in its way: the writer goes on writing beside it.
      if (
        articleDrafts.hasUnsavedChanges() ||
        saves.some(
          (save) => save?.kind === "failed" || save?.kind === "invalid",
        )
      )
        return err({
          kind: "invalid_scope",
          message:
            "What you wrote on the page could not be saved, so this was not sent. Your message is kept.",
        });
      return ok(undefined);
    },
    // Called once a message is sent, when everything here has been made.
    subject: (id) => coAuthor.settle(id),
    scripts: createScriptSandbox(),
    rules,
    // An agent reads what is on the page, and writes under it as an undo does.
    prose: {
      live: (id) =>
        workspace.session(id)?.editor.children ??
        articleDrafts.pending(id)?.children,
      write: (request, starting) =>
        workspace
          .writeOutside({
            ...request,
            ready: (documents) =>
              undo.ready(documents) ??
              ([...documents].some((id) => articleDrafts.pending(id)) ||
              starting?.some(
                (ref) => isArticleSubject(ref) && articleDrafts.unsaved(ref),
              )
                ? "The article's first text is still being saved. Try again once it is."
                : null),
          })
          .andTee(() => {
            for (const id of request.documents) void agentMarks.load(id);
          }),
    },
    profile: agent,
    defaults,
    readOnly: workspace.readOnly,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  const trees = createAppTrees({
    storage: bible.storage,
    behindText,
    profile,
    ideas,
    keyValue,
    worldId: workspace.worldId,
    readOnly: workspace.readOnly,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  await Promise.all([
    trees.refresh(),
    // Reads the bible too.
    manuscript.refresh(),
    talk.refresh(),
  ]);
  const generation = createGeneration({
    workspace,
    storage: bible.storage,
    behindText,
    world,
    manuscript,
    profile,
    ideas,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  const titleDrafts = createTitleDrafts();
  const articleDrafts = createArticleDrafts(bible, workspace);
  const manuscriptPages = createManuscriptPages(bible, workspace);
  const sidebar = createSidebarStore(keyValue, workspace.worldId);
  const folders = createFolders(bible, workspace);
  const articles = createArticles(bible, workspace);
  /** The version storage has open, which another tab may have changed. */
  const openVersion = () =>
    bible.storage.sync.place().map(({ version }): string | null => version);
  const renames = createRenames((key) => {
    const target = objectOfKey(key);
    const state = bible.state.get();
    return (
      target &&
      storedName(target, {
        story: state.kind === "ready" ? state.story : null,
        trees,
        talk,
        workspace,
      })
    );
  });
  const writing = createWriting({
    metadata: createWritingMetadata({
      titleDrafts,
      manuscriptPages,
      renames,
      articles,
      folders,
    }),
    workspace,
    bible,
    articleDrafts,
    titleCheckpoint() {
      const scene = titleDrafts.checkpoint();
      const container = manuscriptPages.titleCheckpoint();
      const row = renames.checkpoint();
      return (titles) =>
        titles.every(
          (title) =>
            row(`${title.kind}:${title.id}`) &&
            (title.kind === "scene"
              ? scene(documentDraftKey(title.documentId))
              : container(title.kind, title.id)),
        );
    },
    version: input.history?.active ?? "main",
    ...(input.history
      ? { currentVersion: () => openVersion().unwrapOr(null) }
      : {}),
  });
  await writing.refresh();
  const scratchpad = createScratchpad(bible, workspace);
  const coAuthor = createCoAuthor({
    keyValue,
    workspace,
    bible,
    talk,
    scratchpad,
  });
  const home = createWorldHome({
    name: input.environment.worldName,
    worldId: workspace.worldId,
    writable: !workspace.readOnly,
    bible,
    ...(input.worlds ? { worlds: input.worlds } : {}),
  });
  const documentWork = createDocumentWork(
    workspace,
    input.history?.active ?? "main",
  );
  const trash = createTrash({
    documentWork,
    bible,
    workspace,
    articles,
    articleDrafts,
    titleDrafts,
    generation,
    talk,
  });
  documentWork.setBlocked((id) =>
    trash.suspended.get().has(documentDraftKey(id)),
  );
  registerTrashGuard(bible.storage, trash.prepare);
  watchBeats(bible.storage, workspace.refreshBeats);
  const undo = createAppUndo({
    workspace,
    bible,
    trees,
    talk,
    manuscript,
    generation,
    documentWork,
    articles,
    articleDrafts,
    titleDrafts,
    renames,
    trash,
  });
  const agentMarks = createAppAgentMarks({
    storage: bible.storage,
    talk,
    readOnly: workspace.readOnly,
  });
  const appUpdate =
    input.appUpdate ??
    createAppUpdate({
      pageBuild: null,
      serviceWorker: null,
    });
  appUpdate.setPersistence({
    flush: () => workspace.flushAll(),
    hasUnsavedChanges: () => workspace.hasUnsavedChanges(),
  });
  const reviewWork = createReviewWork();
  const reviews = createStoryReviews({
    storage: bible.storage,
    work: reviewWork,
    readOnly: workspace.readOnly,
    scope: () => `${workspace.worldId}:${input.history?.active ?? "main"}`,
    ...(input.history
      ? {
          version: () =>
            bible.storage.sync.place().map(({ version }) => version),
        }
      : {}),
    active: () =>
      !appUpdate.state.get().reloading &&
      workspace.connection.status.get().kind === "open",
  });
  const reconcileWork = (confirmMissing: boolean) => {
    const state = bible.state.get();
    if (state.kind !== "ready" || bible.error.get()) return;
    documentWork.reconcile(
      trashedDocuments(state.story),
      new Set(workspace.documents.get().map((d) => d.id)),
      confirmMissing,
    );
  };
  bible.state.subscribe(() => reconcileWork(false));
  workspace.documents.subscribe(() => reconcileWork(true));
  const objects = createObjects({
    bible,
    workspace,
    manuscript,
    manuscriptPages,
    folders,
    trash,
    trees,
    talk,
    sidebar,
    renames,
  });
  const records = createRecordDrafts(bible, (text) =>
    objects.notice.set({ text, error: true }),
  );
  const rulesView = createRulesViewStore(keyValue, workspace.worldId);
  const ruleEdits = createRuleEdits({
    bible,
    objects,
    records,
    checks: ruleChecks,
    view: rulesView,
  });
  const whatNext = createWhatNext({
    documentWork,
    workspace,
    bible,
    manuscript,
    generation,
    objects,
  });
  const simulations = createSimulations({
    keyValue,
    workspace,
    bible,
    undo,
    objects,
    documentWork,
    generation,
    whatNext,
    profile: agent,
    sandbox: rules.sandbox,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  const sync = createAppSync({
    workspace,
    bible,
    undo,
    environment: input.environment,
    server:
      input.transport && input.worlds
        ? { transport: input.transport, registry: input.worlds.registry }
        : null,
    name: () => home.name.get() ?? "",
    settings: createSharedSettings(
      bible.storage,
      providers,
      defaults,
      keyValue,
      workspace.worldId,
    ),
    waitsFor: () => holdsOffSync(services),
    async refresh(written) {
      await refreshViews(
        { workspace, documentWork, manuscript, talk, trash, trees },
        written,
      );
      for (const { id } of written.documents) void agentMarks.load(id);
    },
  });
  const services: AppServices = {
    sync,
    account: input.account ?? noAccount,
    whatNext,
    simulations,
    documentWork,
    writing,
    find: createFind(writing),
    processScratchpad: createScratchpadProcess({
      reviews,
      profile: agent,
      readOnly: workspace.readOnly,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    }),
    reviewWork,
    reviews,
    workspace,
    ...(home.worlds ? { worlds: home.worlds } : {}),
    home,
    folders,
    manuscriptPages,
    articles,
    world,
    legacyAliases,
    manuscript,
    layers: createLayerStore(keyValue, workspace.worldId),
    pageView: createPageViewStore(keyValue, workspace.worldId),
    beatFolds: createBeatFolds(keyValue, workspace.worldId),
    timelineView: createTimelineViewStore(keyValue, workspace.worldId),
    storageNotice: createStorageNoticeStore(keyValue),
    sidebar,
    layerSource: input.layerSource,
    environment: input.environment,
    ...(input.history ? { history: input.history } : {}),
    bible,
    behindText,
    models: {
      agent,
      ideas,
      providers,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    },
    generation,
    trees,
    talk,
    rules,
    ruleChecks,
    ruleEdits,
    rulesView,
    coAuthor,
    titleDrafts,
    worldFile: createWorldFile({
      storage: bible.storage,
      readOnly: workspace.readOnly,
      demo: input.environment.storage === "memory",
      worldName: () => home.name.get(),
      saves: workspace,
      openImport: () => {
        void appUpdate.leave(() => {
          if (input.openImport) input.openImport();
          else window.location.assign(importUrl(window.location.href, true));
          return true;
        });
      },
    }),
    articleDrafts,
    scratchpad,
    trash,
    undo,
    agentMarks,
    objects,
    records,
    forms: createFormDrafts(),
    appUpdate,
  };
  appUpdate.addGuard(() => preventDeparture(services, "leaving this world"));
  return services;
}
