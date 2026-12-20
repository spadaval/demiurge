import { err, errAsync, ok, ResultAsync } from "neverthrow";
import { createAgentDefaultsStore } from "~/agent/defaults";
import { createProviderStore } from "~/generate/providers";
import { createLayerStore } from "~/layers/state";
import type { Fetch } from "~/llm/types";
import {
  loadStory,
  type PreparedRemoval,
  registerTrashGuard,
  type StoryStoreError,
} from "~/story/store";
import { trashedDocuments } from "~/story/trash";
import { prepareWiki } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import type { KeyValueStore } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { type AppUpdate, createAppUpdate } from "./app-update";
import { createArticleDrafts } from "./article-drafts";
import { createArticles } from "./articles";
import { createBible } from "./bible";
import { describeCommandError, type Environment } from "./environment";
import { createFolders } from "./folders";
import { createGeneration } from "./generation";
import type { HistorySession } from "./history-session";
import type { AppServices } from "./hooks";
import { importUrl } from "./import-mode";
import type { LayerSource } from "./layers";
import { createAppManuscript } from "./manuscript";
import { createManuscriptPages } from "./manuscript-pages";
import { pendingPageFields } from "./page-field";
import { createScratchpad } from "./scratchpad";
import { createSidebarStore } from "./sidebar";
import { createAppTalk, nextEdited } from "./talk";
import { createTitleDrafts } from "./title-drafts";
import { createAppWorldStore, loadLegacyAliases } from "./world";
import { createWorldFile } from "./world-file";
import { createWorldHome } from "./world-home";
import type { WorldManagement } from "./world-management";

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
}

/** Creates the app's services around a workspace and loads what they show. */
export async function createAppServices(
  input: AppServicesInput,
): Promise<AppServices> {
  const { workspace, keyValue } = input;
  const world = createAppWorldStore(workspace);
  const bible = createBible(
    createConnectedStorage(workspace.connection, workspace.readOnly),
  );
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
  // Talk turns write the bible through the bible service's storage, so what
  // the model changes shows in open scenes and the World inspector at once.
  const talk = createAppTalk({
    storage: bible.storage,
    profile: agent,
    defaults: createAgentDefaultsStore(keyValue, workspace.worldId),
    readOnly: workspace.readOnly,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  await Promise.all([
    // Reads the bible too.
    manuscript.refresh(),
    talk.refresh(),
  ]);
  const generation = createGeneration({
    workspace,
    storage: bible.storage,
    world,
    manuscript,
    profile,
    ideas,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  const titleDrafts = createTitleDrafts();
  const articleDrafts = createArticleDrafts(bible, workspace);
  const scratchpad = createScratchpad(bible, workspace);
  const home = createWorldHome({
    name: input.environment.worldName,
    worldId: workspace.worldId,
    writable: !workspace.readOnly,
    bible,
    ...(input.worlds ? { worlds: input.worlds } : {}),
  });
  const manuscriptPages = createManuscriptPages(bible, workspace);
  const sidebar = createSidebarStore(keyValue, workspace.worldId);
  const folders = createFolders(bible, workspace);
  const articles = createArticles(bible, workspace);
  registerTrashGuard(bible.storage, (command) => {
    if (generation.isBusy())
      return errAsync({
        kind: "invalid_command",
        command: command.type,
        message: "Finish generation before moving writing to Trash.",
      });
    return ResultAsync.fromSafePromise(workspace.flushAll()).andThen(() => {
      if (workspace.hasUnsavedChanges())
        return errAsync<PreparedRemoval, StoryStoreError>({
          kind: "invalid_command",
          command: command.type,
          message:
            "Writing could not be saved. The editor and original record were kept.",
        });
      return loadStory(bible.storage).andThen((story) => {
        const kind = command.type.slice(6).toLowerCase() as
          | "scene"
          | "actor"
          | "object"
          | "entity"
          | "document";
        const ids =
          "id" in command
            ? trashedDocuments({ ...story, trash: [{ kind, id: command.id }] })
            : new Set<string>();
        const tabs = workspace.tabs.get();
        const rollback = async () => {
          for (const pane of tabs.panes)
            for (const [index, id] of pane.open.entries())
              if (ids.has(id)) {
                await workspace.commands.openDocument(id, {
                  paneId: pane.id,
                  background: true,
                });
                if (pane.preview !== id)
                  workspace.commands.keepTab(id, pane.id);
                workspace.commands.moveTab(pane.id, id, index);
              }
        };
        return new ResultAsync(
          (async () => {
            for (const id of ids) {
              const closed = await workspace.commands.closeTab(id);
              if (closed.isErr()) {
                await rollback();
                return err<PreparedRemoval, StoryStoreError>({
                  kind: "invalid_command",
                  command: command.type,
                  message: `The document could not close. ${describeCommandError(closed.error)}`,
                });
              }
            }
            return ok<PreparedRemoval, StoryStoreError>({
              rollback,
              afterCommit: async () => {
                await workspace.refreshDocuments();
              },
            });
          })(),
        );
      });
    });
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
  appUpdate.addGuard(() => {
    if (generation.isBusy() || talk.running.get().size > 0) {
      return "Finish or stop generation before leaving this world.";
    }
    if (bible.edits.pending() || talk.hasPendingEdits()) {
      return "An edit is still saving. Try again once it finishes.";
    }
    if ([...talk.nextTurns.get().values()].some(nextEdited)) {
      return "Send or discard the edited Talk request before leaving this world.";
    }
    if (titleDrafts.hasPending()) {
      return "Save or finish the edited title before leaving this world.";
    }
    const pending = pendingPageFields({
      sidebar,
      folders,
      home,
      articles,
      manuscriptPages,
    });
    if (pending)
      return `Save or discard unfinished ${pending} before leaving this world.`;
    if (
      [...talk.unsent.get().values()].some(
        (draft) => draft.text.trim() !== "" || draft.title.trim() !== "",
      )
    ) {
      return "Send or clear unsent Talk drafts before leaving this world.";
    }
    return null;
  });
  return {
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
    sidebar,
    layerSource: input.layerSource,
    environment: input.environment,
    ...(input.history ? { history: input.history } : {}),
    bible,
    models: {
      agent,
      ideas,
      providers,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    },
    generation,
    talk,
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
    appUpdate,
  };
}
