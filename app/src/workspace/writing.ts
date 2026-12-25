/** One ephemeral, ownership-checked view for counts, Find and manuscript delivery. */

import { err } from "neverthrow";
import type { ArticleDrafts } from "~/app/article-drafts";
import type { Bible } from "~/app/bible";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import { subscribeDocumentEditor } from "~/editor/document-editor";
import type { ManuscriptFile, ManuscriptTitle } from "~/manuscript/download";
import {
  type ManuscriptProjection,
  projectManuscript,
} from "~/manuscript/projection";
import {
  readSavedWriting,
  type SavedPage,
  type SavedWriting,
} from "~/manuscript/saved-view";
import type { StoredDocument } from "~/storage/types";
import type { DocumentSession } from "./document-session";
import { deliverManuscript } from "./manuscript-download";
import { createStore } from "./store";
import type { Workspace } from "./workspace";
import {
  savedMetadata,
  type WritingMetadata,
  type WritingMetadataSource,
} from "./writing-metadata";

export type WritingPage = {
  readonly page: SavedPage;
  readonly metadata: WritingMetadata;
  readonly projection: ManuscriptProjection | null;
  readonly status: "saved" | "unsaved" | "failed";
  readonly incomplete: boolean;
  /** A closed editor's committed body is awaiting version validation. */
  readonly checking: boolean;
};
export type WritingState =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | {
      readonly kind: "ready";
      readonly scope: string;
      readonly saved: boolean;
      readonly pages: readonly WritingPage[];
      readonly scenes: readonly WritingPage[];
      readonly words: number;
      readonly approximate: boolean;
      readonly manuscriptComplete: boolean;
      readonly searchComplete: boolean;
      readonly status: "saved" | "unsaved" | "failed";
      readonly problems: SavedWriting["problems"];
    };

export function createWriting({
  workspace,
  bible,
  articleDrafts,
  version = "main",
  currentVersion,
  titleCheckpoint,
  metadata,
}: {
  workspace: Workspace;
  bible: Bible;
  articleDrafts: ArticleDrafts;
  version?: string;
  /** A checkout reloads the app; also reject a checkout racing a saved read. */
  currentVersion?: () => Promise<string | null>;
  metadata?: WritingMetadataSource;
  titleCheckpoint?: () => (titles: readonly ManuscriptTitle[]) => boolean;
}) {
  const state = createStore<WritingState>({ kind: "loading" });
  const scope = `${workspace.worldId}:${version}`;
  let saved: SavedWriting | null = null;
  let epoch = 0;
  let active = true;
  let lifetime = 0;
  let downloading = false;
  let queued = false;
  let pending: Promise<void> | null = null;
  let reread = false;
  // A committed save supersedes the old body before its version check settles.
  // Keep live editors usable, but never fall back to that old body on close.
  const verifying = new Set<string>();
  const subscriptions = new Map<DocumentSession, () => void>();
  // Identity caches ensure a key in one editor never projects another body.
  let projections = new WeakMap<object, ManuscriptProjection | null>();
  // A stream observed in this live editor is different from recovery on reopen.
  const liveSegments = new WeakMap<object, Set<string>>();
  const project = (tree: object, live = false) => {
    if (!projections.has(tree)) {
      const result = projectManuscript(live ? canonicalize(tree) : tree);
      projections.set(tree, result.isOk() ? result.value : null);
    }
    return projections.get(tree) ?? null;
  };
  const statusOf = (session: DocumentSession): WritingPage["status"] => {
    const status = session.status.get().kind;
    return status === "failed" || status === "invalid"
      ? "failed"
      : session.hasUnsavedChanges()
        ? "unsaved"
        : "saved";
  };
  const publish = () => {
    if (!active || saved === null) return;
    const drafts = workspace.readOnly ? [] : articleDrafts.writing();
    const pages = saved.pages.map((page): WritingPage => {
      const visibleMetadata = workspace.readOnly
        ? savedMetadata(page)
        : (metadata?.read(page) ?? savedMetadata(page));
      if (!("body" in page))
        return {
          page,
          metadata: visibleMetadata,
          projection: null,
          status: "saved",
          incomplete: false,
          checking: false,
        };
      const body = page.body;
      if (body.kind === "problem") {
        // Only malformed content has a safe owner whose repair can be retried.
        const session =
          !workspace.readOnly && body.problem.reason === "invalid_content"
            ? workspace.session(body.problem.documentId)
            : undefined;
        return {
          page,
          metadata: visibleMetadata,
          projection: null,
          status: session ? statusOf(session) : "saved",
          incomplete: true,
          checking: false,
        };
      }
      const stored = body.kind === "ready" ? project(body.content) : null;
      const session =
        body.kind === "ready" && !workspace.readOnly
          ? workspace.session(body.documentId)
          : undefined;
      const draft = drafts.find((d) =>
        body.kind === "ready"
          ? d.documentId === body.documentId
          : page.kind === "article" &&
            d.documentId === null &&
            d.subject.kind === page.ref.kind &&
            d.subject.id === page.ref.id,
      );
      const editor = draft?.editor ?? session?.editor;
      const knownSegments = editor ? liveSegments.get(editor) : undefined;
      const liveGeneration =
        stored?.incompleteSegmentIds.every((id) => knownSegments?.has(id)) ??
        false;
      const recovery = stored?.complete === false && !liveGeneration;
      let projection =
        body.kind === "ready" && verifying.has(body.documentId) ? null : stored;
      if (editor) {
        // Until a fresh read confirms recovery, the whole live tree is
        // untrusted: Accept can unwrap, merge or replace the original segment.
        // Retain only the saved safe projection. Other documents stay live.
        if (!recovery) {
          projection = project(editor.children, true);
          if (projection && projection.incompleteSegmentIds.length > 0) {
            const observed = knownSegments ?? new Set<string>();
            for (const id of projection.incompleteSegmentIds) observed.add(id);
            liveSegments.set(editor, observed);
          }
        }
      }
      return {
        page,
        metadata: visibleMetadata,
        projection,
        checking:
          body.kind === "ready" &&
          verifying.has(body.documentId) &&
          editor === undefined,
        status: draft
          ? draft.problem
            ? "failed"
            : articleDrafts.unsaved(draft.subject)
              ? "unsaved"
              : "saved"
          : session
            ? statusOf(session)
            : "saved",
        incomplete:
          (body.kind === "ready" && stored === null) ||
          (body.kind === "ready" &&
            verifying.has(body.documentId) &&
            editor === undefined) ||
          (editor !== undefined && projection === null) ||
          recovery ||
          projection?.complete === false,
      };
    });
    const scenes = pages.filter((p) => p.page.kind === "scene");
    const manuscriptComplete =
      saved.manuscriptComplete && scenes.every((p) => !p.incomplete);
    state.set({
      kind: "ready",
      scope,
      saved: workspace.readOnly,
      pages,
      scenes,
      words: scenes.reduce(
        (sum, p) => sum + (p.projection?.count.words ?? 0),
        0,
      ),
      approximate: scenes.some((p) => p.projection?.count.approximate),
      manuscriptComplete,
      searchComplete: saved.searchComplete && pages.every((p) => !p.incomplete),
      status: pages.some((p) => p.status === "failed")
        ? "failed"
        : pages.some((p) => p.status === "unsaved")
          ? "unsaved"
          : "saved",
      problems: saved.problems,
    });
  };
  const changed = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      publish();
    });
  };
  const sessionsChanged = () => {
    const current = new Set(
      [...workspace.loaded.get()].flatMap((id) => {
        const session = workspace.session(id);
        return session ? [session] : [];
      }),
    );
    for (const [session, stop] of subscriptions) {
      if (current.has(session)) continue;
      stop();
      subscriptions.delete(session);
    }
    for (const session of current) {
      if (subscriptions.has(session)) continue;
      const stopEditor = subscribeDocumentEditor(session.editor, changed);
      const stopStatus = session.status.subscribe(changed);
      subscriptions.set(session, () => {
        stopEditor();
        stopStatus();
      });
    }
    changed();
  };
  const clear = () => {
    epoch++;
    saved = null;
    verifying.clear();
    projections = new WeakMap();
    state.set({ kind: "loading" });
  };
  const refresh = (): Promise<void> => {
    if (!active) return Promise.resolve();
    clear();
    if (pending) {
      reread = true;
      return pending;
    }
    // Defer startup so pending exists even for a synchronously resolving read.
    const work = Promise.resolve()
      .then(async () => {
        do {
          reread = false;
          const ticket = epoch;
          const before = currentVersion ? await currentVersion() : version;
          const result = await readSavedWriting(bible.storage);
          const after = currentVersion ? await currentVersion() : version;
          if (!active || ticket !== epoch) continue;
          // Release ownership before notifying subscribers. A refresh requested
          // during publication must start a new read, not join a finished loop.
          pending = null;
          if (before !== version || after !== version) {
            state.set({
              kind: "error",
              message:
                "The worldline changed. Reopen this world to read its writing.",
            });
          } else if (result.isErr()) {
            state.set({
              kind: "error",
              message:
                "The manuscript could not be read. Refresh to try again.",
            });
          } else {
            saved = result.value;
            publish(); // Reads never capture live trees: use the newest editor now.
          }
          return;
        } while (reread && active);
      })
      .finally(() => {
        if (pending === work) pending = null;
      });
    pending = work;
    return work;
  };
  const savedTickets = new Map<string, number>();
  const documentSaved = async (document: StoredDocument) => {
    if (!active) return;
    const page = saved?.pages.find(
      (page) =>
        "body" in page &&
        page.body.kind === "ready" &&
        page.body.documentId === document.id,
    );
    // Ownership invalidation, unknown/new documents and recovery need a full
    // coherent read. Invalidate synchronously, before any version-check await:
    // a captured read must not publish a body superseded by this commit.
    if (
      !saved ||
      pending ||
      !page ||
      !("body" in page) ||
      page.body.kind !== "ready" ||
      project(page.body.content)?.complete !== true
    ) {
      await refresh();
      return;
    }
    const content = validateDocument(document.content);
    if (content.isErr()) {
      await refresh();
      return;
    }
    const ticket = (savedTickets.get(document.id) ?? 0) + 1;
    savedTickets.set(document.id, ticket);
    const lifetime = epoch;
    verifying.add(document.id);
    changed();
    const identity = currentVersion ? await currentVersion() : version;
    if (
      !active ||
      lifetime !== epoch ||
      savedTickets.get(document.id) !== ticket
    )
      return;
    if (identity !== version) {
      clear();
      state.set({
        kind: "error",
        message:
          "The worldline changed. Reopen this world to read its writing.",
      });
      return;
    }
    const next = {
      ...page,
      ...(page.kind === "draft" ? { title: document.title } : {}),
      body: {
        kind: "ready" as const,
        documentId: document.id,
        content: content.value,
        updatedAt: document.updatedAt,
      },
    };
    // Use the committed record, never updatedAt as a revision token. Unchanged
    // bodies retain their immutable identity and cached projections.
    const pages = saved.pages.map((p) => (p === page ? next : p));
    saved = {
      ...saved,
      pages,
      scenes: pages.filter((p) => p.kind === "scene"),
    };
    verifying.delete(document.id);
    changed();
  };
  const stops = [
    ...(metadata?.changes.map((source) => source.subscribe(changed)) ?? []),
    bible.committed.subscribe(() => {
      lifetime++;
      void refresh();
    }),
    workspace.documentChanges.subscribe(() => {
      const change = workspace.documentChanges.get();
      if (change?.kind === "saved") void documentSaved(change.document);
      else void refresh();
    }),
    workspace.connection.status.subscribe(() => {
      // An in-flight coherent read already retries against the new connection.
      // Invalidating it on its own retry would loop on a persistent failure.
      if (pending === null) void refresh();
    }),
    workspace.loaded.subscribe(sessionsChanged),
    articleDrafts.changed.subscribe(changed),
  ];
  sessionsChanged();
  return {
    state,
    refresh,
    async download(
      deliver: (file: ManuscriptFile) => void,
      signal: AbortSignal,
    ) {
      if (downloading)
        return err(["A manuscript download is already being prepared."]);
      downloading = true;
      const ticket = lifetime;
      try {
        return await deliverManuscript({
          workspace,
          storage: bible.storage,
          currentVersion: async () =>
            !currentVersion || (await currentVersion()) === version,
          valid: () => active && lifetime === ticket && !signal.aborted,
          deliver,
          ...(titleCheckpoint ? { titlesUnchanged: titleCheckpoint() } : {}),
        });
      } finally {
        downloading = false;
      }
    },
    suspend() {
      active = false;
      lifetime++;
      clear();
    },
    resume() {
      if (active) return;
      active = true;
      void refresh();
    },
    dispose() {
      active = false;
      lifetime++;
      clear();
      for (const stop of stops) stop();
      for (const stop of subscriptions.values()) stop();
      subscriptions.clear();
    },
  };
}
export type Writing = ReturnType<typeof createWriting>;
