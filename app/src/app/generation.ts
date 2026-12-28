import { ElementApi, NodeApi } from "platejs";
import {
  type ContextBreakdown,
  NO_SELECTION,
  type SectionSelection,
} from "~/context/builder";
import { gatherBibleContext, gatherWorldContext } from "~/context/gather";
import {
  type AssembledRecord,
  type ContextRequest,
  createRequestStore,
  type RequestStore,
} from "~/context/requests";
import {
  describeGenerateError,
  describeGenerationResult,
} from "~/generate/describe";
import {
  type ActiveGeneration,
  createGenerator,
  type GenerateError,
  type GenerationResult,
  type Generator,
} from "~/generate/generator";
import type { ProfileStore } from "~/generate/profile";
import { estimateTokens, framingReserve, replyRoom, send } from "~/llm/client";
import { type ConnectionResult, testConnection } from "~/llm/connection";
import type { BackendProfile, Fetch, LlmRequest } from "~/llm/types";
import type { StorageAdapter } from "~/storage/types";
import { validateModelRequest } from "~/story/store";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store } from "~/workspace/store";
import { UNTITLED, type Workspace } from "~/workspace/workspace";
import type { WorldStore } from "~/world/store";
import { draftsOf } from "./beat-drafting";
import type { Manuscript } from "./manuscript";
import { getPassagesController } from "./passages-controller";
import { branchOfSegment, describePassageError } from "./passages-model";
import { createPendingEdits } from "./pending-edits";
import { SYNC_WORDS } from "./sync-words";

/** A sentence about generation for the notice row. */
export interface GenerationNotice {
  /** `announce`: for screen readers only, as the change is plain to see. */
  readonly kind: "error" | "info" | "announce";
  readonly text: string;
}

/**
 * The request slip: a stored request, shown beside the place its output
 * goes, to be read, edited and sent (`ContextViewer`).
 */
export interface Slip {
  readonly documentId: string;
  readonly record: ContextRequest;
  /** How the request was assembled; for a revision, its root's breakdown. */
  readonly breakdown: ContextBreakdown | null;
  /**
   * The ready segment sending regenerates, when the slip shows the request
   * that made it; null sends a new segment after `record.after`.
   */
  readonly replaces: string | null;
  /** From Send until the output's segment is placed, or sending fails. */
  readonly sending: boolean;
  /**
   * The document's content when the request was assembled (the editor's
   * immutable tree), to tell the writer when the text has changed since;
   * null for a segment's past request.
   */
  readonly assembledOver: unknown;
  /**
   * The request was made for a profile that has since changed server, model
   * or kind, and `record.request` is shown addressed to the profile as it is
   * now. Only that request is in memory; sending stores it as a revision.
   */
  readonly retargeted: boolean;
  /**
   * The request is being put together again with a new bible section
   * selection (`selectSections`): it can't be sent, and its sections can't
   * be changed, until the new one replaces it.
   */
  readonly assembling: boolean;
}

/**
 * Generation as the workspace uses it: one generator per open document
 * (`generate/generator.ts`), the request slip, and what the writer is told.
 * Every command here reports failures in `notice`; none rejects.
 */
export type RequestDelivery = "not_sent" | "unconfirmed" | "response";
export type WritingResult =
  | { ok: true; record: AssembledRecord; text: string; model: string | null }
  | {
      ok: false;
      problem: string;
      record?: AssembledRecord;
      delivery?: RequestDelivery;
    };
export interface Generation {
  tryText(
    session: DocumentSession,
    task: string,
    useIdeas: boolean,
    signal: AbortSignal,
    onText: (text: string) => void,
    after?: string,
    guard?: { authorize: () => Promise<boolean>; current: () => boolean },
    /** The beat of the scene it is about, if it is about one. */
    beat?: string,
  ): Promise<WritingResult>;
  readonly profile: ProfileStore;
  /**
   * Sends one short request with `profile` the way generation sends, for
   * Settings' Test connection (`llm/connection.ts`).
   */
  testConnection(profile: BackendProfile): Promise<ConnectionResult>;
  readonly slip: Store<Slip | null>;
  /** Protect mounted Prompt edits from replacement until discarded or sent. */
  holdPromptEdits(): () => void;
  readonly notice: Store<GenerationNotice | null>;
  dismissNotice(): void;
  /** The generation running in a document, if it is open. */
  active(documentId: string): Store<ActiveGeneration | null>;
  /** True while any generation, slip send/assembly or Write & revise run is active. */
  isBusy(): boolean;
  /**
   * Assembles the request that continues from block `after` (by default the
   * block holding the caret; the end of the document without one) and
   * shows it in the slip.
   */
  openRequest(documentId: string, after?: string | null): Promise<void>;
  /**
   * Generates what comes next at once: assembles the request that continues
   * from the block holding the caret (the end without one) and sends it as
   * assembled, with no slip. Does nothing while the document is generating
   * or another fire is still assembling.
   */
  generateNext(documentId: string): Promise<void>;
  /**
   * The story bible sections the writer pinned or excluded in a document,
   * kept for this visit and used by each request assembled there.
   */
  sections(documentId: string): SectionSelection;
  /**
   * Pins or excludes bible sections for the slip's document and puts the
   * slip's request together again with them. Only for a slip showing a new
   * request with no pending edits or send.
   */
  selectSections(selection: SectionSelection): Promise<void>;
  /** Shows the request that made a segment; sending it regenerates the segment. */
  showSegmentRequest(documentId: string, segmentId: string): Promise<void>;
  closeSlip(): void;
  /** Sends the slip's request: as shown when `edited` is null, else the edit, stored as a revision first. */
  sendSlip(edited: LlmRequest | null): Promise<void>;
  accept(documentId: string, segmentId: string): Promise<void>;
  /** Accepts the ready AI segment holding the caret; says so if there is none. */
  acceptAtCaret(documentId: string): Promise<void>;
  /**
   * Writes a segment again from the request that made it. `instead` reads
   * that request and says what to ask in its place, or null to send it again.
   */
  regenerate(
    documentId: string,
    segmentId: string,
    instead?: (made: LlmRequest) => string | null,
  ): Promise<void>;
  /**
   * Shows the version before (-1) or after (1) the one a ready segment shows,
   * and resolves with the ID of the block then in its place.
   */
  showVersion(
    documentId: string,
    segmentId: string,
    by: -1 | 1,
  ): Promise<string | null>;
  /** Stops a document's generation, keeping what arrived, and waits for it to end. */
  stop(documentId: string): Promise<void>;
}

export interface GenerationOptions {
  readonly ideas?: ProfileStore;
  readonly workspace: Workspace;
  /**
   * The workspace's connected storage (`createConnectedStorage`); in the
   * app, the bible's (`Bible.storage`), which the story bible is read from.
   */
  readonly storage: StorageAdapter;
  /** `storage` for showing a request or session, which may be fetched. */
  readonly behindText?: StorageAdapter;
  readonly world: WorldStore;
  readonly manuscript: Manuscript;
  readonly profile: ProfileStore;
  /** Sends the requests. Defaults to the global `fetch` (the demo streams canned text). */
  readonly fetch?: Fetch;
}

/** How much of the model input the builder may fill. */
export const REQUEST_BUDGET = { limit: 16_000 };

// Most backends expose no tokenizer. Count UTF-8 bytes with a conservative
// ratio for prose, and leave room for chat framing and the reply.
export function writingBudget(profile: BackendProfile) {
  if (!profile.contextTokens) return REQUEST_BUDGET;

  return {
    limit: Math.max(
      0,
      profile.contextTokens - replyRoom(profile.contextTokens) - framingReserve,
    ),
    measure: {
      unit: "estimated tokens",
      size: estimateTokens,
    },
  };
}

function writingWindow(target: BackendProfile) {
  const budget = writingBudget(target);
  // A small model may have less room than the default 1,000-character
  // floor, especially for scripts whose characters take several bytes.
  return {
    budget,
    ...(target.contextTokens
      ? {
          window: {
            minimum: Math.min(1000, Math.floor(budget.limit / 4)),
            preferred: 6000,
          },
        }
      : {}),
  };
}

/** The task for a scene the writer has only named. */
export const openingTask = (title: string) =>
  `Write the next scene, “${title}”. That is what happens in it. Its synopsis, if it has one, says more.\n\n` +
  "Write the whole scene, in the voice, tense and point of view of any text before it, and stop once that has happened. " +
  "Don’t retell what came before, and don’t wrap things up: leave the reader wanting what comes next. " +
  "Where the title leaves a choice open, make one, and prefer the specific and unexpected. " +
  "Give the text alone, without its title.";

const IDLE = createStore<ActiveGeneration | null>(null);

/** The top-level block holding the caret, or null (the end) without one. */
function caretBlock(session: DocumentSession): string | null {
  const { editor } = session;
  const index = editor.selection?.focus.path[0];
  const node = index === undefined ? undefined : editor.children[index];
  return node && ElementApi.isElement(node) && typeof node.id === "string"
    ? node.id
    : null;
}

/** The ready AI segment holding the caret, if there is one. */
function caretSegment(session: DocumentSession): string | null {
  const { editor } = session;
  const index = editor.selection?.focus.path[0];
  const node = index === undefined ? undefined : editor.children[index];
  return node &&
    ElementApi.isElement(node) &&
    node.type === "ai_segment" &&
    node.status !== "generating" &&
    typeof node.id === "string"
    ? node.id
    : null;
}

export function createGeneration(options: GenerationOptions): Generation {
  const { workspace, storage, world, manuscript, profile } = options;
  const requests: RequestStore = createRequestStore(
    options.behindText ?? storage,
  );
  const generators = new WeakMap<DocumentSession, Generator>();
  const slip = createStore<Slip | null>(null);
  const promptEdits = createPendingEdits();
  const canReplacePrompt = () => {
    if (!promptEdits.pending()) return true;
    notice.set({
      kind: "info",
      text: "Send or discard your Prompt edits before opening another request.",
    });
    return false;
  };
  const notice = createStore<GenerationNotice | null>(null);
  /** Each document's bible section pins and exclusions. */
  const selections = new Map<string, SectionSelection>();
  /** Only the latest preview may show its request. */
  let latestPreview = 0;
  /** Stop releases the send slot immediately, but preparing either a preview
   * or a direct request can still save a request until the read finishes. */
  let pendingAssemblies = 0;
  /** Each document's send or regenerate in progress. */
  const running = new Map<string, Promise<void>>();
  /**
   * Each document's `generateNext` still assembling its request. `stop`
   * cancels it, so it never sends once the writer has stopped it or closed
   * the document.
   */
  const firing = new Map<string, { cancelled: boolean }>();
  /** In-flight `tryText` calls (Write & revise). */
  let trying = 0;

  const generatorOf = (documentId: string): Generator | undefined => {
    const session = workspace.session(documentId);
    if (!session) return undefined;
    let generator = generators.get(session);
    if (!generator) {
      generator = createGenerator({
        session,
        storage,
        requests,
        gather: (beat) =>
          gatherWorldContext(
            world,
            manuscript.timeline,
            documentId,
            storage,
            beat,
          ),
        bible: (beat) => gatherBibleContext(storage, documentId, beat),
        profile: (name) => {
          const current = profile.get();
          const ideas = options.ideas?.get();
          return current?.name === name
            ? current
            : ideas?.name === name
              ? ideas
              : undefined;
        },
        ...(options.fetch ? { fetch: options.fetch } : {}),
      });
      generators.set(session, generator);
    }
    return generator;
  };

  const fail = (error: GenerateError) =>
    notice.set({ kind: "error", text: describeGenerateError(error) });
  const report = (result: GenerationResult) => {
    const text = describeGenerationResult(result);
    if (text) {
      notice.set({
        kind: result.outcome === "failed" ? "error" : "info",
        text,
      });
    } else if (result.segmentId) {
      notice.set({
        kind: "announce",
        text: "The AI text is ready. Accept or regenerate it from its caption.",
      });
    }
  };

  /** The breakdown that describes `record`: its own, or its root's. */
  const breakdownOf = async (
    record: ContextRequest,
  ): Promise<ContextBreakdown | null> => {
    if (record.origin === "assembled") return record.breakdown;
    const root = await requests.load(record.assembledFrom);
    return root.isOk() && root.value.origin === "assembled"
      ? root.value.breakdown
      : null;
  };

  /**
   * After sending from slip `shown`: when no segment came of it, the slip
   * stays (or comes back, if it closed when the segment was placed and the
   * request then failed), showing the request as stored, edits included,
   * to fix and send again. Not after the writer stopped a placed one.
   */
  const keepSlip = async (
    shown: Slip,
    result: Awaited<ReturnType<Generator["send"]>>,
  ) => {
    const open = slip.get() === shown;
    const kept = result.isOk() && result.value.segmentId !== null;
    const stopped = result.isOk() && result.value.outcome === "cancelled";
    // Failing after placing it (an unexpected error) keeps what it showed.
    const placed = !open && result.isErr();
    if (kept || placed || (!open && (stopped || slip.get() !== null))) return;
    let { record } = shown;
    if (result.isOk() && result.value.requestId !== record.id) {
      // The edit was stored as a revision: show that.
      const revision = await requests.load(result.value.requestId);
      if (revision.isOk()) record = revision.value;
    }
    if (slip.get() !== (open ? shown : null)) return;
    // A stored revision is addressed as it is.
    const retargeted = shown.retargeted && record === shown.record;
    slip.set({ ...shown, record, sending: false, retargeted });
  };

  /** Runs a send or regenerate, closing `shown` once its segment is placed. */
  const run = (
    documentId: string,
    generator: Generator,
    start: () => ReturnType<Generator["send"]>,
    shown: Slip | null,
  ): Promise<void> => {
    // What the last one came to no longer applies.
    notice.set(null);
    const placed = generator.active.subscribe(() => {
      if (shown && generator.active.get()?.segmentId && slip.get() === shown) {
        slip.set(null);
      }
    });
    const finished = (async () => {
      const result = await start();
      placed();
      if (shown) await keepSlip(shown, result);
      result.match(report, fail);
    })();
    running.set(documentId, finished);
    return finished.finally(() => {
      if (running.get(documentId) === finished) running.delete(documentId);
    });
  };

  const accept = async (documentId: string, segmentId: string) => {
    const generator = generatorOf(documentId);
    if (!generator) return;
    // A slip showing this segment's request would now be stale.
    if (slip.get()?.replaces === segmentId) slip.set(null);
    const branch = versionsOf(documentId, segmentId);
    const others = (branch?.versions.length ?? 1) - 1;
    const accepted = await generator.accept(segmentId);
    if (accepted.isErr()) return fail(accepted.error);
    // The caption with its switch is gone, so say where they are now.
    if (others > 0) {
      const session = workspace.session(documentId);
      const state = session && getPassagesController(session).state.get();
      const beat = state?.beats.some(
        ({ id }) => draftsOf(state, id)?.id === branch?.id,
      );
      notice.set({
        kind: "info",
        text: `Accepted. ${others === 1 ? "The other version is" : `The other ${others} versions are`} ${beat ? "beside the beat" : "under Earlier versions"}.`,
      });
    }
  };

  const versionsOf = (documentId: string, segmentId: string) => {
    const session = workspace.session(documentId);
    return (
      session &&
      branchOfSegment(
        getPassagesController(session).state.get().branches,
        segmentId,
      )
    );
  };

  const sectionsOf = (documentId: string) =>
    selections.get(documentId) ?? NO_SELECTION;

  /**
   * Assembles a request and shows it, unless a later `openRequest` started
   * or the slip changed meanwhile (closed, replaced, or sent): the slip
   * shown when it started is the one it replaces, so a late result never
   * reopens a slip, overwrites another, or undoes a newer request.
   */
  const noModel = () =>
    notice.set({
      kind: "info",
      text: "Set up the model this world generates with first.",
    });

  /**
   * What to ask of a scene that has a name and no text: the scene itself, and
   * not a few more paragraphs of the one before.
   */
  const openingOf = (session: DocumentSession): string | null => {
    const { children } = session.editor;
    if (children.some((node) => NodeApi.string(node).trim() !== ""))
      return null;
    const reading = manuscript.state.get();
    const title =
      reading.kind === "ready"
        ? reading.view.scenes.get(session.documentId)?.title.trim()
        : undefined;
    return title && title !== UNTITLED ? openingTask(title) : null;
  };

  /** The beat the text at `block` was written for, or at the end for null. */
  const beatAt = (
    session: DocumentSession,
    block: string | null,
  ): { beat?: string } => {
    const { status, anchors, liveBlocks } =
      getPassagesController(session).state.get();
    const id = block ?? liveBlocks.at(-1)?.id;
    const beat = status === "ready" && id !== undefined ? anchors[id] : null;
    return beat ? { beat } : {};
  };

  /** Assembles the request that continues from `after` in a document. */
  const assemble = (
    session: DocumentSession,
    generator: Generator,
    target: BackendProfile,
    after: string | null | undefined,
    task: string | null = null,
  ) => {
    const from = after === undefined ? caretBlock(session) : after;
    return generator.prepare({
      after: from,
      ...beatAt(session, from),
      profile: target.name,
      instruction: target.guidance ?? null,
      ...(task === null
        ? {}
        : { task: [target.guidance, task].filter(Boolean).join("\n\n") }),
      pins: [],
      sections: sectionsOf(session.documentId),
      layout: target.layout ?? "chat",
      ...writingWindow(target),
    });
  };

  /**
   * A pin or exclusion of a section the bible no longer has is cleared; the
   * breakdown names it. With no scene linked to the document now, every one
   * is, and the notice says so.
   */
  const clearGoneSections = (
    documentId: string,
    selection: SectionSelection,
    record: AssembledRecord,
  ) => {
    const { bible } = record.breakdown;
    const chosen = selection.pinned.length + selection.excluded.length;
    if (selections.get(documentId) !== selection || chosen === 0) return;
    if (bible === undefined) {
      selections.delete(documentId);
      notice.set({
        kind: "info",
        text: "No scene in the story bible holds this document now, so its pinned and left-out bible sections were cleared.",
      });
    } else if (bible.cleared.length > 0) {
      const kept = (titles: readonly string[]) =>
        titles.filter((t) => !bible.cleared.includes(t));
      selections.set(documentId, {
        pinned: kept(selection.pinned),
        excluded: kept(selection.excluded),
      });
    }
  };

  const openRequest = async (documentId: string, after?: string | null) => {
    if (!canReplacePrompt()) return;
    const ticket = ++latestPreview;
    const startedOver = slip.get();
    const session = workspace.session(documentId);
    const generator = generatorOf(documentId);
    const current = profile.get();
    if (!session || !generator) return;
    if (!current) return noModel();
    pendingAssemblies++;
    try {
      const assembledOver = session.editor.children;
      const selection = sectionsOf(documentId);
      const prepared = await assemble(
        session,
        generator,
        current,
        after,
        openingOf(session),
      );
      if (
        ticket !== latestPreview ||
        slip.get() !== startedOver ||
        !canReplacePrompt()
      )
        return;
      if (prepared.isErr()) {
        if (startedOver?.assembling) {
          slip.set({ ...startedOver, assembling: false });
        }
        return fail(prepared.error);
      }
      const record = prepared.value;
      clearGoneSections(documentId, selection, record);
      slip.set({
        documentId,
        record,
        breakdown: record.breakdown,
        replaces: null,
        sending: false,
        assembledOver,
        retargeted: false,
        assembling: false,
      });
    } finally {
      pendingAssemblies--;
    }
  };

  return {
    profile,
    async tryText(session, task, useIdeas, signal, onText, after, guard, beat) {
      trying++;
      try {
        const { documentId } = session;
        const target = useIdeas ? options.ideas?.get() : profile.get();
        const generator = generatorOf(documentId);
        if (!target)
          return { ok: false, problem: "Choose a model in Settings first." };
        if (
          !generator ||
          session.readOnly ||
          workspace.session(documentId) !== session
        )
          return {
            ok: false,
            problem: "This document is not open for writing.",
          };
        const prepared = await generator.prepare({
          after: after ?? caretBlock(session),
          ...(beat === undefined ? {} : { beat }),
          profile: target.name,
          instruction: null,
          pins: [],
          task: [target.guidance, task].filter(Boolean).join("\n\n"),
          sections: sectionsOf(documentId),
          layout: target.layout ?? "chat",
          ...writingWindow(target),
        });
        if (prepared.isErr())
          return { ok: false, problem: describeGenerateError(prepared.error) };
        const record = prepared.value;
        const refused = (problem: string): WritingResult => ({
          ok: false,
          record,
          delivery: "not_sent",
          problem,
        });
        if (signal.aborted) return refused("Cancelled.");
        const valid = await validateModelRequest(
          storage,
          documentId,
          record.trashState,
        );
        if (valid.isErr()) return refused(describeGenerateError(valid.error));
        // Assembly and storage reads may yield while the writer edits.
        if (guard && (!(await guard.authorize()) || !guard.current()))
          return refused(
            "The original passage or its ownership has changed. Select the passage and try again.",
          );
        if (signal.aborted) return refused("Cancelled.");
        let delivery: RequestDelivery = "not_sent";
        const reply = await send(target, record.request, {
          signal,
          onDelta: (d) => onText(d.text),
          fetch: async (url, init) => {
            delivery = "unconfirmed";
            const response = await (options.fetch ?? globalThis.fetch)(
              url,
              init,
            );
            delivery = "response";
            return response;
          },
        });
        if (reply.isErr())
          return { ok: false, record, delivery, problem: reply.error.message };
        const text = reply.value.text.trim();
        if (!text)
          return {
            ok: false,
            record,
            delivery,
            problem: "The model returned no text.",
          };
        return {
          ok: true,
          record,
          text,
          model: reply.value.model ?? target.model ?? null,
        };
      } finally {
        trying--;
      }
    },
    testConnection: (candidate) =>
      testConnection(candidate, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
      }),
    slip,
    holdPromptEdits: promptEdits.hold,
    notice,
    dismissNotice: () => notice.set(null),
    active: (documentId) => generatorOf(documentId)?.active ?? IDLE,
    isBusy: () => {
      const shown = slip.get();
      return (
        pendingAssemblies > 0 ||
        trying > 0 ||
        running.size > 0 ||
        shown?.sending === true ||
        shown?.assembling === true ||
        [...workspace.loaded.get()].some((id) =>
          Boolean(generatorOf(id)?.active.get()),
        )
      );
    },

    openRequest,

    async generateNext(documentId) {
      const session = workspace.session(documentId);
      const generator = generatorOf(documentId);
      const current = profile.get();
      if (!session || !generator) return;
      if (!current) return noModel();
      if (
        firing.has(documentId) ||
        running.has(documentId) ||
        generator.active.get() !== null
      ) {
        return;
      }
      const fire = { cancelled: false };
      firing.set(documentId, fire);
      const selection = sectionsOf(documentId);
      let prepared: Awaited<ReturnType<typeof assemble>>;
      pendingAssemblies++;
      try {
        prepared = await assemble(
          session,
          generator,
          current,
          undefined,
          openingOf(session),
        );
      } finally {
        pendingAssemblies--;
        if (firing.get(documentId) === fire) firing.delete(documentId);
      }
      // Stopped, or the document closed (or reopened as a new session),
      // while it was assembling: nothing is sent.
      if (fire.cancelled || workspace.session(documentId) !== session) return;
      if (prepared.isErr()) return fail(prepared.error);
      // Something else started while it was assembling: that one goes.
      if (running.has(documentId) || generator.active.get() !== null) return;
      clearGoneSections(documentId, selection, prepared.value);
      const id = prepared.value.id;
      await run(documentId, generator, () => generator.send(id), null);
    },

    sections: sectionsOf,

    async selectSections(selection) {
      const shown = slip.get();
      if (
        !shown ||
        shown.sending ||
        shown.assembling ||
        shown.replaces !== null ||
        !canReplacePrompt()
      ) {
        return;
      }
      selections.set(shown.documentId, selection);
      const assembling: Slip = { ...shown, assembling: true };
      slip.set(assembling);
      const rebuilt = openRequest(shown.documentId, shown.record.after);
      const ticket = latestPreview;
      await rebuilt;
      // It gave up before assembling (the document closed, say), and no
      // later request is on its way.
      if (slip.get() === assembling && latestPreview === ticket)
        slip.set(shown);
    },

    async showSegmentRequest(documentId, segmentId) {
      if (!canReplacePrompt()) return;
      const generator = generatorOf(documentId);
      if (!generator) return;
      const fetching: GenerationNotice = {
        kind: "info",
        text: SYNC_WORDS.fetching,
      };
      // One that is here is read long before this.
      const slow = setTimeout(() => notice.set(fetching), 400);
      const found = await generator.segmentRequest(segmentId);
      const breakdown = found.isOk()
        ? await breakdownOf(found.value.record)
        : null;
      clearTimeout(slow);
      if (notice.get() === fetching) notice.set(null);
      if (found.isErr()) return fail(found.error);
      const { record, retargeted } = found.value;
      if (!canReplacePrompt()) return;
      slip.set({
        documentId,
        record,
        breakdown,
        replaces: segmentId,
        sending: false,
        assembledOver: null,
        retargeted,
        assembling: false,
      });
    },

    closeSlip: () => slip.set(null),

    async sendSlip(edited) {
      const shown = slip.get();
      if (!shown || shown.sending || shown.assembling) return;
      const generator = generatorOf(shown.documentId);
      if (!generator) return;
      const sending: Slip = { ...shown, sending: true };
      slip.set(sending);
      const { replaces } = shown;
      const id = shown.record.id;
      // A retargeted request isn't stored yet: send it as a revision, made
      // for the profile as it is now, edited or not.
      const request =
        edited ?? (shown.retargeted ? shown.record.request : null);
      const madeFor = shown.retargeted ? shown.record.madeFor : undefined;
      const target = replaces
        ? { kind: "replace" as const, segmentId: replaces }
        : undefined;
      // One call, so the generator is busy (and Stop works) from here on,
      // storing the edit included.
      await run(
        shown.documentId,
        generator,
        () =>
          request
            ? generator.sendEdited(id, request, target, madeFor)
            : replaces
              ? generator.regenerate(replaces, id)
              : generator.send(id),
        sending,
      );
    },

    accept,

    async acceptAtCaret(documentId) {
      const session = workspace.session(documentId);
      if (!session) return;
      const segmentId = caretSegment(session);
      if (segmentId === null) {
        notice.set({
          kind: "info",
          text: "Put the caret in the AI text to accept it.",
        });
        return;
      }
      await accept(documentId, segmentId);
    },

    async regenerate(documentId, segmentId, instead) {
      const generator = generatorOf(documentId);
      if (!generator) return;
      const target = profile.get();
      const session = workspace.session(documentId);
      // A slip showing this segment's request would now be stale.
      if (slip.get()?.replaces === segmentId) slip.set(null);
      await run(
        documentId,
        generator,
        () =>
          generator.regenerate(segmentId, (made) => {
            const task = target && instead?.(made.request);
            return task
              ? {
                  after: segmentId,
                  ...(session ? beatAt(session, segmentId) : {}),
                  profile: target.name,
                  instruction: null,
                  pins: [],
                  task: [target.guidance, task].filter(Boolean).join("\n\n"),
                  sections: sectionsOf(documentId),
                  layout: target.layout ?? "chat",
                  ...writingWindow(target),
                }
              : null;
          }),
        null,
      );
    },

    async showVersion(documentId, segmentId, by) {
      const session = workspace.session(documentId);
      const branch = versionsOf(documentId, segmentId);
      if (!session || !branch) return null;
      const at = branch.versions.findIndex(
        ({ id }) => id === branch.activeVersionId,
      );
      const next = branch.versions[at + by];
      if (!next) return null;
      // A slip showing this segment's request would now be stale.
      if (slip.get()?.replaces === segmentId) slip.set(null);
      const controller = getPassagesController(session);
      const shown = await controller.switchAlternative(branch.id, next.id);
      if (shown.isErr()) {
        notice.set({ kind: "error", text: describePassageError(shown.error) });
        return null;
      }
      notice.set({
        kind: "announce",
        text: `Version ${at + by + 1} of ${branch.versions.length}`,
      });
      const now = controller.state
        .get()
        .branches.find(({ id }) => id === branch.id);
      return now?.kind === "blocks" ? (now.scope.blockIds[0] ?? null) : null;
    },

    async stop(documentId) {
      const fire = firing.get(documentId);
      if (fire) {
        fire.cancelled = true;
        firing.delete(documentId);
      }
      generatorOf(documentId)?.cancel();
      await running.get(documentId);
    },
  };
}
