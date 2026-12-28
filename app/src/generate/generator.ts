import {
  assertActiveDocument,
  loadTrashState,
  validateModelRequest,
} from "~/story/store";
/**
 * The generate command (worldcrafter-efkh): assemble a request, let the
 * writer see and edit it, send it, and stream the output into an AI segment;
 * then accept or regenerate the segment.
 *
 * One generator serves one open document. Every change to the document goes
 * through its session's editor (`editor/ai-segment.ts`) and is saved by the
 * session, the document's single writer; sidecar records go out in the same
 * atomic write as the content they describe (`DocumentSession.saveWith`).
 *
 * Flow
 * ----
 * 1. `prepare` builds the request from the document, the world and the
 *    writer's choices, and stores it (`context/requests.ts`).
 * 2. The context viewer shows it; `revise` stores the writer's edit as a new
 *    revision. Nothing is sent until `send`, and what is sent is exactly the
 *    stored request named.
 * 3. `send` checks the request against its profile (`checkRequest`), puts a
 *    generating segment after the block the request continues from (or
 *    where the caller says), streams text into it through
 *    the output grammar (`content/generated-text.ts`), then marks it ready
 *    and saves its provenance with it.
 * 4. `accept` unwraps the segment.
 *    `regenerate` sends again; the text it replaces becomes an alternative in
 *    the same place (`PassagesController.regeneration`), in the write that
 *    takes it off the page.
 *
 * Decisions
 * ---------
 * - Regenerate mints a new segment ID, so a segment ID always names one
 *   output, and its provenance is never rewritten once the output has ended,
 *   whatever becomes of the text. By default it resends the request
 *   that made the segment, unchanged unless the profile has changed since:
 *   then a revision addressed to the profile as it is (`retarget`) is
 *   stored and sent. Pass another request ID (a revision the writer edited)
 *   to send that, as stored.
 * - Cancel keeps what arrived: the segment becomes ready with the partial
 *   text, and its provenance says `cancelled` (with the tokens' logprobs so
 *   far). A connection or server failure part-way does the same with
 *   `failed` and the error. Only when no text arrived at all is the segment
 *   removed (for a regeneration, the replaced segment is put back as it
 *   was), since there is nothing to keep; the request stays stored.
 * - If the writer deletes or undoes the segment while it generates, the
 *   request is cancelled, and its provenance is still written: undo and redo
 *   can bring the text back. A regeneration whose text the writer deletes puts
 *   the text it replaced back, as an undo step.
 * - A writer's edit that touches the segment while it generates stops the
 *   generation first: the segment keeps what it shows, the edit applies to
 *   it, and its provenance says `stopped`. Streamed text never overwrites
 *   the writer's edits.
 * - An unexpected throw while showing text ends the generation the same
 *   way, as `failed` with the error, rather than leaving it locked.
 * - "Generating" is session-only (`editor/ai-segment.ts`): a segment saved
 *   mid-stream reopens ready. The first save that holds it also holds its
 *   provenance, as `interrupted`, so it can be accepted or regenerated.
 * - Streamed text is shown at most once per frame (`scheduleRender`), and
 *   only the line still arriving is parsed again, so a long output costs
 *   about as much as its length.
 * - One generation runs at a time per document, from `send` until it
 *   ends; `active` says which, with a null segment while the request is
 *   still loading. `cancel` then stops it before anything is sent.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { NodeApi, nanoid, type TElement } from "platejs";
import type { ContextError, ContextPacket } from "~/agent/context";
import {
  getPassagesController,
  type Regeneration,
} from "~/app/passages-controller";
import type { AlternativeSource, PassageError } from "~/app/passages-model";
import { canonicalize } from "~/content/canonicalize";
import { GeneratedTextStream } from "~/content/generated-text";
import { blockText } from "~/content/projections";
import {
  type ContentDocument,
  type ContentError,
  validateDocument,
} from "~/content/schema";
import {
  type BuildContextError,
  type BuildContextInput,
  buildContext,
  NO_SELECTION,
  type SectionSelection,
} from "~/context/builder";
import type { WorldContext } from "~/context/gather";
import type {
  AssembledRecord,
  ContextRequest,
  RequestStore,
  RequestStoreError,
  RevisionRecord,
} from "~/context/requests";
import {
  putBackSegment,
  type SegmentGeneration,
  type SegmentPlacement,
  segmentIndex,
  segmentPlace,
  startGeneration,
  unwrapSegment,
} from "~/editor/ai-segment";
import {
  addressedTo,
  checkRequest,
  retarget,
  send as sendRequest,
  targetOf,
} from "~/llm/client";
import type {
  BackendProfile,
  Fetch,
  InvalidRequestError,
  LlmError,
  LlmRequest,
  ProfileTarget,
  TokenLogprob,
} from "~/llm/types";
import type { ChangeOrigin } from "~/storage/change-log";
import type {
  AnnotationRecord,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import { isScratchpadId } from "~/story/scratchpad-id";
import type { TimelineStoreError } from "~/time/store";
import type {
  DocumentSession,
  SaveStatus,
  SidecarWrites,
} from "~/workspace/document-session";
import { createStore, type Store } from "~/workspace/store";
import {
  type GenerationOutcome,
  PROVENANCE_VERSION,
  type Provenance,
  provenanceRecord,
  readProvenance,
  type StoredProvenance,
  samplerOf,
} from "./provenance";

export type GenerateError =
  | BuildContextError
  | RequestStoreError
  | StorageError
  /** The request failed `checkRequest`; it was not sent. */
  | InvalidRequestError
  | { kind: "world_context_failed"; error: TimelineStoreError }
  /** The story bible's packet for the document's scene couldn't be built. */
  | { kind: "bible_context_failed"; error: ContextError }
  | { kind: "read_only"; documentId: string }
  /** A generation is already running in this document (its segment is null while it loads). */
  | { kind: "busy"; documentId: string; segmentId: string | null }
  | { kind: "unknown_profile"; profile: string }
  | { kind: "block_not_found"; documentId: string; blockId: string }
  | { kind: "segment_not_found"; documentId: string; segmentId: string }
  | { kind: "segment_generating"; documentId: string; segmentId: string }
  /** Regenerate needs the request that made the segment. */
  | { kind: "no_provenance"; documentId: string; segmentId: string }
  | { kind: "invalid_provenance"; segmentId: string; reason: string }
  /** The text there couldn't be kept as an alternative, so nothing was sent. */
  | { kind: "alternatives_unavailable"; error: PassageError }
  /** Generation stopped on an unexpected error; the segment keeps what it shows. */
  | {
      kind: "generation_failed";
      documentId: string;
      segmentId: string;
      message: string;
    };

/** Where `send` puts the output. */
export type GenerationTarget =
  /** A new segment after this top-level block; `null` is the end. */
  | { kind: "after"; blockId: string | null }
  /** A new segment in place of this ready one. */
  | { kind: "replace"; segmentId: string };

export type PrepareInput = Pick<
  BuildContextInput,
  "pins" | "instruction" | "layout" | "budget" | "task"
> & {
  /** The bible sections the writer pinned or excluded; none by default. */
  sections?: SectionSelection;
} & Partial<Pick<BuildContextInput, "sampler" | "window" | "stream">> & {
    /** Generation continues from the end of this top-level block; `null` is the end. */
    after: string | null;
    profile: string;
    /** The beat of the scene it writes, which is told of no later one. */
    beat?: string;
  };

export type GenerationResult = {
  outcome: GenerationOutcome;
  /** The segment holding the output; null when none was kept. */
  segmentId: string | null;
  requestId: string;
  /** Present when the outcome is `failed`. */
  error?: LlmError;
  /** No result of a regeneration was kept: the text it replaced is back. */
  restored?: true;
  /**
   * The request was made for a profile that has since changed, so a
   * revision addressed to it as it is now was stored and sent (`retarget`).
   */
  retargeted: boolean;
  /** The session's status after saving (unsaved writes are retried). */
  save: SaveStatus;
};

export type AcceptResult = {
  /** The accepted blocks' IDs, now ordinary blocks in the document. */
  blocks: string[];
  save: SaveStatus;
};

/** A stored request as it would be sent now. */
export type CurrentRequest = {
  /**
   * The stored record; when retargeted, with its request addressed to the
   * profile as it is now. That retargeted request is not stored until it
   * is sent (then as a revision of this record), so showing it writes
   * nothing.
   */
  record: ContextRequest;
  /**
   * True when the request was made for a profile that has since changed
   * server, model or kind (`retarget`).
   */
  retargeted: boolean;
};

/** The generation in progress, for the segment controls. */
export type ActiveGeneration = {
  /** Null while the request is loading, before the segment is placed. */
  segmentId: string | null;
  /** Null while it is being found (loaded, stored or retargeted). */
  requestId: string | null;
  /** The raw text so far. */
  text: string;
};

export interface Generator {
  readonly documentId: string;
  readonly active: Store<ActiveGeneration | null>;
  prepare(input: PrepareInput): ResultAsync<AssembledRecord, GenerateError>;
  /** Stores the writer's edit of a request as a new revision. */
  revise(
    requestId: string,
    request: LlmRequest,
  ): ResultAsync<RevisionRecord, GenerateError>;
  /**
   * Sends stored request `requestId` and streams the output into a new
   * segment, by default after the block the request continues from
   * (`ContextRequest.after`). Resolves when the generation ends, however it
   * ends; LLM failures are reported in the result (with the partial output
   * kept), not as Err. Cancelled before it was sent, it resolves
   * `cancelled` with no segment.
   */
  send(
    requestId: string,
    target?: GenerationTarget,
  ): ResultAsync<GenerationResult, GenerateError>;
  /**
   * Puts new output from `requestId`, sent as stored, in place of a ready
   * segment, whose text stays one step away as an alternative. By default it sends the request that made the segment, as
   * `segmentRequest` shows it: retargeted, and the retargeted revision
   * stored first, if the profile has changed since. `other` may name a stored
   * request to send in its place, or read the one that made the segment and
   * say what to assemble instead, or null to send that one after all.
   */
  regenerate(
    segmentId: string,
    other?: string | ((made: ContextRequest) => PrepareInput | null),
  ): ResultAsync<GenerationResult, GenerateError>;
  /**
   * Stores the writer's edit of request `parentId` as a revision and sends
   * it, as `send` does; busy (and stoppable) from the call on. `madeFor` is
   * the profile target the edit was made over, when it isn't the parent's:
   * the edit of a request shown retargeted (`segmentRequest`) was made
   * over the profile as it is now.
   */
  sendEdited(
    parentId: string,
    request: LlmRequest,
    target?: GenerationTarget,
    madeFor?: ProfileTarget,
  ): ResultAsync<GenerationResult, GenerateError>;
  /**
   * The stored request that made a segment's output, as it would be sent
   * again (retargeted, in memory only, if the profile has changed since).
   */
  segmentRequest(segmentId: string): ResultAsync<CurrentRequest, GenerateError>;
  /** Stops the running generation, keeping what arrived; before sending, it isn't sent. */
  cancel(): void;
  accept(segmentId: string): ResultAsync<AcceptResult, GenerateError>;
}

export interface GeneratorOptions {
  readonly session: DocumentSession;
  /** Reads provenance records; writes go through the session. */
  readonly storage: StorageAdapter;
  readonly requests: RequestStore;
  /** The world entries and story position of the session's document, or of
   * one beat of the scene it holds. */
  readonly gather: (
    beat?: string,
  ) => ResultAsync<WorldContext, TimelineStoreError>;
  /**
   * The story bible's packet for the scene the document holds, or null when
   * no scene links to it (`gatherBibleContext`). Without it, requests carry
   * no bible sections.
   */
  readonly bible?: (
    beat?: string,
  ) => ResultAsync<ContextPacket | null, ContextError>;
  readonly profile: (name: string) => BackendProfile | undefined;
  /** Sends the requests. Defaults to the global `fetch`. */
  readonly fetch?: Fetch;
  readonly now?: () => number;
  readonly newId?: () => string;
  /**
   * Schedules showing streamed text; returns a function that cancels it.
   * Deltas arriving before it runs are shown together. Defaults to the next
   * animation frame (a 16 ms timeout where there is none).
   */
  readonly scheduleRender?: (render: () => void) => () => void;
}

export const nextFrame = (render: () => void): (() => void) => {
  if (typeof requestAnimationFrame === "function") {
    const handle = requestAnimationFrame(() => render());
    return () => cancelAnimationFrame(handle);
  }
  const handle = setTimeout(render, 16);
  return () => clearTimeout(handle);
};

export function createGenerator(options: GeneratorOptions): Generator {
  const { session, storage, requests } = options;
  const { documentId, editor } = session;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? nanoid;
  const scheduleRender = options.scheduleRender ?? nextFrame;
  const active = createStore<ActiveGeneration | null>(null);
  let controller: AbortController | null = null;
  /**
   * The newest record handed to the session per segment. The session may
   * not have saved it yet (it retries), so it is read before storage.
   */
  const written = new Map<string, AnnotationRecord>();
  // Everything was saved before that, so storage has the newest.
  session.onOutsideWrite(({ annotations, removed }) => {
    for (const { id } of annotations) written.delete(id);
    for (const id of removed) written.delete(id);
  });

  /** `work`, once nothing holds the document for a write from outside it. */
  const whenFree = <T>(
    work: () => ResultAsync<T, GenerateError>,
  ): ResultAsync<T, GenerateError> => new ResultAsync(session.whenFree(work));

  const content = (): Result<ContentDocument, ContentError> =>
    validateDocument(canonicalize(editor.children));

  const refuse = (): GenerateError | null => {
    if (isScratchpadId(documentId))
      return { kind: "private_document", documentId };
    if (session.readOnly) return { kind: "read_only", documentId };
    const running = active.get();
    if (running) {
      return { kind: "busy", documentId, segmentId: running.segmentId };
    }
    return null;
  };

  const loadProvenance = (
    segmentId: string,
  ): ResultAsync<StoredProvenance | null, GenerateError> => {
    const cached = written.get(segmentId);
    const record: ResultAsync<AnnotationRecord | null, GenerateError> = cached
      ? okAsync(cached)
      : storage.annotations
          .load(segmentId)
          .map((r): AnnotationRecord | null => r)
          .orElse((error) =>
            error.kind === "not_found" ? okAsync(null) : errAsync(error),
          );
    return record.andThen((found) => {
      if (found === null) return okAsync(null);
      return readProvenance(found).match(
        (stored) => okAsync(stored),
        (reason) =>
          errAsync<StoredProvenance, GenerateError>({
            kind: "invalid_provenance",
            segmentId,
            reason,
          }),
      );
    });
  };

  const load = (id: string): ResultAsync<ContextRequest, GenerateError> =>
    requests.load(id).mapErr((e): GenerateError => e);

  /** A stored request to send, and whether it was retargeted to be sent. */
  type Sendable = { record: ContextRequest; retargeted: boolean };

  /**
   * `record` as it would be sent now: as stored, or, when its profile has
   * since changed server, model or kind, with its request addressed to the
   * profile as it is (`retarget`). Nothing is stored.
   */
  const current = (record: ContextRequest): CurrentRequest => {
    const profile = options.profile(record.request.profile);
    if (!profile || addressedTo(profile, record.request, record.madeFor)) {
      return { record, retargeted: false };
    }
    return {
      record: {
        ...record,
        request: retarget(profile, record.request, record.madeFor),
        madeFor: targetOf(profile),
      },
      retargeted: true,
    };
  };

  /**
   * Stored record `id` as it can be sent now: as stored, or a revision of it
   * stored now, retargeted (`current`), so a request made before the
   * profile changed still sends.
   */
  const sendable = (id: string): ResultAsync<Sendable, GenerateError> =>
    load(id).andThen((stored) => {
      const { record, retargeted } = current(stored);
      if (!retargeted) return okAsync({ record, retargeted });
      return requests
        .revise(stored.id, record.request, record.madeFor)
        .mapErr((e): GenerateError => e)
        .map((revision) => ({ record: revision, retargeted }));
    });

  const requestIdOf = (segmentId: string): ResultAsync<string, GenerateError> =>
    loadProvenance(segmentId).andThen((stored) =>
      stored?.requestId
        ? okAsync(stored.requestId)
        : errAsync({ kind: "no_provenance" as const, documentId, segmentId }),
    );

  /** Checks a segment can be accepted or replaced: present and ready. */
  const readySegment = (segmentId: string): Result<number, GenerateError> => {
    const index = segmentIndex(editor, segmentId);
    const node = editor.children[index];
    if (!node) return err({ kind: "segment_not_found", documentId, segmentId });
    if (node.status === "generating") {
      return err({ kind: "segment_generating", documentId, segmentId });
    }
    return ok(index);
  };

  function prepare(
    input: PrepareInput,
  ): ResultAsync<AssembledRecord, GenerateError> {
    if (isScratchpadId(documentId))
      return errAsync({ kind: "private_document", documentId });
    const profile = options.profile(input.profile);
    if (!profile) {
      return errAsync({ kind: "unknown_profile", profile: input.profile });
    }
    const document = content();
    if (document.isErr()) return errAsync(document.error);
    const cursor = cursorAfter(documentId, document.value, input.after);
    if (cursor.isErr()) return errAsync(cursor.error);
    const bible = () =>
      options
        .bible?.(input.beat)
        .mapErr(
          (error): GenerateError => ({ kind: "bible_context_failed", error }),
        ) ?? okAsync<ContextPacket | null, GenerateError>(null);
    return assertActiveDocument(options.storage, documentId)
      .andThen(() => loadTrashState(options.storage))
      .andThen((trashState) =>
        options
          .gather(input.beat)
          .mapErr(
            (error): GenerateError => ({ kind: "world_context_failed", error }),
          )
          .andThen((world) => bible().map((packet) => ({ ...world, packet })))
          .andThen(({ entries, position, about, earlier, packet }) => {
            const built = buildContext({
              documentId,
              content: document.value,
              cursor: cursor.value,
              entries,
              position,
              ...(about ? { about } : {}),
              ...(earlier ? { earlier } : {}),
              pins: input.pins,
              bible:
                packet === null
                  ? null
                  : { packet, selection: input.sections ?? NO_SELECTION },
              instruction: input.instruction,
              ...(input.task ? { task: input.task } : {}),
              profile,
              layout: input.layout,
              stream: input.stream ?? true,
              budget: input.budget,
              ...(input.sampler ? { sampler: input.sampler } : {}),
              ...(input.window ? { window: input.window } : {}),
            });
            if (built.isErr())
              return errAsync<AssembledRecord, GenerateError>(built.error);
            return validateModelRequest(
              options.storage,
              documentId,
              trashState,
            ).andThen(() =>
              requests.save(
                built.value,
                input.after,
                targetOf(profile),
                trashState,
              ),
            );
          }),
      );
  }

  /**
   * Sends the request `resolve` finds (loads, revises or retargets). The
   * generator is busy from the call on, so Stop (and closing the document)
   * is honoured while it resolves: the request is then not sent.
   */
  function sendWith(
    resolve: () => ResultAsync<Sendable, GenerateError>,
    target: GenerationTarget | undefined,
    /** The request's ID, when it is known before resolving. */
    known: string | null = null,
  ): ResultAsync<GenerationResult, GenerateError> {
    const refused = refuse();
    if (refused) return errAsync(refused);
    const abort = new AbortController();
    controller = abort;
    active.set({ segmentId: null, requestId: known, text: "" });
    const release = () => {
      if (controller === abort) controller = null;
      active.set(null);
    };
    const refuseWith = <T = GenerationResult>(error: GenerateError) => {
      release();
      return errAsync<T, GenerateError>(error);
    };
    return resolve()
      .andThen((found) =>
        validateModelRequest(
          options.storage,
          documentId,
          found.record.trashState,
        ).map(() => found),
      )
      .andThen((found) =>
        target?.kind === "replace"
          ? alternativesOf(target.segmentId).map((earlier) => ({
              ...found,
              earlier,
            }))
          : okAsync({ ...found, earlier: null }),
      )
      .orElse((error) =>
        refuseWith<Sendable & { earlier: AlternativeSource | null }>(error),
      )
      .andThen(({ record, retargeted, earlier }) =>
        whenFree(() => {
          const requestId = record.id;
          if (abort.signal.aborted) {
            release();
            return okAsync<GenerationResult, GenerateError>({
              outcome: "cancelled",
              segmentId: null,
              requestId,
              save: session.status.get(),
              retargeted,
            });
          }
          active.set({ segmentId: null, requestId, text: "" });
          const { request } = record;
          const profile = options.profile(request.profile);
          if (!profile) {
            return refuseWith({
              kind: "unknown_profile",
              profile: request.profile,
            });
          }
          const checked = checkRequest(profile, request);
          if (checked.isErr()) return refuseWith(checked.error);
          const placed = place(
            target ?? { kind: "after", blockId: record.after },
            requestId,
            earlier,
            typeof request.body.model === "string" ? request.body.model : null,
          );
          if (placed.isErr()) return refuseWith(placed.error);
          const placement = placed.value;
          return ResultAsync.fromPromise(
            stream(profile, requestId, request, placement, abort, retargeted),
            (cause): GenerateError => {
              // A bug, not an LLM failure: still end the generation, so neither
              // the segment nor this generator stays locked.
              abort.abort();
              try {
                placement.generation.abandon();
              } finally {
                placement.ended();
                release();
              }
              return {
                kind: "generation_failed",
                documentId,
                segmentId: placement.segmentId,
                message: cause instanceof Error ? cause.message : String(cause),
              };
            },
          );
        }),
      );
  }

  type Placement = {
    segmentId: string;
    generation: SegmentGeneration;
    /** The segment this generation replaces, as it was. */
    replaced: {
      segmentId: string;
      node: TElement;
      /** The segment's versions, which its text and the new one are among. */
      versions: Regeneration;
    } | null;
    /** What the generation writes is recorded as this. */
    origin: ChangeOrigin;
    /** Nothing more will be written as the generation's. */
    ended: () => void;
  };

  /**
   * What wrote the text in a segment about to be replaced, once its document's
   * alternatives are loaded.
   */
  const alternativesOf = (
    segmentId: string,
  ): ResultAsync<AlternativeSource, GenerateError> =>
    ResultAsync.fromSafePromise(getPassagesController(session).ready())
      // Without a readable record it is still kept, only without its request.
      .andThen(() => loadProvenance(segmentId).orElse(() => okAsync(null)))
      .map((stored) => ({
        kind: "rewrite",
        ...(typeof stored?.data.model === "string"
          ? { model: stored.data.model }
          : {}),
        ...(stored?.requestId ? { request: stored.requestId } : {}),
      }));

  /** Puts a generating segment where `target` says. */
  function place(
    target: GenerationTarget,
    requestId: string,
    earlier: AlternativeSource | null,
    model: string | null,
  ): Result<Placement, GenerateError> {
    const segmentId = newId();
    let placement: SegmentPlacement;
    let versions: Regeneration | null = null;
    if (target.kind === "replace") {
      const ready = readySegment(target.segmentId);
      if (ready.isErr()) return err(ready.error);
      const kept = getPassagesController(session).regeneration(
        target.segmentId,
        earlier ?? { kind: "rewrite" },
      );
      if (kept.isErr())
        return err({ kind: "alternatives_unavailable", error: kept.error });
      versions = kept.value;
      placement = { kind: "replace", segmentId: target.segmentId };
    } else if (target.blockId === null) {
      placement = { kind: "insert", index: editor.children.length };
    } else {
      const { blockId } = target;
      const at = editor.children.findIndex((node) => node.id === blockId);
      if (at === -1) {
        return err({ kind: "block_not_found", documentId, blockId });
      }
      placement = { kind: "insert", index: at + 1 };
    }
    // The first text of a blank page starts it, not under an empty line.
    const [only, ...others] = editor.children;
    if (
      placement.kind === "insert" &&
      only &&
      others.length === 0 &&
      NodeApi.string(only).trim() === ""
    )
      placement = { kind: "insert", index: 0 };
    const origin: ChangeOrigin = {
      who: "generation",
      change: `generation:${segmentId}`,
      why: { request: requestId },
    };
    const ended = session.generating({
      segmentId,
      replaces: target.kind === "replace" ? target.segmentId : null,
      origin,
    });
    const started = startGeneration(editor, segmentId, placement);
    if (!started) {
      ended();
      return err({
        kind: "segment_not_found",
        documentId,
        segmentId: target.kind === "replace" ? target.segmentId : segmentId,
      });
    }
    const replaced =
      target.kind === "replace" && started.replaced && versions
        ? { segmentId: target.segmentId, node: started.replaced, versions }
        : null;
    if (replaced) {
      // Saved at once, so the text that left the page is never only in memory.
      const writes = replaced.versions.begin(segmentId, {
        kind: "rewrite",
        ...(model === null ? {} : { model }),
        request: requestId,
      });
      void session.saveWith(writes, origin);
    }
    return ok({
      segmentId,
      generation: started.generation,
      origin,
      ended,
      replaced,
    });
  }

  async function stream(
    profile: BackendProfile,
    requestId: string,
    request: LlmRequest,
    { segmentId, generation, replaced, origin, ended }: Placement,
    abort: AbortController,
    retargeted: boolean,
  ): Promise<GenerationResult> {
    const startedAt = now();
    let text = "";
    /** The raw text the segment shows: `text` as of the last render. */
    let shownText = "";
    let parser = new GeneratedTextStream();
    /** Finished paragraphs already shown in their final form. */
    let shown = 0;
    const logprobs: TokenLogprob[] = [];
    let removed = false;
    /** An unexpected throw while showing text; ends the generation as failed. */
    let failure: unknown = null;
    let cancelRender: (() => void) | null = null;
    /** Where the segment stands, for putting back the text it replaced. */
    let stood = segmentPlace(editor, segmentId) ?? {
      index: editor.children.length,
      previous: null,
      next: null,
    };
    active.set({ segmentId, requestId, text });

    const record = (
      outcome: Provenance["outcome"],
      error: string | null,
      completion: {
        model: string | null;
        finishReason: string | null;
      } | null = null,
      tokens: TokenLogprob[] | null = logprobs,
    ) => {
      const at = now();
      const made = provenanceRecord(
        documentId,
        segmentId,
        {
          version: PROVENANCE_VERSION,
          requestId,
          profile: request.profile,
          endpoint: request.endpoint,
          model:
            completion?.model ??
            (typeof request.body.model === "string"
              ? request.body.model
              : null),
          sampler: samplerOf(request.body),
          outcome,
          finishReason: completion?.finishReason ?? null,
          error,
          text: shownText,
          received: text,
          logprobs: tokens,
          startedAt,
          finishedAt: at,
        },
        at,
      );
      written.set(segmentId, made);
      return made;
    };
    // Whatever save first holds the segment holds its request too, so text
    // cut off by a closed tab can still be traced and regenerated.
    let noted = false;
    const stopNoting = session.onSaving(() => {
      if (noted) return null;
      noted = true;
      return { annotations: [record("interrupted", null)] };
    });
    const save = (
      records: readonly AnnotationRecord[],
      versions: SidecarWrites = {},
    ) => {
      stopNoting();
      const annotations = [...records, ...(versions.annotations ?? [])];
      return session.saveWith({ ...versions, annotations }, origin);
    };

    const render = () => {
      cancelRender = null;
      if (generation.state !== "live" || failure !== null) return;
      try {
        const { finished } = parser;
        const present = generation.render(
          [...finished, ...parser.tail()],
          shown,
        );
        shown = finished.length;
        shownText = text;
        active.set({ segmentId, requestId, text });
        if (!present) {
          removed = true;
          abort.abort();
        }
      } catch (cause) {
        failure = cause;
        abort.abort();
      }
    };
    // The writer edited the segment: it was finished as shown; stop sending.
    generation.onStop = () => {
      stood = segmentPlace(editor, segmentId) ?? stood;
      // Called before the edit lands: what follows is the writer's.
      session.mark();
      ended();
      cancelRender?.();
      cancelRender = null;
      abort.abort();
    };
    const result = await sendRequest(profile, request, {
      signal: abort.signal,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      onDelta: (delta) => {
        text += delta.text;
        parser.push(delta.text);
        logprobs.push(...delta.logprobs);
        cancelRender ??= scheduleRender(render);
      },
    });
    if (controller === abort) controller = null;
    (cancelRender as (() => void) | null)?.();
    generation.onStop = null;

    const done = (
      outcome: GenerationOutcome,
      kept: string | null,
      save: SaveStatus,
      error?: LlmError,
      restored = false,
    ): GenerationResult => {
      stopNoting();
      active.set(null);
      return {
        outcome,
        segmentId: kept,
        requestId,
        save,
        retargeted,
        ...(restored ? { restored } : {}),
        ...(error ? { error } : {}),
      };
    };

    /** Finishes the segment as shown and saves its provenance. */
    const keep = async (
      outcome: GenerationOutcome,
      error: string | null,
      llmError?: LlmError,
    ): Promise<GenerationResult> => {
      try {
        generation.finish();
      } catch {
        generation.abandon();
      }
      const completion = result.isOk() ? result.value : null;
      const provenance = record(
        outcome,
        error,
        completion,
        completion ? completion.logprobs : logprobs,
      );
      // Whatever changed since the writer stopped it is the writer's.
      if (outcome === "stopped") session.mark();
      const saving = save([provenance]);
      ended();
      return done(outcome, segmentId, await saving, llmError);
    };

    const failed = (cause: unknown) =>
      keep(
        "failed",
        `Showing the output failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      );

    /**
     * The writer deleted or undid the new segment. Undo and redo can bring it
     * back, so its request is recorded. If they deleted it, the text it
     * replaced goes back where it was.
     */
    const removedByWriter = (): Promise<GenerationResult> => {
      generation.abandon();
      // Taking it out was the writer's.
      session.mark();
      ended();
      // With nothing streaming, an undo elsewhere may be writing the document.
      return session.whenFree(async () => {
        const back =
          replaced !== null && segmentIndex(editor, replaced.segmentId) === -1;
        let versions: SidecarWrites = {};
        if (back) {
          putBackSegment(editor, replaced.node, segmentId, stood);
          versions = replaced.versions.putBack();
        }
        const saved = await save([record("cancelled", null)], versions);
        return done("cancelled", null, saved, undefined, back);
      });
    };

    try {
      if (failure !== null) return await failed(failure);
      if (generation.state === "stopped") {
        // The stopping edit may have removed the segment too. Emptying one
        // that stands in for earlier text is the same: that text comes back.
        const at = segmentIndex(editor, segmentId);
        const node = editor.children[at];
        return !node || (replaced && NodeApi.string(node) === "")
          ? await removedByWriter()
          : await keep("stopped", null);
      }
      if (result.isOk() && result.value.text !== text) {
        // Not streamed (or the stream disagreed): show the whole response.
        text = result.value.text;
        parser = new GeneratedTextStream();
        parser.push(text);
        shown = 0;
      }
      if (!removed) render();
      if (failure !== null) return await failed(failure);

      const outcome: GenerationOutcome = result.isOk()
        ? "complete"
        : result.error.kind === "aborted"
          ? "cancelled"
          : "failed";
      const error = result.isErr() ? result.error : undefined;
      if (removed) return await removedByWriter();
      if (parser.finished.length === 0 && parser.tail().length === 0) {
        session.mark();
        ended();
        generation.discard();
        // Its segment may have been saved, and is taken out again.
        const versions = replaced?.versions.withdraw();
        return done(
          outcome,
          null,
          await save(
            noted ? [record(outcome, error?.message ?? null)] : [],
            versions,
          ),
          error,
          replaced !== null,
        );
      }
      return await keep(outcome, error ? error.message : null, error);
    } catch (cause) {
      return await failed(cause);
    }
  }

  return {
    documentId,
    active,
    prepare,
    revise: (requestId, request) =>
      requests.revise(requestId, request).mapErr((e): GenerateError => e),
    send: (requestId, target) =>
      sendWith(
        () => load(requestId).map((record) => ({ record, retargeted: false })),
        target,
        requestId,
      ),
    sendEdited: (parentId, request, target, madeFor) =>
      sendWith(
        () =>
          requests
            .revise(parentId, request, madeFor)
            .mapErr((e): GenerateError => e)
            .map((record) => ({ record, retargeted: false })),
        target,
      ),
    regenerate(segmentId, other) {
      const refused = refuse();
      if (refused) return errAsync(refused);
      const ready = readySegment(segmentId);
      if (ready.isErr()) return errAsync(ready.error);
      return sendWith(
        () =>
          typeof other === "string"
            ? load(other).map((record) => ({ record, retargeted: false }))
            : requestIdOf(segmentId)
                .andThen(load)
                .andThen((made): ResultAsync<Sendable, GenerateError> => {
                  const instead = other?.(made) ?? null;
                  return instead
                    ? prepare(instead).map((record) => ({
                        record,
                        retargeted: false,
                      }))
                    : sendable(made.id);
                }),
        { kind: "replace", segmentId },
      );
    },
    segmentRequest: (segmentId) =>
      requestIdOf(segmentId).andThen(load).map(current),
    cancel() {
      controller?.abort();
    },
    accept(segmentId) {
      if (session.readOnly) return errAsync({ kind: "read_only", documentId });
      const ready = readySegment(segmentId);
      if (ready.isErr()) return errAsync(ready.error);
      return loadProvenance(segmentId).andThen((stored) =>
        whenFree(() => {
          // Checked again: the segment may have changed while loading.
          const still = readySegment(segmentId);
          if (still.isErr())
            return errAsync<AcceptResult, GenerateError>(still.error);
          session.mark();
          const blocks = unwrapSegment(editor, segmentId) ?? [];
          return ResultAsync.fromSafePromise(
            session.saveWith(
              {},
              {
                who: "writer",
                label: "acceptGeneration",
                ...(stored?.requestId
                  ? { why: { request: stored.requestId } }
                  : {}),
              },
            ),
          ).map((save) => ({ blocks, save }));
        }),
      );
    },
  };
}

/**
 * Where generation after top-level block `after` continues from: the end of
 * that block (of a segment's last block), or the end of the document.
 */
function cursorAfter(
  documentId: string,
  document: ContentDocument,
  after: string | null,
): Result<BuildContextInput["cursor"], GenerateError> {
  if (after === null) return ok(null);
  const block = document.find((node) => node.id === after);
  if (!block)
    return err({ kind: "block_not_found", documentId, blockId: after });
  if (block.type === "ai_segment") {
    if (block.status === "generating") {
      return err({ kind: "segment_generating", documentId, segmentId: after });
    }
    const last = block.children.at(-1);
    if (!last) return ok(null);
    return ok({ blockId: last.id, offset: blockText(last).length });
  }
  if (block.type === "placeholder") {
    return ok({ blockId: block.id, offset: block.children[0].text.length });
  }
  return ok({ blockId: block.id, offset: blockText(block).length });
}
