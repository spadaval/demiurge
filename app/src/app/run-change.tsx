/**
 * What an agent's turn changed, under the turn: how many things, See changes
 * and Undo, and each thing by name (DESIGN.md, Co-author). Nothing is there
 * when nothing changed.
 */
import { ChevronDown, Trash2 } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { storyNumbers } from "~/story/scene-numbers";
import type { Story } from "~/story/story";
import type { TalkMessage } from "~/talk/records";
import { type TopicView, topicSessionId } from "~/talk/talk";
import type { ShownPart, ShownRecord, ShownThing } from "~/undo/describe";
import { tabOfThing, useStoryNow } from "./co-author-parts";
import { type ComparedText, compareText } from "./compare-text";
import { useServices, useStore } from "./hooks";
import type { RunView, SessionRuns, StayView } from "./undo";
import { TabIcon } from "./view-icons";
import "./run-change.css";

const NO_RUNS: SessionRuns = {
  byRequest: new Map(),
  last: null,
  calls: new Map(),
};

/**
 * The agent run behind each of a topic's messages, by its change ID. Only
 * what the runs of the messages `shown` changed is read.
 */
export function useTopicRuns(
  { topic, messages, stop }: TopicView,
  shown: readonly TalkMessage[],
  isRunning: boolean,
) {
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
  // A turn that ends, or stops, may have written since the last look. One
  // tried again can stop as it did before, with nothing else to tell it by.
  const turns = `${messages.length} ${stop?.reason ?? ""} ${isRunning}`;
  // Asked for once each: those of earlier messages, as they are shown.
  const wanted = shown
    .flatMap(({ author }) =>
      author.kind === "model" && author.requestId !== null
        ? [author.requestId]
        : [],
    )
    .join("\n");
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
      const calls = new Map(found.flatMap((each) => [...each.calls]));
      setRuns({ byRequest, last, calls });
      // It may have gone on since it was read.
      if (last !== null) void undo.load(last);
    });
    return () => {
      current = false;
    };
  }, [undo, session, sessions, turns]);
  useEffect(() => {
    for (const request of wanted.split("\n")) {
      const change = runs.byRequest.get(request);
      if (change && change !== runs.last && !undo.runs.get().has(change))
        void undo.load(change);
    }
  }, [undo, runs, wanted]);
  return {
    last: runs.last,
    calls: runs.calls,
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
  const story = useStoryNow();
  const [shown, setShown] = useState(false);
  const head = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (shown) bringUp(head.current);
  }, [shown]);
  const id = useId();
  if (!view && note?.kind !== "problem") return null;
  const busy = running || working !== null;
  // The count and the list say what the line would, while all of it holds.
  const isSaid = said !== undefined || (view?.stays.length ?? 0) > 0;
  const things = view?.shown.things ?? [];
  return (
    <section className="run-change" aria-label={label}>
      {view && (
        <p className="run-change-head" ref={head}>
          {!said && (
            <span className="run-change-count">
              {things.length} {things.length === 1 ? "change" : "changes"}
              {view.undone && ", undone"}
            </span>
          )}
          <span
            id={id}
            className={isSaid ? "run-change-line" : "visually-hidden"}
          >
            {lineOf(view, said?.(view.undone))}
          </span>
          <span className="run-change-actions">
            {!said && (
              <button
                type="button"
                className="text-action"
                aria-expanded={shown}
                aria-describedby={id}
                onClick={(event) => {
                  // Out of a message box, whose keyboard would cover them.
                  event.currentTarget.focus({ preventScroll: true });
                  setShown(!shown);
                }}
              >
                {shown ? "Hide changes" : "See changes"}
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
      {view && !said && !view.undone && !shown && (
        <Things things={things} story={story} />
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
      {view && shown && (
        <RecordChanges records={view.shown.records} story={story} />
      )}
    </section>
  );
}

/** What scrolls around `element`, if anything does. */
function scrollerOf(element: Element): HTMLElement | null {
  for (let at = element.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

/** Room for the first record under the head, or it counts as out of sight. */
const FIRST_RECORD = 160;
/** Room over the head, so the focus on Hide changes is drawn whole. */
const FOCUS_ROOM = 4;

/**
 * Puts the head of what was opened, with its Hide and Undo, at the top of
 * what is in view, unless the first of the changes is in view with it.
 */
function bringUp(head: HTMLElement | null) {
  const box = head && scrollerOf(head);
  if (!box) return;
  const [at, view] = [
    head.getBoundingClientRect(),
    box.getBoundingClientRect(),
  ];
  const top = view.top + FOCUS_ROOM;
  if (at.top < top || at.bottom + FIRST_RECORD > view.bottom)
    // A fractional line height can put the target between pixels. Rounding
    // up would scroll the top of the focus ring out of view.
    box.scrollTop = Math.floor(box.scrollTop + at.top - top);
}

/** A thing as the page calls it: a scene with its number. */
const numbered = (
  story: Story | null,
  opens: ShownThing["opens"],
  name: string,
) => {
  const number =
    story && opens?.kind === "scene"
      ? storyNumbers(story).scenes.get(opens.id)
      : undefined;
  return number === undefined ? name : `${number} ${name}`;
};

/** Things listed before the rest are asked for. */
const THINGS = 6;
const DID_IT = {
  added: "New",
  changed: "Changed",
  removed: "Removed",
  restored: "Brought back",
} as const;

/** Everything the turn touched, by name. Pressing one opens its page. */
function Things({
  things,
  story,
}: {
  things: readonly ShownThing[];
  story: Story | null;
}) {
  const { workspace } = useServices();
  const [all, setAll] = useState(false);
  // One more is no longer than the line that would offer it.
  const shown =
    all || things.length <= THINGS + 1 ? things : things.slice(0, THINGS);
  return (
    <ul className="changed-things" aria-label="What it changed">
      {shown.map(({ key, name: own, kind, did, opens }) => {
        const name = numbered(story, opens, own);
        const tab = opens && tabOfThing(story, opens);
        const inside = (
          <>
            {tab ? (
              <TabIcon tab={tab} />
            ) : (
              <Trash2 size={16} aria-hidden="true" />
            )}
            <span className="changed-name">{name}</span>
            <span className="changed-did">{DID_IT[did]}</span>
          </>
        );
        return (
          <li key={key} data-did={did}>
            {tab ? (
              <button
                type="button"
                title={`Open ${name} (${kind.toLowerCase()})`}
                onClick={() => workspace.commands.showTab(tab)}
              >
                {inside}
              </button>
            ) : (
              <span title={kind}>{inside}</span>
            )}
          </li>
        );
      })}
      {shown.length < things.length && (
        <li>
          <button
            type="button"
            className="changed-more"
            onClick={() => setAll(true)}
          >
            <ChevronDown size={16} aria-hidden="true" />
            Show {things.length - shown.length} more
          </button>
        </li>
      )}
    </ul>
  );
}

/** A change to the whole world can have thousands, and a page can't. */
const RECORDS = 40;

export function RecordChanges({
  records,
  story = null,
}: {
  records: readonly ShownRecord[];
  /** The world they are in, which numbers its scenes; null for another. */
  story?: Story | null;
}) {
  const [count, setCount] = useState(RECORDS);
  const left = records.length - count;
  return (
    <>
      <ul className="run-change-records" aria-label="Before and after">
        {records.slice(0, count).map((record) => (
          <RecordChange key={record.key} record={record} story={story} />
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

function RecordChange({
  record,
  story,
}: {
  record: ShownRecord;
  story: Story | null;
}) {
  const did = DID[record.did];
  return (
    <li>
      <p>
        <span className="run-change-name">
          {numbered(story, record.opens, record.name)}
        </span>
        <span className="run-change-kind">
          {record.kind}
          {did && ` · ${did}`}
        </span>
      </p>
      {record.parts.map((part) => (
        <Part key={part.key} part={part} did={record.did} />
      ))}
    </li>
  );
}

function Part({
  part: { label, before, after },
  did,
}: {
  part: ShownPart;
  did: ShownRecord["did"];
}) {
  const compared = useMemo(
    () =>
      before === null || after === null ? null : compareText(before, after),
    [before, after],
  );
  // What had nothing before, or has nothing after, is one text and not two.
  // A record that was added or removed says so itself.
  const only =
    did !== "changed" || (before === null) === (after === null)
      ? null
      : before === null
        ? "Added"
        : "Removed";
  return (
    <div className="run-change-part">
      {(label || only) && (
        <p className="run-change-label">
          {[label, only].filter(Boolean).join(" · ")}
        </p>
      )}
      {(before !== null || after !== null) && (
        <dl>
          {before !== null && (
            <Side
              name="Before"
              text={before}
              parts={compared?.before}
              mark="del"
            />
          )}
          {after !== null && (
            <Side
              name="After"
              text={after}
              parts={compared?.after}
              mark="ins"
            />
          )}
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
  text: string;
  parts: readonly ComparedText[] | undefined;
  mark: "ins" | "del";
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {text === "" ? (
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
