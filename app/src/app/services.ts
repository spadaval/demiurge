import { createAgentDefaultsStore } from "~/agent/defaults";
import { createProfileStore, withFallback } from "~/generate/profile";
import { createLayerStore } from "~/layers/state";
import type { Fetch } from "~/llm/types";
import { prepareWiki } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import type { KeyValueStore } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { createArticleDrafts } from "./article-drafts";
import { createBible } from "./bible";
import type { Environment } from "./environment";
import { createGeneration } from "./generation";
import type { HistorySession } from "./history-session";
import type { AppServices } from "./hooks";
import { importUrl } from "./import-mode";
import type { LayerSource } from "./layers";
import { createAppManuscript } from "./manuscript";
import { createSidebarStore } from "./sidebar";
import { createAppTalk } from "./talk";
import { createTitleDrafts } from "./title-drafts";
import { createAppWorldStore, loadLegacyAliases } from "./world";
import { createWorldFile } from "./world-file";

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
  const profile = createProfileStore(keyValue, workspace.worldId);
  const agent = createProfileStore(keyValue, workspace.worldId, "agent");
  const ideas = createProfileStore(keyValue, workspace.worldId, "ideas");
  const review = withFallback(agent, profile);
  // Talk turns write the bible through the bible service's storage, so what
  // the model changes shows in open scenes and the World inspector at once.
  const talk = createAppTalk({
    storage: bible.storage,
    profile: review,
    defaults: createAgentDefaultsStore(keyValue, workspace.worldId),
    readOnly: workspace.readOnly,
    ...(input.fetch ? { fetch: input.fetch } : {}),
  });
  await Promise.all([
    // Reads the bible too.
    manuscript.refresh(),
    talk.refresh(),
  ]);
  return {
    workspace,
    world,
    legacyAliases,
    manuscript,
    layers: createLayerStore(keyValue, workspace.worldId),
    sidebar: createSidebarStore(keyValue, workspace.worldId),
    layerSource: input.layerSource,
    environment: input.environment,
    ...(input.history ? { history: input.history } : {}),
    bible,
    models: {
      agent,
      ideas,
      review,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    },
    generation: createGeneration({
      workspace,
      storage: bible.storage,
      world,
      manuscript,
      profile,
      ideas,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    }),
    talk,
    titleDrafts: createTitleDrafts(),
    worldFile: createWorldFile({
      storage: bible.storage,
      readOnly: workspace.readOnly,
      demo: input.environment.storage === "memory",
      worldName: input.environment.worldName,
      saves: workspace,
      openImport:
        input.openImport ??
        (() => window.location.assign(importUrl(window.location.href, true))),
    }),
    articleDrafts: createArticleDrafts(bible, workspace),
  };
}
