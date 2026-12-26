/**
 * Edits made straight on the World's pages: the forms they open, writing kept
 * in place, and the report of what the last one did. Every one runs a story
 * command through `BibleEdits.edit` (`./bible-edit.tsx`).
 */

import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { err, ok } from "neverthrow";
import { type ComponentType, useEffect, useId, useRef, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { deliberateGaps, type Gap, storyGaps } from "~/story/gaps";
import { formatRef, parseRef } from "~/story/refs";
import type { ProseNotRead } from "~/story/stored-prose";
import type { Count, Ref, Story } from "~/story/story";
import type { EditWarnings, SuspectData } from "~/story/tools";
import { refLabel } from "~/story/touches";
import { activeStory } from "~/story/trash";
import { useBibleEdits } from "./bible-edit";
import { focusOnOpen } from "./focus-keeper";
import { type OpenForm, useFormDraft, useForms } from "./form-drafts";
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
import { gapWords } from "./story-words";
import type { PartFrame } from "./tool-panel";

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
            <RecordRef subject={{ kind: "scene", id: n.scene }} />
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
  form,
  name = label,
  initial = "",
}: {
  label: string;
  placeholder: string;
  submit: string;
  command: (text: string) => StoryCommand;
  done: (text: string) => string;
  form: OpenForm;
  /** What Home calls it while it is unfinished. */
  name?: string;
  /** What the field starts with: the text an edit rewrites. */
  initial?: string;
}) {
  const { pending, edit } = useBibleEdits();
  const [text, setText] = useFormDraft(form, initial, {
    name,
    text: (typed) => typed,
    dirty: (typed) => typed !== initial,
  });
  const [saving, setSaving] = useState(false);
  const trimmed = text.trim();
  return (
    <form
      className="edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed === "" || pending) return;
        setSaving(true);
        void edit(command(trimmed), done(trimmed)).then((saved) => {
          setSaving(false);
          if (saved) form.close();
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        form.close();
      }}
    >
      <input
        type="text"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        ref={focusOnOpen}
        // What is typed now would go with the form once it saves.
        readOnly={saving}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        type="submit"
        className="button button-primary"
        disabled={pending || trimmed === ""}
      >
        {submit}
      </button>
      <button
        type="button"
        className="button button-ghost"
        onClick={form.close}
      >
        Cancel
      </button>
    </form>
  );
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
  needed = false,
  title = false,
  there,
}: {
  subject: Ref;
  field: string;
  label: string;
  placeholder: string;
  value: string;
  command: (text: string) => StoryCommand;
  className?: string;
  /** It is never empty: clearing it keeps what it was. */
  needed?: boolean;
  /** It is the page's title: one line, and needed. */
  title?: boolean;
  /** Whether what it is written on is still there, where `command` would
   * bring it back. */
  there?: (story: Story) => boolean;
}) {
  const { bible, records } = useServices();
  const { writable, write } = useBibleEdits();
  const { story } = useInspector();
  const id = useId();
  const draft = records.of(subject, field, label);
  const state = useStore(draft.state);
  const save = () => {
    const now = draft.state.get();
    // While one saves, the stored value is about to change under this one.
    if (!now.saving && now.text === value) return draft.discard();
    if ((needed || title) && now.text?.trim() === "") return draft.discard();
    void records.save(subject, field, async (text) => {
      const world = bible.state.get();
      if (there && world.kind === "ready" && !there(activeStory(world.story)))
        return err("What it was about is gone.");
      const problem = await write(command(text), () =>
        draft.state.get().text?.trim() === text
          ? `Saved ${label.toLowerCase()} of ${quoted(story, subject)}.`
          : null,
      );
      if (problem !== null) return err(problem);
      // The page shows the stored text again, so it must be the new one.
      await bible.refresh();
      return ok(true);
    });
  };
  const latest = useRef({ save, show: () => records.show(subject, field) });
  latest.current.save = save;
  // Following a link takes the field away before it can lose focus.
  useEffect(() => {
    const hide = latest.current.show();
    return () => {
      hide();
      latest.current.save();
    };
  }, []);
  if (!writable)
    return title ? (
      <h1 className="page-title sheet-title">{refLabel(story, subject)}</h1>
    ) : value.trim() === "" ? null : (
      <p className={`record-text ${className}`}>{value}</p>
    );
  return (
    <>
      <textarea
        className={
          title
            ? "page-title sheet-title article-title"
            : `bare-field record-text ${className}`
        }
        rows={1}
        aria-label={label}
        aria-describedby={state.problem ? id : undefined}
        placeholder={placeholder}
        value={state.text ?? value}
        onChange={(e) =>
          draft.type(
            title ? e.target.value.replace(/\s*\n\s*/g, " ") : e.target.value,
          )
        }
        onBlur={save}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && (title || !e.shiftKey)) {
            e.preventDefault();
            e.currentTarget.blur();
          }
          // With nothing to put back, Escape is for what is around the field.
          if (e.key === "Escape" && state.text !== null) {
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
 * Words written in a record's own fields that no field shows any more, until
 * they are settled: the record has gone, or what in it they were about.
 */
export function UnfinishedTexts({
  subject,
  shown,
}: {
  subject: Ref;
  /** The fields that are on the page, and keep their own words. */
  shown?: ReadonlySet<string>;
}) {
  const { records } = useServices();
  useStore(records.pending);
  const left = records
    .unfinished(subject)
    .filter(({ field }) => !shown?.has(field));
  if (left.length === 0) return null;
  return (
    <div className="page-sheet unfinished-summary">
      {left.map(({ field, label, draft }) => (
        <div key={field}>
          <p className="page-meta">
            {label}, not saved. Copy what you want to keep.
          </p>
          <p className="record-text">{draft.state.get().text}</p>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={draft.discard}
          >
            Discard
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * A quantity's value at an event: a value already there is replaced, keeping
 * its note unless a new one is written.
 */
export function CountValueForm({
  count: c,
  form,
  opened = false,
}: {
  count: Count;
  form: OpenForm;
  /** Opened from a row, and so to be closed again. */
  opened?: boolean;
}) {
  const { story, contradictions } = useInspector();
  const { pending, edit } = useBibleEdits();
  const { placed, unplaced } = eventRows(story, contradictions);
  const events = [...placed, ...unplaced].map((r) => r.event);
  const name = quoted(story, { kind: "count", id: c.id });
  const [typed, setTyped] = useFormDraft(
    form,
    { value: "", at: c.values.at(-1)?.at ?? events[0]?.id ?? "", note: "" },
    {
      name: `Value of ${name}`,
      text: ({ value, note }) => [value, note].filter(Boolean).join(", "),
      dirty: ({ value, note }) => value !== "" || note !== "",
    },
  );
  const { value, at, note } = typed;
  if (events.length === 0)
    return <p className="empty">Add an event to set a value at.</p>;
  const number = value.trim() === "" ? Number.NaN : Number(value);
  const ready = Number.isFinite(number) && events.some((e) => e.id === at);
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
          if (saved) form.close();
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !opened) return;
        e.preventDefault();
        form.close();
      }}
    >
      <label className="field count-form-value">
        Value
        <input
          type="number"
          step="any"
          aria-label="Value"
          value={value}
          ref={opened ? focusOnOpen : null}
          onChange={(e) => setTyped({ ...typed, value: e.target.value })}
        />
      </label>
      <label className="field">
        At
        <select
          aria-label="At event"
          value={at}
          onChange={(e) => setTyped({ ...typed, at: e.target.value })}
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
          onChange={(e) => setTyped({ ...typed, note: e.target.value })}
        />
      </label>
      <div className="actions">
        <button type="submit" className="button" disabled={pending || !ready}>
          Set
        </button>
        {opened && (
          <button
            type="button"
            className="button button-ghost"
            onClick={form.close}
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
export function Gaps({
  subject,
  frame: Frame = GapsOfPage,
}: {
  subject: Ref;
  frame?: ComponentType<PartFrame>;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const forms = useForms(`gaps:${formatRef(subject)}`);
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
    <Frame title="Gaps">
      <ul className="record-rows record-gaps">
        {open.map((gap) => {
          const form = forms.open(gap.kind);
          return form ? (
            <li key={gap.kind}>
              <TextForm
                label={`${gapWords(gap)} Why is that fine?`}
                placeholder="Why it is fine as it is"
                submit="Keep"
                command={(reason) => ({
                  type: "markGapDeliberate",
                  gap: gap.kind,
                  ref: subject,
                  reason,
                })}
                done={(reason) => `Left on purpose: ${reason}`}
                form={form}
              />
            </li>
          ) : (
            row(
              gap.kind,
              gapWords(gap),
              {
                label: "Leave it on purpose…",
                run: () => forms.show(gap.kind),
              },
              "",
            )
          );
        })}
        {kept.map(({ gap, reason }) =>
          row(
            gap.kind,
            `Left on purpose: ${reason}`,
            {
              label: "List it again",
              run: () =>
                void edit(
                  {
                    type: "unmarkGapDeliberate",
                    gap: gap.kind,
                    ref: subject,
                  },
                  "Listed again.",
                ),
            },
            "gap-kept",
          ),
        )}
      </ul>
    </Frame>
  );
}

function GapsOfPage({ title, children }: PartFrame) {
  return (
    <section aria-labelledby="record-gaps">
      <h2 id="record-gaps" className="section-title">
        {title}
      </h2>
      {children}
    </section>
  );
}
