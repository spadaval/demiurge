/**
 * Edits made straight on the World's pages: the forms they open, writing kept
 * in place, and the report of what the last one did. Every one runs a story
 * command through `BibleEdits.edit` (`./bible-edit.tsx`).
 */
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { err, ok } from "neverthrow";
import { useEffect, useId, useRef, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { deliberateGaps, type Gap, storyGaps } from "~/story/gaps";
import { formatRef, parseRef } from "~/story/refs";
import type { ProseNotRead } from "~/story/stored-prose";
import type { Count, Ref } from "~/story/story";
import type { EditWarnings, SuspectData } from "~/story/tools";
import { refLabel } from "~/story/touches";
import { useReloadGuard } from "~/workspace/reload-guard";
import type { Bible } from "./bible";
import { useBibleEdits } from "./bible-edit";
import { useServices, useStore } from "./hooks";
import { eventRows } from "./inspector-model";
import {
  ActionRow,
  event,
  plural,
  quoted,
  RecordRef,
  RefLabel,
  sameRef,
  useInspector,
  ViewLink,
} from "./inspector-parts";
import { createPageField, type PageField } from "./page-field";

// ── The report ───────────────────────────────────────────────────────────

/** How long a report with nothing to follow up stays. */
const REPORT_MS = 6000;

/**
 * The last edit's outcome, in a card at the foot of the page so that it never
 * moves the rows being worked on: what was done, then what it kept (timeline
 * problems, other contradictions) and the records and prose that may still
 * state what it changed. One with nothing to follow up leaves by itself.
 */
export function EditReport() {
  const { outcome, dismiss } = useBibleEdits();
  const latest = useRef(dismiss);
  latest.current = dismiss;
  const plain =
    outcome?.kind === "saved" &&
    outcome.proseNotRead.length === 0 &&
    (outcome.warnings === null || !hasWarnings(outcome.warnings));
  // biome-ignore lint/correctness/useExhaustiveDependencies: each outcome gets its own time
  useEffect(() => {
    if (!plain) return;
    const timer = setTimeout(() => latest.current(), REPORT_MS);
    return () => clearTimeout(timer);
  }, [plain, outcome]);
  return (
    <div className="edit-report-place" aria-live="polite">
      {outcome !== null && (
        <section
          className="edit-report"
          data-error={outcome.kind === "saved" ? undefined : true}
          aria-label="Last edit"
        >
          <p className="edit-report-head">
            {outcome.kind === "saved" && outcome.done}
            {outcome.kind === "refused" &&
              `Not changed: ${outcome.message}${outcome.message.endsWith(".") ? "" : "."}`}
            {outcome.kind === "failed" && outcome.message}
          </p>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={dismiss}
          >
            <X size={16} aria-hidden="true" />
          </button>
          {outcome.kind === "saved" && outcome.warnings !== null && (
            <EditWarningLines warnings={outcome.warnings} />
          )}
          {outcome.kind === "saved" && outcome.proseNotRead.length > 0 && (
            <ProseNotReadLines notRead={outcome.proseNotRead} />
          )}
        </section>
      )}
    </div>
  );
}

const hasWarnings = (w: EditWarnings) =>
  w.timelineProblems.length > 0 ||
  w.contradictions.length > 0 ||
  w.alsoRemoved.length > 0 ||
  w.droppedLinks !== null ||
  w.crossedLinks.length > 0 ||
  w.stale !== null;

function EditWarningLines({ warnings: w }: { warnings: EditWarnings }) {
  const { story } = useInspector();
  const kept = [
    ...w.timelineProblems.map((message) => `Timeline: ${message}`),
    ...w.contradictions.map(
      ({ source, message }) =>
        `${source.replace(/^./, (c) => c.toUpperCase())}: ${message}`,
    ),
  ];
  const notes = [
    ...(w.alsoRemoved.length > 0
      ? [`Also removed: ${w.alsoRemoved.join(", ")}.`]
      : []),
    ...(w.droppedLinks === null
      ? []
      : [
          `Dropped from ${w.droppedLinks.scene}: ${w.droppedLinks.refs.join(", ")}.`,
        ]),
    ...w.crossedLinks.map(
      ({ scene, how, ref }) =>
        `Scene ${scene} now both ${how} and withholds ${ref}; one of the two is probably meant.`,
    ),
  ];
  const { stale } = w;
  if (kept.length === 0 && notes.length === 0 && stale === null) return null;
  return (
    <ul className="edit-report-lines">
      {kept.map((line) => (
        <li key={line}>
          {line} <ViewLink view="contradictions">kept</ViewLink>
        </li>
      ))}
      {notes.map((line) => (
        <li key={line}>{line}</li>
      ))}
      {stale?.kind === "countNote" && (
        <li>
          May now be stale: the note at{" "}
          <RecordRef subject={event(stale.next.at)} />, “{stale.next.note}”,
          says {stale.stated}, the change of {stale.was} from {stale.from.value}
          ; from the new {stale.value} it is {stale.now}.
        </li>
      )}
      {stale?.kind === "suspects" && (
        <li>
          May still state the old {(() => {
            const ref = parseRef(stale.ref);
            return ref.isOk() ? quoted(story, ref.value) : stale.ref;
          })()}, likeliest first; nothing was rewritten:
          <ul className="edit-report-suspects">
            {stale.suspects.map((s) => (
              <SuspectLine key={suspectKey(s)} suspect={s} />
            ))}
          </ul>
          {stale.traced > stale.suspects.length && (
            <span className="edit-report-more">
              {plural(
                stale.traced - stale.suspects.length,
                "more record is",
                "more records are",
              )}{" "}
              linked to it without naming it.
            </span>
          )}
        </li>
      )}
    </ul>
  );
}

/**
 * Scenes whose prose the edit's trace couldn't read: they may still state
 * the old version though no suspect names them.
 */
function ProseNotReadLines({ notRead }: { notRead: readonly ProseNotRead[] }) {
  return (
    <div className="edit-report-unread">
      Not traced, so may still state the old version:
      <ul className="edit-report-suspects">
        {notRead.map((n) => (
          <li key={`${n.scene}/${n.documentId}`}>
            <RecordRef subject={{ kind: "scene", id: n.scene }} record />
            <span className="touch-how">{n.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const suspectKey = (s: SuspectData) =>
  s.target.kind === "record"
    ? s.target.ref
    : `${s.target.scene}/${s.target.blockId ?? ""}/${s.target.text}`;

/** One suspect: a record, or a paragraph of a scene's prose, with why. */
function SuspectLine({ suspect: s }: { suspect: SuspectData }) {
  const { target } = s;
  const why = s.reasons.join("; ");
  if (target.kind === "record") {
    const ref = parseRef(target.ref);
    return (
      <li>
        {ref.isOk() ? <RecordRef subject={ref.value} /> : target.ref}
        <span className="touch-how">{why}</span>
      </li>
    );
  }
  const scene: Ref = { kind: "scene", id: target.scene };
  return (
    <li>
      {target.documentId === null ? (
        <RecordRef subject={scene} />
      ) : (
        <Link
          to="/doc/$documentId"
          params={{ documentId: target.documentId }}
          className="ref"
        >
          <RefLabel subject={scene} />
        </Link>
      )}
      {target.text.trim() !== "" && (
        <span className="edit-report-quote">
          {" "}
          “
          {target.text.length > 120
            ? `${target.text.slice(0, 119).trimEnd()}…`
            : target.text}
          ”
        </span>
      )}
      <span className="touch-how">{why}</span>
    </li>
  );
}

// ── Forms ────────────────────────────────────────────────────────────────

/**
 * One line asked for where the thing stands. Enter runs the command the text
 * makes and closes the form once it saves; Escape cancels.
 */
export function TextForm({
  label,
  placeholder,
  submit,
  command,
  done,
  onClose,
  initial = "",
}: {
  label: string;
  placeholder: string;
  submit: string;
  command: (text: string) => StoryCommand;
  done: (text: string) => string;
  onClose: () => void;
  /** What the field starts with: the text an edit rewrites. */
  initial?: string;
}) {
  const { pending, edit } = useBibleEdits();
  const [text, setText] = useState(initial);
  useReloadGuard(
    text !== initial
      ? "Save or cancel the record edit before reloading."
      : null,
  );
  const trimmed = text.trim();
  return (
    <form
      className="edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed === "" || pending) return;
        void edit(command(trimmed), done(trimmed)).then(
          (saved) => saved && onClose(),
        );
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <input
        type="text"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        // biome-ignore lint/a11y/noAutofocus: the form opens on the action that asks for it
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      <button
        type="submit"
        className="button button-primary"
        disabled={pending || trimmed === ""}
      >
        {submit}
      </button>
      <button type="button" className="button button-ghost" onClick={onClose}>
        Cancel
      </button>
    </form>
  );
}

/**
 * Words not saved yet, by record and field. They outlive the page, so words
 * whose save failed are still there when the writer comes back to it.
 */
const drafts = new WeakMap<Bible, Map<string, PageField>>();

function draftOf(bible: Bible, key: string): PageField {
  const kept = drafts.get(bible) ?? new Map<string, PageField>();
  drafts.set(bible, kept);
  const draft = kept.get(key) ?? createPageField();
  kept.set(key, draft);
  return draft;
}

/**
 * A record's text, written on the page: a summary, notes, the stakes. It
 * saves on Enter or when the writer leaves it, Escape puts it back, and a
 * failed save keeps the words and says so.
 */
export function RecordText({
  subject,
  field,
  label,
  placeholder,
  value,
  command,
  className = "",
}: {
  subject: Ref;
  field: string;
  label: string;
  placeholder: string;
  value: string;
  command: (text: string) => StoryCommand;
  className?: string;
}) {
  const { bible } = useServices();
  const { writable, edit } = useBibleEdits();
  const { story } = useInspector();
  const id = useId();
  const draft = draftOf(bible, `${formatRef(subject)}/${field}`);
  const state = useStore(draft.state);
  useReloadGuard(
    state.dirty ? `Save or discard ${label.toLowerCase()} first.` : null,
  );
  const save = () => {
    if (draft.state.get().text === value) return draft.discard();
    void draft.save(async (text) =>
      (await edit(
        command(text.trim()),
        `Saved ${label.toLowerCase()} of ${quoted(story, subject)}.`,
      ))
        ? ok(true)
        : err("Your words are kept here."),
    );
  };
  const latest = useRef(save);
  latest.current = save;
  // Following a link takes the field away before it can lose focus.
  useEffect(() => () => latest.current(), []);
  if (!writable)
    return value.trim() === "" ? null : (
      <p className={`record-text ${className}`}>{value}</p>
    );
  return (
    <>
      <textarea
        className={`bare-field record-text ${className}`}
        rows={1}
        aria-label={label}
        aria-describedby={state.problem ? id : undefined}
        placeholder={placeholder}
        value={state.text ?? value}
        onChange={(e) => draft.type(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            draft.discard();
          }
        }}
      />
      {state.problem !== null && (
        <p id={id} className="record-problem" role="alert">
          Not saved. {state.problem}{" "}
          <button type="button" className="text-action" onClick={save}>
            Try again
          </button>
        </p>
      )}
    </>
  );
}

/**
 * A quantity's value at an event: a value already there is replaced, keeping
 * its note unless a new one is written.
 */
export function CountValueForm({
  count: c,
  onClose,
}: {
  count: Count;
  /** Given where the form was opened from a row. */
  onClose?: () => void;
}) {
  const { story, contradictions } = useInspector();
  const { pending, edit } = useBibleEdits();
  const { placed, unplaced } = eventRows(story, contradictions);
  const events = [...placed, ...unplaced].map((r) => r.event);
  const [value, setValue] = useState("");
  const [at, setAt] = useState(c.values.at(-1)?.at ?? events[0]?.id ?? "");
  const [note, setNote] = useState("");
  useReloadGuard(
    value || note ? "Save or clear the count edit before reloading." : null,
  );
  if (events.length === 0)
    return <p className="empty">Add an event to set a value at.</p>;
  const number = value.trim() === "" ? Number.NaN : Number(value);
  const ready = Number.isFinite(number) && events.some((e) => e.id === at);
  const name = quoted(story, { kind: "count", id: c.id });
  return (
    <form
      className="count-form"
      aria-label={`Set a value of ${name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || pending) return;
        const written = note.trim();
        void edit(
          {
            type: "setCount",
            id: c.id,
            at,
            value: number,
            ...(written === "" ? {} : { note: written }),
          },
          `Set ${name} to ${number} at ${quoted(story, event(at))}.`,
        ).then((saved) => {
          if (!saved) return;
          setValue("");
          setNote("");
          onClose?.();
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !onClose) return;
        e.preventDefault();
        onClose();
      }}
    >
      <label className="field count-form-value">
        Value
        <input
          type="number"
          step="any"
          aria-label="Value"
          value={value}
          // biome-ignore lint/a11y/noAutofocus: opened from the row's own action
          autoFocus={onClose !== undefined}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label className="field">
        At
        <select
          aria-label="At event"
          value={at}
          onChange={(e) => setAt(e.target.value)}
        >
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {refLabel(story, event(e.id))}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Note
        <input
          type="text"
          aria-label="Note"
          placeholder="Optional"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="actions">
        <button type="submit" className="button" disabled={pending || !ready}>
          Set
        </button>
        {onClose && (
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * What the story leaves unsaid about one record, and what was left unsaid on
 * purpose, with why. A gap is a prompt, not an error (`~/story/gaps.ts`).
 */
export function Gaps({ subject }: { subject: Ref }) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const [marking, setMarking] = useState<string | null>(null);
  const about = (gap: Gap) => gap.ref !== null && sameRef(gap.ref, subject);
  const open = storyGaps(story).filter(about);
  const kept = deliberateGaps(story).filter(({ gap }) => about(gap));
  if (open.length === 0 && kept.length === 0) return null;
  const row = (
    key: string,
    text: string,
    action: { label: string; run: () => void },
    className: string,
  ) =>
    writable ? (
      <ActionRow
        key={key}
        name={text}
        items={() => [action]}
        className={`record-row ${className}`}
      >
        <span className="gap">{text}</span>
      </ActionRow>
    ) : (
      <li key={key} className={`record-row ${className}`}>
        <span className="gap">{text}</span>
      </li>
    );
  return (
    <section className="record-gaps" aria-labelledby="record-gaps">
      <h2 id="record-gaps" className="section-title">
        Gaps
      </h2>
      <ul className="record-rows">
        {open.map((gap) =>
          marking === gap.kind ? (
            <li key={gap.kind}>
              <TextForm
                label={`Why is it fine that ${gap.message.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())}?`}
                placeholder="Why it is fine as it is"
                submit="Keep"
                command={(reason) => ({
                  type: "markGapDeliberate",
                  gap: gap.kind,
                  ref: subject,
                  reason,
                })}
                done={(reason) => `Kept the gap as deliberate: ${reason}`}
                onClose={() => setMarking(null)}
              />
            </li>
          ) : (
            row(
              gap.kind,
              gap.message,
              {
                label: "Leave it on purpose…",
                run: () => setMarking(gap.kind),
              },
              "",
            )
          ),
        )}
        {kept.map(({ gap, reason }) =>
          row(
            gap.kind,
            `Left on purpose: ${reason}`,
            {
              label: "List it as a gap again",
              run: () =>
                void edit(
                  {
                    type: "unmarkGapDeliberate",
                    gap: gap.kind,
                    ref: subject,
                  },
                  "Listed the gap again.",
                ),
            },
            "gap-kept",
          ),
        )}
      </ul>
    </section>
  );
}
