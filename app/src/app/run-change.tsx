/**
 * The line under an agent's turn that says what the turn changed, with Show
 * and Undo (DESIGN.md, Topics). It says nothing when nothing changed.
 */
import { useEffect, useId, useMemo, useState } from "react";
import type { TalkMessage } from "~/talk/records";
import { type TopicView, topicSessionId } from "~/talk/talk";
import type { ShownPart, ShownRecord } from "~/undo/describe";
import { type ComparedText, compareText } from "./compare-text";
import { useServices, useStore } from "./hooks";
import type { RunView, SessionRuns, StayView } from "./undo";
import "./run-change.css";

const NO_RUNS: SessionRuns = { byRequest: new Map(), last: null };

/** The agent run behind each of a topic's messages, by its change ID. */
export function useTopicRuns({ topic, messages, stop }: TopicView) {
  const { undo } = useServices();
  const [runs, setRuns] = useState(NO_RUNS);
  const { session } = topic;
  // A discussion goes on in another session when an earlier build kept the
  // first, or it was on another device. The turns before keep their changes.
  const sessions = [
    ...new Set([
      ...messages.flatMap(({ author }) =>
        author.kind === "model" &&
        author.session?.startsWith(topicSessionId(topic.id))
          ? [author.session]
          : [],
      ),
      ...(session === null ? [] : [session]),
    ]),
  ].join("\n");
  // A turn that ends, or stops, may have written since the last look.
  const turns = `${messages.length} ${stop?.reason ?? ""}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: see `turns`
  useEffect(() => {
    if (sessions === "") return;
    let current = true;
    const asked = sessions.split("\n");
    void Promise.all(asked.map(undo.runsOf)).then((all) => {
      // The turn's Request says why a session can't be read.
      const found = all.map((each) => each.unwrapOr(NO_RUNS));
      if (!current) return;
      const byRequest = new Map(found.flatMap((each) => [...each.byRequest]));
      const last = (session && found[asked.indexOf(session)]?.last) || null;
      setRuns({ byRequest, last });
      for (const change of new Set([...byRequest.values(), last]))
        if (
          change !== null &&
          (change === last || !undo.runs.get().has(change))
        )
          void undo.load(change);
    });
    return () => {
      current = false;
    };
  }, [undo, session, sessions, turns]);
  return {
    last: runs.last,
    of: ({ author }: TalkMessage): string | null =>
      author.kind === "model" && author.requestId !== null
        ? (runs.byRequest.get(author.requestId) ?? null)
        : null,
  };
}

export function RunChange({
  change,
  running,
  label = "What this turn changed",
  said,
}: {
  change: string;
  /** Its conversation has a turn running, which may be adding to it. */
  running: boolean;
  label?: string;
  /** What the line says where the page already shows what changed. */
  said?: (undone: boolean) => string;
}) {
  const { undo } = useServices();
  const view = useStore(undo.runs).get(change);
  const note = useStore(undo.notes).get(change);
  const working = useStore(undo.working);
  const [shown, setShown] = useState(false);
  const id = useId();
  if (!view && note?.kind !== "problem") return null;
  const busy = running || working !== null;
  return (
    <section className="run-change" aria-label={label}>
      {view && (
        <p className="run-change-line">
          <span id={id}>{lineOf(view, said?.(view.undone))}</span>
          <span className="run-change-actions">
            {!said && (
              <button
                type="button"
                className="text-action"
                aria-expanded={shown}
                aria-describedby={id}
                onClick={() => setShown(!shown)}
              >
                {shown ? "Hide" : "Show"}
              </button>
            )}
            {!undo.readOnly && (
              <button
                type="button"
                className="text-action"
                aria-describedby={id}
                // Kept in the tab order, so focus stays on it while it works.
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) void undo.toggle(change);
                }}
              >
                {view.undone ? "Redo" : "Undo"}
              </button>
            )}
          </span>
        </p>
      )}
      <output
        className={
          note?.kind === "problem" ? "run-change-problem" : "run-change-note"
        }
      >
        {working === change ? "Saving…" : note?.text}
      </output>
      {view && view.stays.length > 0 && (
        <ul className="run-change-stays" aria-label="What stayed">
          {view.stays.map((stay) => (
            <Stay key={stay.key} change={change} view={stay} busy={busy} />
          ))}
        </ul>
      )}
      {view && shown && <RecordChanges records={view.shown.records} />}
    </section>
  );
}

/** A change to the whole world can have thousands, and a page can't. */
const RECORDS = 40;

export function RecordChanges({
  records,
}: {
  records: readonly ShownRecord[];
}) {
  const [count, setCount] = useState(RECORDS);
  const left = records.length - count;
  return (
    <>
      <ul className="run-change-records" aria-label="Before and after">
        {records.slice(0, count).map((record) => (
          <RecordChange key={record.key} record={record} />
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          className="text-action"
          onClick={() => setCount(count + RECORDS)}
        >
          Show {Math.min(left, RECORDS)} more of {left}
        </button>
      )}
    </>
  );
}

function lineOf({ shown, undone, stays }: RunView, said?: string): string {
  const line =
    said ??
    (undone
      ? `Undid the changes to ${shown.summary}.`
      : `Changed ${shown.summary}.`);
  if (stays.length === 0) return line;
  const [n, stayed] =
    stays.length === 1 ? ["One part", "it is"] : [stays.length, "they are"];
  return `${line} ${n}${stays.length === 1 ? "" : " parts"} stayed as ${stayed}.`;
}

/** An older text this long is folded, so the line stays a line. */
const LONG = 240;

function Stay({
  change,
  view,
  busy,
}: {
  change: string;
  view: StayView;
  busy: boolean;
}) {
  const { undo } = useServices();
  const [copied, setCopied] = useState<string | null>(null);
  const { shown } = view;
  const { older } = shown;
  const id = useId();
  return (
    <li>
      <p id={id}>
        <span className="run-change-name">{shown.name}</span>
        {shown.label && `, ${shown.label.toLowerCase()}`}: {shown.why}.
      </p>
      {older !== null &&
        (older.length > LONG ? (
          <details className="run-change-older">
            <summary>Older text</summary>
            <p>{older}</p>
          </details>
        ) : (
          <p className="run-change-older">
            {older === "" ? <em>Empty text</em> : older}
          </p>
        ))}
      <p className="run-change-actions">
        {older !== null && older !== "" && (
          <button
            type="button"
            className="text-action"
            aria-describedby={id}
            onClick={() =>
              void copy(older).then((done) =>
                setCopied(
                  done ? "Copied." : "Select the older text to copy it.",
                ),
              )
            }
          >
            Copy
          </button>
        )}
        {view.canPutBack && !undo.readOnly && (
          <button
            type="button"
            className="text-action"
            aria-describedby={id}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) void undo.putBack(change, view);
            }}
          >
            Put back
          </button>
        )}
        <output>{copied}</output>
      </p>
    </li>
  );
}

/** Whether the browser took it: it refuses outside a secure page. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const DID = { added: "Added", removed: "Removed", changed: null } as const;

function RecordChange({ record }: { record: ShownRecord }) {
  const did = DID[record.did];
  return (
    <li>
      <p>
        <span className="run-change-name">{record.name}</span>
        <span className="run-change-kind">
          {record.kind}
          {did && ` · ${did}`}
        </span>
      </p>
      {record.parts.map((part) => (
        <Part key={part.key} part={part} />
      ))}
    </li>
  );
}

function Part({ part: { label, before, after } }: { part: ShownPart }) {
  const compared = useMemo(
    () =>
      before === null || after === null ? null : compareText(before, after),
    [before, after],
  );
  return (
    <div className="run-change-part">
      {label && <p className="run-change-label">{label}</p>}
      {(before !== null || after !== null) && (
        <dl>
          <Side
            name="Before"
            text={before}
            parts={compared?.before}
            mark="del"
          />
          <Side name="After" text={after} parts={compared?.after} mark="ins" />
        </dl>
      )}
    </div>
  );
}

function Side({
  name,
  text,
  parts,
  mark: Mark,
}: {
  name: string;
  text: string | null;
  parts: readonly ComparedText[] | undefined;
  mark: "ins" | "del";
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {text === null ? (
          <em>Not there</em>
        ) : text === "" ? (
          <em>Empty text</em>
        ) : (
          (parts ?? [{ text, changed: false }]).map((part, i) =>
            part.changed ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
              <Mark key={i}>{part.text}</Mark>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
              <span key={i}>{part.text}</span>
            ),
          )
        )}
      </dd>
    </div>
  );
}
