import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { Account } from "~/account/account";
import type { ProfileStore } from "~/generate/profile";
import type { ProviderStore } from "~/generate/providers";
import type { LayerStore } from "~/layers/state";
import type { Fetch } from "~/llm/types";
import type { StorageAdapter } from "~/storage/types";
import type { WorldRulesService } from "~/story/rules";
import type { Find } from "~/workspace/find";
import { ReloadGuards } from "~/workspace/reload-guard";
import type { Store } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Writing } from "~/workspace/writing";
import type { WorldStore } from "~/world/store";
import type { AppAgentMarks } from "./agent-marks";
import type { AppUpdate } from "./app-update";
import type { ArticleDrafts } from "./article-drafts";
import type { Articles } from "./articles";
import type { BeatFolds } from "./beat-folding";
import type { Bible } from "./bible";
import type { CoAuthor } from "./co-author";
import type { DocumentWork } from "./document-work";
import type { Environment } from "./environment";
import type { Folders } from "./folders";
import type { FormDrafts } from "./form-drafts";
import type { Generation } from "./generation";
import type { HistorySession } from "./history-session";
import type { LayerSource } from "./layers";
import type { Manuscript } from "./manuscript";
import type { ManuscriptPages } from "./manuscript-pages";
import type { Objects } from "./objects";
import type { PageViewStore } from "./page-view";
import type { RecordDrafts } from "./record-drafts";
import type { RuleChecks } from "./rule-checks";
import type { RuleEdits } from "./rule-edits";
import type { RulesViewStore } from "./rules-view";
import type { createScratchpad } from "./scratchpad";
import type { createScratchpadProcess } from "./scratchpad-process";
import type { SidebarStore } from "./sidebar";
import type { Simulations } from "./simulations";
import type { StorageNoticeStore } from "./storage-notice";
import type { StoryReviews } from "./story-reviews";
import type { AppTrees } from "./story-trees";
import type { AppSync } from "./sync";
import type { AppTalk } from "./talk";
import type { TimelineViewStore } from "./timeline-view";
import type { TitleDrafts } from "./title-drafts";
import type { Trash } from "./trash";
import type { AppUndo } from "./undo";
import type { WhatNext } from "./what-next";
import type { createReviewWork } from "./work-guards";
import type { LegacyAliases } from "./world";
import type { WorldFile } from "./world-file";
import type { WorldHome } from "./world-home";
import type { WorldManagement } from "./world-management";

/** Everything the app's views use, created once at startup. */
export interface AppServices {
  readonly documentWork: DocumentWork;
  readonly writing: Writing;
  readonly find: Find;
  readonly processScratchpad: ReturnType<typeof createScratchpadProcess>;
  readonly reviews: StoryReviews;
  readonly reviewWork: ReturnType<typeof createReviewWork>;
  readonly workspace: Workspace;
  readonly worlds?: WorldManagement;
  readonly home: WorldHome;
  readonly folders: Folders;
  readonly manuscriptPages: ManuscriptPages;
  readonly articles: Articles;
  /** Words on records' pages that are not saved yet. */
  readonly records: RecordDrafts;
  /** What is typed in forms that were not sent. */
  readonly forms: FormDrafts;
  /** The world-facts store, wired to the workspace (see `createAppWorldStore`). */
  readonly world: WorldStore;
  /** Legacy entries' aliases, read once at open (`loadLegacyAliases`). */
  readonly legacyAliases: LegacyAliases;
  readonly manuscript: Manuscript;
  readonly layers: LayerStore;
  readonly pageView: PageViewStore;
  readonly beatFolds: BeatFolds;
  readonly timelineView: TimelineViewStore;
  readonly storageNotice: StorageNoticeStore;
  /** The sidebar's folds and collapse, per world. */
  readonly sidebar: SidebarStore;
  readonly layerSource: LayerSource;
  readonly environment: Environment;
  readonly history?: HistorySession;
  readonly generation: Generation;
  /** Who is signed in, for what is stored on the server. */
  readonly account: Account;
  /** Keeps this world and its copy on the server the same. */
  readonly sync: AppSync;
  /** The next scene, from the end of the last one. */
  readonly whatNext: WhatNext;
  /** Scenes played out by their characters, and what came of it. */
  readonly simulations: Simulations;
  readonly models: {
    fetch?: Fetch;
    agent: ProfileStore;
    ideas: ProfileStore;
    providers: ProviderStore;
  };
  /**
   * The story bible, live: the World inspector, the scene apparatus and the
   * stamp read it, and every writer of the bible goes through its storage.
   */
  readonly bible: Bible;
  /** Runs the world's rules, and holds what the last run found. */
  readonly rules: WorldRulesService;
  /** When they run, and what is known about each. */
  readonly ruleChecks: RuleChecks;
  readonly ruleEdits: RuleEdits;
  readonly rulesView: RulesViewStore;
  /** Its storage for showing what was sent, which may be on another device. */
  readonly behindText: StorageAdapter;
  /** Story trees: ideas that aren't canon, and the nodes being written. */
  readonly trees: AppTrees;
  /** Talk pages: topics, the World inbox, and their turns. */
  readonly talk: AppTalk;
  readonly coAuthor: CoAuthor;
  /** What each title field has typed, per document, across pages. */
  readonly titleDrafts: TitleDrafts;
  /** Settings, Worlds: export and import of the whole world. */
  readonly worldFile: WorldFile;
  /** The prose of articles not written yet, per article, across pages. */
  readonly articleDrafts: ArticleDrafts;
  readonly scratchpad: ReturnType<typeof createScratchpad>;
  /** Moving writing to Trash and restoring it, one identity at a time. */
  readonly trash: Trash;
  /** What each agent run changed, and taking it back. */
  readonly undo: AppUndo;
  readonly agentMarks: AppAgentMarks;
  /** Making, naming, moving and deleting things, from any menu or row. */
  readonly objects: Objects;
  /** Per-tab offline shell update status and safe reload action. */
  readonly appUpdate: AppUpdate;
}

const ServicesContext = createContext<AppServices | null>(null);

export function AppProviders({
  services,
  children,
}: {
  services: AppServices;
  children: ReactNode;
}) {
  useEffect(() => {
    const invalidate = () => {
      services.reviews.invalidate();
      services.writing.suspend();
      services.documentWork.depart();
    };
    services.writing.resume();
    services.documentWork.restore();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        services.writing.resume();
        services.documentWork.restore();
      }
    };
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("pageshow", restore);
      invalidate();
    };
  }, [services]);
  return (
    <ServicesContext value={services}>
      <ReloadGuards value={services.appUpdate.addGuard}>
        {children}
      </ReloadGuards>
    </ServicesContext>
  );
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices outside AppProviders");
  return services;
}

export const useWorkspace = (): Workspace => useServices().workspace;
export const useEnvironment = (): Environment => useServices().environment;

/**
 * Whether `waiting` has gone on long enough to say so. Reading from this device
 * never does; fetching from the server can.
 */
export function useSlow(waiting: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), 400);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);
  return waiting && slow;
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}
