import { Pin } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import type {
  BibleBreakdown,
  CardChoice,
  ContextBreakdown,
  SectionSelection,
} from "~/context/builder";
import type { ContextRequest } from "~/context/requests";
import type { LlmRequest } from "~/llm/types";
import { useReloadGuard } from "~/workspace/reload-guard";
import {
  AgentTurnSlip,
  type AgentTurnSlipProps,
  NextTurnSlip,
  type NextTurnSlipProps,
} from "./agent-slip";
import { draftOf, type RequestDraft, requestFromDraft } from "./draft";
import { ARIA_SHORTCUTS, shortcutLabel } from "./shortcuts";
import { count, Part, SentPart } from "./slip-parts";

/**
 * The context viewer: one component for every request the app sends, set in
 * a slip beside what it explains (DESIGN.md, Request Slip and Agent Slip).
 * - `request` (the default): a prose generation's stored request, editable
 *   before Send.
 * - `turn`: a past or running story agent turn, read-only: what it sent and
 *   each tool call it made (`./agent-slip.tsx`).
 * - `next`: a story agent session's next turn, its prompt, model and
 *   context editable, the edits sent with the composer's Send.
 */
export type ContextViewerProps =
  | RequestViewerProps
  | AgentTurnSlipProps
  | NextTurnSlipProps;

export function ContextViewer(props: ContextViewerProps) {
  switch (props.kind) {
    case "turn":
      return <AgentTurnSlip {...props} />;
    case "next":
      return <NextTurnSlip {...props} />;
    default:
      return <RequestViewer {...props} />;
  }
}

export type RequestViewerProps = RequestViewerCommon &
  (
    | { readonly readOnly: true; readonly onSend?: never }
    | {
        readonly readOnly?: false;
        readonly onSend: (edited: LlmRequest | null) => void;
      }
  );

interface RequestViewerCommon {
  readonly kind?: "request";
  /** The stored request to show: assembled, or a revision. */
  readonly record: ContextRequest;
  /**
   * How the request was put together. Defaults to an assembled record's own
   * breakdown; for a revision, pass its `assembledFrom` record's (it
   * describes the original, before the writer's edits), or null.
   */
  readonly breakdown?: ContextBreakdown | null;
  /** Disables sending, e.g. while a generation runs. */
  readonly disabled?: boolean;
  /**
   * Sent and not yet answered: the request can't be edited, and Stop
   * (`onStop`) takes Send's place.
   */
  readonly sending?: boolean;
  readonly onStop?: () => void;
  /** What the writer calls the request's profile; its identifier otherwise. */
  readonly profileLabel?: string;
  /**
   * Pins or excludes story bible sections; the host puts the request
   * together again with them, which gives a new `record`. Without it the
   * sections are shown and can't be changed (a segment's past request).
   */
  readonly onSelectSections?: (selection: SectionSelection) => void;
  /**
   * The request is being put together again after a section change: Send
   * and the section actions wait for the new `record`.
   */
  readonly assembling?: boolean;
  /** Prevent a second request replacing unsent edits in this viewer. */
  readonly holdEdits?: () => () => void;
}

/**
 * Shows the exact request a generation will send, and how it was put
 * together, and lets the writer edit the model input and parameters before
 * sending. Profile, endpoint and URL are shown, not editable. Edits are kept
 * here until Send; a new `record` discards them.
 */
function RequestViewer({
  record,
  breakdown = record.origin === "assembled" ? record.breakdown : null,
  onSend,
  readOnly = false,
  disabled = false,
  sending = false,
  onStop,
  profileLabel,
  onSelectSections,
  assembling = false,
  holdEdits,
}: RequestViewerProps) {
  const { request } = record;
  const original = draftOf(request);
  const [source, setSource] = useState(record);
  const [draft, setDraft] = useState<RequestDraft>(original);
  // Reset before committing the new request. A layout effect would briefly
  // treat the previous text as an edit and disable the focused section.
  if (source !== record) {
    setSource(record);
    setDraft(original);
  }
  const edited = JSON.stringify(draft) !== JSON.stringify(original);
  useLayoutEffect(() => {
    if (edited && !readOnly) return holdEdits?.();
  }, [edited, readOnly, holdEdits]);
  useReloadGuard(
    edited && !readOnly
      ? "Send or discard the edited model request before reloading."
      : null,
  );
  const built = requestFromDraft(request, draft);
  const problem = built.isErr() ? built.error : null;

  const setMessage = (index: number, content: string) =>
    setDraft((current) =>
      current.input?.kind === "chat"
        ? {
            ...current,
            input: {
              kind: "chat",
              messages: current.input.messages.map((m, i) =>
                i === index ? { ...m, content } : m,
              ),
            },
          }
        : current,
    );

  return (
    <section className="context-viewer" aria-label="Request to the model">
      <header className="context-viewer-header">
        <p className="context-viewer-target" title={request.url}>
          {profileLabel ?? request.profile} · {request.endpoint} ·{" "}
          <code>{request.url}</code>
        </p>
        {record.origin === "revision" ? (
          <p className="context-viewer-origin">
            Edited from request {record.parentId}
          </p>
        ) : null}
      </header>

      {breakdown ? (
        <>
          {edited || record.origin === "revision" ? (
            <p className="context-viewer-note">
              Original assembly breakdown, before edits. The current request
              below is authoritative; edits may change or remove this material.
            </p>
          ) : null}
          <Breakdown breakdown={breakdown} />
        </>
      ) : (
        <p className="context-viewer-note">
          The original assembly breakdown is unavailable. Read the stored
          request below.
        </p>
      )}
      {breakdown?.bible ? (
        <BibleSections
          bible={breakdown.bible}
          unit={breakdown.budget.unit}
          {...(onSelectSections &&
          !readOnly &&
          !sending &&
          record.origin === "assembled"
            ? { onSelect: onSelectSections }
            : {})}
          assembling={assembling}
          edited={edited}
        />
      ) : null}

      {readOnly ? (
        <RequestText request={request} />
      ) : (
        <form
          className="context-viewer-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (disabled || assembling || sending || built.isErr()) return;
            onSend?.(edited ? built.value : null);
          }}
        >
          <fieldset
            className="context-viewer-fields"
            disabled={sending || assembling}
          >
            {draft.input?.kind === "chat"
              ? draft.input.messages.map((message, index) => (
                  <Part
                    // Messages are edited in place, never reordered.
                    // biome-ignore lint/suspicious/noArrayIndexKey: position is the identity
                    key={index}
                    label={`${ROLE_LABELS[message.role]} message`}
                    kind={message.role}
                    value={message.content}
                    original={originalMessage(request, index)}
                    onChange={(content) => setMessage(index, content)}
                  />
                ))
              : null}
            {draft.input?.kind === "completion" ? (
              <Part
                label="Prompt"
                kind="prompt"
                value={draft.input.prompt}
                original={originalPrompt(request)}
                onChange={(prompt) =>
                  setDraft({ ...draft, input: { kind: "completion", prompt } })
                }
              />
            ) : null}
            {draft.input === null ? (
              <p className="context-viewer-note">
                The input isn't in the shape the {request.endpoint} endpoint
                reads; it is shown with the parameters below.
              </p>
            ) : null}
            <Part
              label="Parameters (JSON)"
              kind="parameters"
              value={draft.parameters}
              original={original.parameters}
              onChange={(parameters) => setDraft({ ...draft, parameters })}
              code
            />
          </fieldset>
          {problem ? (
            <p className="context-viewer-problem" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="context-viewer-actions">
            <button
              type="button"
              className="button button-ghost button-small context-viewer-discard"
              disabled={!edited || sending}
              onClick={() => setDraft(original)}
            >
              Discard edits
            </button>
            {sending ? (
              <>
                <output className="context-viewer-sending">Sending…</output>
                <button
                  type="button"
                  className="button button-small context-viewer-stop"
                  onClick={onStop}
                  aria-keyshortcuts={ARIA_SHORTCUTS.stop}
                  title={shortcutLabel("stop")}
                >
                  Stop
                </button>
              </>
            ) : (
              <button
                type="submit"
                className="button button-primary button-small context-viewer-send"
                disabled={disabled || assembling || problem !== null}
                aria-keyshortcuts={ARIA_SHORTCUTS.generate}
                title={shortcutLabel("generate")}
              >
                {edited ? "Send edited request" : "Send"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

const ROLE_LABELS = {
  system: "System",
  user: "User",
  assistant: "Assistant",
} as const;

const originalMessage = (request: LlmRequest, index: number) => {
  const input = draftOf(request).input;
  return input?.kind === "chat" ? (input.messages[index]?.content ?? "") : "";
};

const originalPrompt = (request: LlmRequest) => {
  const input = draftOf(request).input;
  return input?.kind === "completion" ? input.prompt : "";
};

function Breakdown({ breakdown }: { breakdown: ContextBreakdown }) {
  const { window, cards, budget, instruction } = breakdown;
  return (
    <div className="context-viewer-breakdown">
      <p className="context-viewer-window">
        Story window: {count(window.text.length)} of {count(window.available)}{" "}
        characters before the cursor
        {window.truncated
          ? ` (earlier text left out: ${limitReason(window.limitedBy)})`
          : ""}
        .
        {window.excludedSegments.length > 0
          ? ` ${window.excludedSegments.length} AI segment(s) still generating left out.`
          : ""}
      </p>
      <p className="context-viewer-budget">
        Budget: {count(budget.used)} of {count(budget.limit)} {budget.unit}.
        {breakdown.position.kind === "scene" || breakdown.bible !== undefined
          ? " Facts as of this scene."
          : " Not a scene: facts as at the start of the story."}
      </p>
      <SentPart
        label="Task and direction"
        kind="instruction"
        value={instruction.text}
        state="at assembly"
      />
      <SentPart
        label="Story window"
        kind="window"
        value={window.text}
        state="at assembly"
      />
      {window.earlier ? (
        <SentPart
          label="The scenes before"
          kind="window"
          value={window.earlier}
          state="at assembly"
        />
      ) : null}
      {instruction.writer ? (
        <p className="context-viewer-instruction">
          Your instruction: {instruction.writer}
        </p>
      ) : null}
      <details className="context-viewer-priority">
        <summary>What was included</summary>
        <p>
          The instructions and the text just before the cursor always go in.
          Then, until the budget is full: what you pinned, the rest of the story
          bible with more of the text, what the scene links to, and the names
          nearest the cursor.
        </p>
      </details>
      {!breakdown.bible ? (
        <p className="context-viewer-note">
          No story bible sections were recorded for this request.
        </p>
      ) : null}
      {cards.length > 0 ? (
        <>
          <p className="context-viewer-bible-head">
            World{" "}
            <span className="context-viewer-part-size" aria-hidden="true">
              {budget.unit}
            </span>
          </p>
          <ul className="context-viewer-cards" aria-label="World cards">
            {cards.map((card) => (
              <li key={card.entry} data-included={String(card.included)}>
                <details>
                  <summary>
                    <span className="context-viewer-part-label">
                      {card.title}
                    </span>
                    <span className="context-viewer-part-size">
                      <span className="visually-hidden"> · </span>
                      {count(card.size)}{" "}
                      <span className="visually-hidden">{budget.unit}</span>
                      {card.included && (
                        <span className="visually-hidden"> · included</span>
                      )}
                    </span>
                    <span className="context-viewer-part-why">
                      <span className="visually-hidden"> · </span>
                      {cardReasons(card)}
                      {!card.included && " · left out to fit the budget"}
                    </span>
                  </summary>
                  <div className="context-viewer-sent">{card.text}</div>
                </details>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function limitReason(limit: ContextBreakdown["window"]["limitedBy"]): string {
  switch (limit) {
    case "preferred":
      return "the window's preferred length";
    case "budget":
      return "the budget";
    case "document":
      return "the start of the document";
  }
}

/**
 * The story bible sections the request was put together with, each with
 * what became of it, and Pin and Leave out when `onSelect` is given.
 */
function BibleSections({
  bible,
  unit,
  onSelect,
  assembling,
  edited,
}: {
  bible: BibleBreakdown;
  unit: string;
  onSelect?: (selection: SectionSelection) => void;
  assembling: boolean;
  edited: boolean;
}) {
  const selection: SectionSelection = {
    pinned: bible.sections.filter((s) => s.pinned).map((s) => s.title),
    excluded: bible.sections.filter((s) => s.excluded).map((s) => s.title),
  };
  const without = (titles: readonly string[], title: string) =>
    titles.filter((t) => t !== title);
  // A section is pinned or left out, not both.
  const pin = (title: string, on: boolean) =>
    onSelect?.({
      pinned: on
        ? [...selection.pinned, title]
        : without(selection.pinned, title),
      excluded: without(selection.excluded, title),
    });
  const exclude = (title: string, on: boolean) =>
    onSelect?.({
      pinned: without(selection.pinned, title),
      excluded: on
        ? [...selection.excluded, title]
        : without(selection.excluded, title),
    });
  return (
    <div className="context-viewer-bible">
      <p className="context-viewer-bible-head">
        Story bible{" "}
        <span className="context-viewer-part-size" aria-hidden="true">
          {unit}
        </span>
      </p>
      {edited && onSelect && (
        <p className="context-viewer-note">
          Changing sections rebuilds the request. Send your edit or choose
          Discard edits first.
        </p>
      )}
      {assembling ? (
        <output className="context-viewer-note">
          Putting the request together again…
        </output>
      ) : null}
      {bible.cleared.length > 0 ? (
        <p className="context-viewer-note">
          No longer in the bible, so cleared: {bible.cleared.join(", ")}.
        </p>
      ) : null}
      <ul className="context-viewer-cards" aria-label="Story bible sections">
        {bible.sections.map((section) => (
          <li key={section.title} data-included={String(section.included)}>
            <details>
              <summary>
                <span className="context-viewer-part-label">
                  {section.title}
                </span>
                <span className="context-viewer-part-size">
                  <span className="visually-hidden"> · </span>
                  {count(section.size)}{" "}
                  <span className="visually-hidden">{unit}</span>
                  {(section.pinned ||
                    (section.included && !section.excluded)) && (
                    <span className="visually-hidden">
                      {section.pinned && " · pinned"}
                      {section.included && !section.excluded && " · included"}
                    </span>
                  )}
                </span>
                {(section.excluded || !section.included) && (
                  <span className="context-viewer-part-why">
                    <span className="visually-hidden"> · </span>
                    {section.excluded
                      ? "Left out"
                      : "Left out to fit the budget"}
                  </span>
                )}
              </summary>
              <div className="context-viewer-sent">{section.text}</div>
            </details>
            {onSelect ? (
              <span className="context-viewer-section-actions">
                <button
                  type="button"
                  className="icon-button"
                  title={section.pinned ? "Unpin" : "Pin"}
                  disabled={edited}
                  aria-disabled={assembling || undefined}
                  aria-pressed={section.pinned}
                  aria-label={`${section.pinned ? "Unpin" : "Pin"} ${section.title}`}
                  onClick={() =>
                    !assembling && pin(section.title, !section.pinned)
                  }
                >
                  <Pin size={14} aria-hidden="true" />
                  <span className="visually-hidden">
                    {section.pinned ? "Unpin" : "Pin"}
                  </span>
                </button>
                <button
                  type="button"
                  className="slip-include"
                  title={section.excluded ? "Include" : "Leave out"}
                  disabled={edited}
                  aria-disabled={assembling || undefined}
                  aria-pressed={section.excluded}
                  aria-label={`${section.excluded ? "Include" : "Leave out"} ${section.title}`}
                  onClick={() =>
                    !assembling && exclude(section.title, !section.excluded)
                  }
                >
                  <span className="visually-hidden">
                    {section.excluded ? "Include" : "Leave out"}
                  </span>
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Uses only the saved evidence, never the current world's links or names. */
function cardReasons(card: CardChoice): string {
  const reasons: string[] = [];
  if (card.selection) {
    if (card.selection.manualPin) reasons.push("manually pinned");
    if (card.selection.sceneLink)
      reasons.push("automatically linked to this scene");
  } else if (card.reasons.includes("pinned")) {
    reasons.push("pinned or scene-linked (older request; source not recorded)");
  }
  if (card.reasons.includes("mentioned")) {
    reasons.push(
      card.mention
        ? `matched “${card.mention.name}” in ${card.mention.within === "about" ? "the scene’s title or synopsis" : card.mention.within === "earlier" ? "the scenes before" : "the story window"}`
        : "mentioned (matched name not recorded)",
    );
  }
  return reasons.join("; ");
}

function RequestText({ request }: { request: LlmRequest }) {
  const draft = draftOf(request);
  return (
    <section aria-label="Stored request">
      <p className="context-viewer-note">
        Exact stored request. Inspection does not send it.
      </p>
      {draft.input?.kind === "chat"
        ? draft.input.messages.map((message, index) => (
            <SentPart
              key={`${index}-${message.role}`}
              label={`${ROLE_LABELS[message.role]} message`}
              kind={message.role}
              value={message.content}
              state="stored"
            />
          ))
        : null}
      {draft.input?.kind === "completion" ? (
        <SentPart
          label="Prompt"
          kind="prompt"
          value={draft.input.prompt}
          state="stored"
        />
      ) : null}
      <SentPart
        label="Parameters (JSON)"
        kind="parameters"
        value={draft.parameters}
        code
        state="stored"
      />
    </section>
  );
}
