/**
 * The History of one document, and of one paragraph (DESIGN.md, History).
 * Looking changes nothing. What it can do is put an older text back, as an
 * ordinary change (`undo.ts`).
 */
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Ellipsis } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Inline } from "~/content/schema";
import { closeOnEscape } from "~/generate/agent-slip";
import { ContextViewer } from "~/generate/context-viewer";
import { isScratchpadId } from "~/story/scratchpad-id";
import { trashedDocuments } from "~/story/trash";
import {
  type Beginning,
  type Behind,
  behindChange,
  type HistoryRow,
  type HistoryRows,
  isUndone,
  loadBeginning,
  loadBehind,
  loadMoment,
  loadParagraph,
  loadRows,
  type Mark,
  type MomentView,
  type Paragraph,
  type Piece,
  type Request,
  type Source,
  type ViewBlock,
  WHO,
  type Wording,
} from "./document-history";
import { describeStorageError } from "./environment";
import { day, span, time } from "./history-time";
import { useServices, useStore } from "./hooks";
import { linkedName, useDocumentName } from "./names";
import { useReferences } from "./references";
import { historyTab, tabRoute } from "./tab-routes";
import { historyKey } from "./undo";
import "./document-history.css";

export function DocumentHistoryPage({
  documentId,
  block,
}: {
  documentId: string;
  block?: string;
}) {
  return block === undefined ? (
    <WholeHistory documentId={documentId} />
  ) : (
    <ParagraphHistory documentId={documentId} block={block} />
  );
}

// ------------------------------------------------------------------ Shared

/** What the page can do with this document, and what it is called. */
function useSubject(documentId: string) {
  const { bible, workspace } = useServices();
  const state = useStore(bible.state);
  const documents = useStore(workspace.documents);
  const nameOf = useDocumentName();
  const scratchpad = isScratchpadId(documentId);
  const story = state.kind === "ready" ? state.story : null;
  const exists = scratchpad || documents.some(({ id }) => id === documentId);
  const trashed = story !== null && trashedDocuments(story).has(documentId);
  return {
    name: scratchpad ? "World Scratchpad" : nameOf(documentId),
    exists,
    trashed,
    /** No record names it, so its title is its own. */
    loose: story !== null && linkedName(story, documentId) === undefined,
    writable: !workspace.readOnly && exists && !trashed,
  };
}

/** How long changes elsewhere may gather before the page reads them. */
const REFRESH_MS = 400;

/**
 * Counts up when the document may say something else than was read. Unsaved
 * typing is saved once, before the first read, so it is in the history too.
 */
function useFreshness(documentId: string): number | null {
  const { workspace } = useServices();
  const [tick, setTick] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => setTick((n) => (n ?? 0) + 1);
    const session = workspace.readOnly ? null : workspace.session(documentId);
    void Promise.resolve(session?.flush()).then(() => {
      if (current) bump();
    });
    const stop = workspace.documentChanges.subscribe(() => {
      const change = workspace.documentChanges.get();
      if (change?.kind === "saved" && change.document.id !== documentId) return;
      clearTimeout(timer);
      timer = setTimeout(bump, REFRESH_MS);
    });
    return () => {
      current = false;
      clearTimeout(timer);
      stop();
    };
  }, [workspace, documentId]);
  return tick;
}

const PROBLEM = "The history couldn't be read.";

function Problem({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div role="alert">
      <p className="save-problem">{text}</p>
      <button type="button" className="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

/** What the last command on this document came to. */
function CommandNote({ documentId }: { documentId: string }) {
  const { undo } = useServices();
  const key = historyKey(documentId);
  const note = useStore(undo.notes).get(key);
  const working = useStore(undo.working) === key;
  // What was done on an earlier visit is no news on this one.
  useEffect(() => undo.forget(key), [undo, key]);
  return (
    <output
      className={
        note?.kind === "problem" && !working
          ? "history-note save-problem"
          : "history-note"
      }
    >
      {working ? "Saving…" : note?.text}
    </output>
  );
}

function PutBack({
  source,
  label,
  onDone,
}: {
  source: Source;
  label: string;
  onDone?: (change: string) => void;
}) {
  const { undo } = useServices();
  const busy = useStore(undo.working) !== null;
  return (
    <button
      type="button"
      className="text-action"
      aria-label={label}
      // Kept in the tab order, so focus stays on it while it works.
      aria-disabled={busy}
      onClick={async () => {
        if (busy) return;
        const change =
          source.kind === "moment"
            ? await undo.restore(source.moment)
            : await undo.restoreBefore(
                source.document,
                source.block,
                source.change,
              );
        if (change !== null) onDone?.(change);
      }}
    >
      Put back
    </button>
  );
}

/** Undo for something History did, or Redo once it is undone. */
function UndoRestore({
  documentId,
  change,
  tick,
}: {
  documentId: string;
  change: string;
  tick: number;
}) {
  const { undo, bible } = useServices();
  const busy = useStore(undo.working) !== null;
  const [undone, setUndone] = useState<boolean | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` says when to look again
  useEffect(() => {
    let current = true;
    void isUndone(bible.storage, change).then((is) => {
      if (current) setUndone(is);
    });
    return () => {
      current = false;
    };
  }, [bible, change, tick]);
  if (undone === null) return null;
  return (
    <button
      type="button"
      className="text-action"
      aria-disabled={busy}
      onClick={() => {
        if (!busy) void undo.toggleRestore(documentId, change);
      }}
    >
      {undone ? "Redo" : "Undo"}
    </button>
  );
}

/** Copies a text; says so, or asks the writer to where the browser refuses. */
function Copy({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="text-action"
        aria-label={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setSaid("Copied.");
          } catch {
            setSaid("Select the text to copy it.");
          }
        }}
      >
        Copy
      </button>
      <output className="history-said">{said}</output>
    </>
  );
}

/** The request behind a text a model wrote, opened in place. */
function BehindRequest({ behind }: { behind: Behind }) {
  const { behindText } = useServices();
  const references = useReferences();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<
    | { readonly ok: true; readonly request: Request }
    | { readonly ok: false; readonly problem: string }
    | null
  >(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const show = async () => {
    setOpen(true);
    if (found?.ok) return;
    const loaded = await loadBehind(behindText, behind);
    setFound(
      loaded.isOk()
        ? { ok: true, request: loaded.value }
        : { ok: false, problem: loaded.error },
    );
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      <button
        type="button"
        className="text-action"
        ref={button}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : void show())}
      >
        {open ? "Hide the request" : "Request"}
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the request from anywhere in it
        <div
          className="history-request"
          id={id}
          onKeyDown={closeOnEscape(close)}
        >
          {found === null ? (
            <output>Reading the request…</output>
          ) : !found.ok ? (
            <p role="alert">{found.problem}</p>
          ) : found.request.kind === "request" ? (
            <ContextViewer readOnly record={found.request.record} />
          ) : (
            <ContextViewer
              kind="turn"
              title={`Turn ${found.request.turn.run.index}`}
              turn={found.request.turn}
              onOpen={references.open}
              describe={references.describe}
              onClose={close}
            />
          )}
        </div>
      )}
    </>
  );
}

function Conversation({ why: { topic, session } }: { why: HistoryRow["why"] }) {
  const { talk, coAuthor } = useServices();
  const found = useStore(talk.topics).find(
    (each) =>
      each.id === topic || (session !== undefined && each.session === session),
  );
  return found ? (
    <button
      type="button"
      className="text-action"
      onClick={() => coAuthor.show(found.id)}
    >
      Conversation
    </button>
  ) : null;
}

function Pieces({ pieces }: { pieces: readonly Piece[] }) {
  return pieces.map(({ text, did }, i) => {
    const Tag = did === "same" ? "span" : did === "added" ? "ins" : "del";
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
    return <Tag key={i}>{text}</Tag>;
  });
}

function Inlines({ inlines }: { inlines: readonly Inline[] }): ReactNode {
  return inlines.map((inline, i) => {
    if ("children" in inline)
      return (
        // Its address is what matters here; following it isn't.
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
        <span key={i} className="history-link" title={inline.url}>
          <Inlines inlines={inline.children} />
        </span>
      );
    let text: ReactNode = inline.text;
    if (inline.code) text = <code>{text}</code>;
    if (inline.bold) text = <strong>{text}</strong>;
    if (inline.italic) text = <em>{text}</em>;
    if (inline.strikethrough) text = <s>{text}</s>;
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
    return <span key={i}>{text}</span>;
  });
}

// ------------------------------------------------------------------ A document

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | ({ readonly kind: "ready" } & HistoryRows & {
        readonly beginning: Beginning | null;
      });

/** Where recording began, as a row that can be chosen. */
const BEGINNING = "beginning";

function WholeHistory({ documentId }: { documentId: string }) {
  const { bible, history } = useServices();
  const { storage } = bible;
  const subject = useSubject(documentId);
  const { loose } = subject;
  const tick = useFreshness(documentId);
  const [again, setAgain] = useState(0);
  const [pages, setPages] = useState(1);
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [chosen, setChosen] = useState<string | null>(null);
  const [lost, setLost] = useState<HistoryRow | null>(null);
  /** The change a command just made, to show once the list has it. */
  const [awaited, setAwaited] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const active = history?.active ?? "main";

  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks for another try
  useEffect(() => {
    if (tick === null) return;
    let current = true;
    void (async () => {
      const rows: HistoryRow[] = [];
      let next: number | null = null;
      for (let page = 0; page < pages; page++) {
        const read = await loadRows(
          storage,
          documentId,
          loose,
          next === null ? {} : { before: next },
        );
        if (!current) return;
        if (read.isErr()) {
          setState({
            kind: "error",
            message: `${PROBLEM} ${describeStorageError(read.error)}`,
          });
          return;
        }
        rows.push(...read.value.rows);
        next = read.value.next;
        if (next === null) break;
      }
      const beginning =
        next === null
          ? await loadBeginning(storage, documentId, active, rows.at(-1))
          : null;
      if (!current) return;
      setState({
        kind: "ready",
        rows,
        next,
        beginning: beginning?.isOk() ? beginning.value : null,
      });
    })();
    return () => {
      current = false;
    };
  }, [storage, documentId, loose, active, tick, pages, again]);

  const ready = state.kind === "ready" ? state : null;
  const row = ready?.rows.find(({ changes }) => changes.includes(chosen ?? ""));
  // A row can leave the pages that are read while it is shown.
  useEffect(() => {
    if (row) setLost(row);
  }, [row]);
  const at: HistoryRow | Beginning | null =
    chosen === null || ready === null
      ? null
      : chosen === BEGINNING
        ? ready.beginning
        : (row ?? (lost?.changes.includes(chosen) ? lost : null));

  // Focus goes with the text where it takes the list's place, and when the
  // button that was pressed is gone.
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current || at === null) return;
    moveFocus.current = false;
    heading.current?.scrollIntoView?.({ block: "nearest" });
    const { activeElement } = document;
    if (
      activeElement === null ||
      activeElement === document.body ||
      (list.current && getComputedStyle(list.current).display === "none")
    )
      heading.current?.focus();
  });
  // Beside the list there is room for a text, so the newest is there already.
  // Where they take turns the list comes first.
  const newest = ready?.rows[0]?.key;
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current || newest === undefined) return;
    opened.current = true;
    const body = list.current?.parentElement;
    if (body && getComputedStyle(body).display === "grid")
      setChosen((before) => before ?? newest);
  }, [newest]);
  const choose = (key: string) => {
    moveFocus.current = true;
    setAwaited(null);
    setChosen(key);
  };
  const arrived =
    awaited !== null &&
    (ready?.rows.some(({ changes }) => changes.includes(awaited)) ?? false);
  useEffect(() => {
    if (!arrived) return;
    moveFocus.current = true;
    setChosen(awaited);
    setAwaited(null);
  }, [arrived, awaited]);
  const back = () => {
    const key = chosen;
    setChosen(null);
    setAwaited(null);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector<HTMLButtonElement>(
          `[data-change="${CSS.escape(key ?? "")}"]`,
        )
        ?.focus(),
    );
  };

  const name =
    subject.name ??
    (ready && !subject.exists ? "a deleted document" : undefined);
  return (
    <article
      className="page-sheet page-sheet-wide history-sheet"
      aria-labelledby={titleId}
    >
      <header className="page-head history-head">
        <h1 className="page-title" id={titleId}>
          History{name !== undefined && ` of ${name || "Untitled"}`}
        </h1>
        <p className="page-meta history-lede">
          {subject.trashed
            ? "This is in Trash. Restore it there before you put an older text back."
            : ready && !subject.exists
              ? "This was deleted. Its older texts can still be read and copied."
              : "Choose a change to read the text as it was then."}{" "}
          {subject.trashed || (ready && !subject.exists) ? (
            <Link to="/trash" className="ref">
              Open Trash
            </Link>
          ) : (
            <Link {...tabRoute(documentId)} className="ref">
              Open the text
            </Link>
          )}
        </p>
        <CommandNote documentId={documentId} />
      </header>
      {state.kind === "loading" && <output>Reading the history…</output>}
      {state.kind === "error" && (
        <Problem text={state.message} retry={() => setAgain(again + 1)} />
      )}
      {ready && ready.rows.length === 0 && ready.beginning === null && (
        <p className="empty">
          Nothing has been recorded about this document yet.
        </p>
      )}
      {ready && (ready.rows.length > 0 || ready.beginning !== null) && (
        <div className="history-body" data-chosen={at !== null || undefined}>
          <div className="history-list" ref={list}>
            <Rows
              rows={ready.rows}
              beginning={ready.beginning}
              chosen={at === null ? null : (row?.key ?? chosen)}
              onChoose={choose}
            />
            {ready.next !== null && (
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => setPages(pages + 1)}
              >
                Show older changes
              </button>
            )}
          </div>
          {at === null ? (
            <p className="history-none">
              The text of a change shows here, with what it did marked.
            </p>
          ) : (
            <Moment
              key={chosen}
              documentId={documentId}
              at={at}
              undid={
                "why" in at
                  ? ready.rows.find(({ changes }) =>
                      changes.includes(at.why.undoes ?? ""),
                    )
                  : undefined
              }
              tick={tick ?? 0}
              subject={subject}
              heading={heading}
              onBack={back}
              onChange={setAwaited}
            />
          )}
        </div>
      )}
    </article>
  );
}

function Rows({
  rows,
  beginning,
  chosen,
  onChoose,
}: {
  rows: readonly HistoryRow[];
  beginning: Beginning | null;
  chosen: string | null;
  onChoose: (key: string) => void;
}) {
  const id = useId();
  const days: { name: string; rows: HistoryRow[] }[] = [];
  for (const row of rows) {
    const name = day(row.endedAt);
    const last = days.at(-1);
    if (last?.name === name) last.rows.push(row);
    else days.push({ name, rows: [row] });
  }
  return (
    <>
      {days.map((each, i) => (
        // Clocks jump, so a day can come twice.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <section key={i} aria-labelledby={`${id}-${i}`}>
          <h2 className="history-day" id={`${id}-${i}`}>
            {each.name}
          </h2>
          <ol className="history-rows">
            {each.rows.map((row) => (
              <li key={row.key}>
                <button
                  type="button"
                  className="history-row"
                  data-change={row.key}
                  aria-current={row.key === chosen || undefined}
                  onClick={() => onChoose(row.key)}
                >
                  <span className="history-row-title">{row.title}</span>
                  <span className="history-row-who">
                    {WHO[row.who]} · <When row={row} />
                  </span>
                  {row.detail && (
                    <span className="history-row-detail">{row.detail}</span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {beginning && (
        <section aria-label="Before that">
          <ol className="history-rows">
            <li>
              <button
                type="button"
                className="history-row"
                data-change={BEGINNING}
                aria-current={chosen === BEGINNING || undefined}
                onClick={() => onChoose(BEGINNING)}
              >
                <span className="history-row-title">When recording began</span>
                <span className="history-row-who">
                  {day(beginning.at)}, {time(beginning.at)}
                </span>
                <span className="history-row-detail">
                  Earlier changes weren't recorded.
                </span>
              </button>
            </li>
          </ol>
        </section>
      )}
    </>
  );
}

function When({ row: { startedAt, endedAt } }: { row: HistoryRow }) {
  return span(startedAt, endedAt);
}

const MARKS: Readonly<Record<Mark, string | null>> = {
  same: null,
  added: "Added",
  removed: "Removed",
  changed: "Changed",
  format: "Formatting changed",
  moved: "Moved",
  accepted: "Accepted from AI text",
};

function Moment({
  documentId,
  at,
  undid,
  tick,
  subject,
  heading,
  onBack,
  onChange,
}: {
  documentId: string;
  at: HistoryRow | Beginning;
  /** The row it took back, when that is on the page. */
  undid: HistoryRow | undefined;
  tick: number;
  subject: ReturnType<typeof useSubject>;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onChange: (change: string) => void;
}) {
  const { bible, undo } = useServices();
  const { storage } = bible;
  const busy = useStore(undo.working) !== null;
  const { loose } = subject;
  const row = "changes" in at ? at : null;
  const [view, setView] = useState<
    | { readonly ok: true; readonly view: MomentView }
    | { readonly ok: false; readonly problem: string }
    | null
  >(null);
  const [again, setAgain] = useState(0);
  const titleId = useId();
  const latest = useRef(at);
  latest.current = at;
  const { device, seq } = at.entry;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the entry says which text it is; `tick` and `again` ask to look again
  useEffect(() => {
    let current = true;
    void loadMoment(storage, documentId, latest.current, loose).then((read) => {
      if (!current) return;
      setView(
        read.isOk()
          ? { ok: true, view: read.value }
          : {
              ok: false,
              problem: `This text couldn't be read. ${describeStorageError(read.error)}`,
            },
      );
    });
    return () => {
      current = false;
    };
  }, [storage, documentId, device, seq, loose, tick, again]);
  const behind = row && behindChange({ ...row, id: row.key });
  const shown = view?.ok ? view.view : null;
  return (
    <section className="history-moment" aria-labelledby={titleId}>
      <button
        type="button"
        className="button button-ghost button-small history-back"
        onClick={onBack}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        All changes
      </button>
      <h2
        id={titleId}
        ref={heading}
        tabIndex={-1}
        className="history-moment-title"
      >
        {row ? row.title : "When recording began"}
      </h2>
      <p className="history-moment-when">
        {row && `${WHO[row.who]} · `}
        {day(row?.endedAt ?? (at as Beginning).at)},{" "}
        {row ? <When row={row} /> : time((at as Beginning).at)}
        {row?.detail && ` · ${row.detail}`}
      </p>
      {undid && (
        <p className="history-moment-when">
          The change was “{undid.title}”, {WHO[undid.who]}, {day(undid.endedAt)}{" "}
          <When row={undid} />.
        </p>
      )}
      <div className="history-actions">
        {shown?.now === "differs" && subject.writable && (
          <button
            type="button"
            className="button button-primary"
            aria-disabled={busy}
            onClick={async () => {
              if (busy) return;
              const change = await undo.restore(shown.moment);
              if (change !== null) onChange(change);
            }}
          >
            Restore this text
          </button>
        )}
        {shown?.now === "same" && <span>The document says this now.</span>}
        {row?.undoable && subject.writable && (
          <UndoRestore documentId={documentId} change={row.key} tick={tick} />
        )}
        {shown && <NextChange blocks={shown.blocks} />}
        {shown && !subject.writable && shown.blocks.length > 0 && (
          <Copy
            label="Copy this text"
            text={shown.blocks
              .filter(({ mark }) => mark !== "removed")
              .map(({ text }) => text)
              .join("\n\n")}
          />
        )}
        {behind && <BehindRequest key={row?.key} behind={behind} />}
        {row && <Conversation why={row.why} />}
      </div>
      {view === null && <output>Reading the text…</output>}
      {view?.ok === false && (
        <Problem text={view.problem} retry={() => setAgain(again + 1)} />
      )}
      {shown && (
        <Text
          view={shown}
          documentId={documentId}
          writable={subject.writable}
          onChange={onChange}
        />
      )}
    </section>
  );
}

/** Goes from one marked paragraph to the next, however long the text is. */
function NextChange({ blocks }: { blocks: readonly ViewBlock[] }) {
  const last = useRef(-1);
  const marked = blocks.filter(({ mark }) => mark !== "same");
  if (marked.length === 0) return null;
  return (
    <button
      type="button"
      className="text-action"
      onClick={(event) => {
        const found = event.currentTarget
          .closest(".history-moment")
          ?.querySelectorAll<HTMLElement>("[data-mark]");
        if (!found?.length) return;
        last.current = (last.current + 1) % found.length;
        found[last.current]?.scrollIntoView?.({ block: "center" });
        found[last.current]?.focus({ preventScroll: true });
      }}
    >
      {marked.length === 1
        ? "Go to the change"
        : `Go to the next of ${marked.length} changes`}
    </button>
  );
}

function Text({
  view,
  documentId,
  writable,
  onChange,
}: {
  view: MomentView;
  documentId: string;
  writable: boolean;
  onChange: (change: string) => void;
}) {
  return (
    <div className="history-text">
      {view.title && <p className="history-text-title">{view.title}</p>}
      {view.blocks.length === 0 && <p className="empty">The text was empty.</p>}
      {view.blocks.map((block, i) => (
        <Block
          key={block.id}
          block={block}
          // The label stands once above AI text, not above each paragraph.
          startsAi={block.ai && !view.blocks[i - 1]?.ai}
          documentId={documentId}
          writable={writable}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

const LEVELS: Readonly<Record<string, number>> = { h1: 3, h2: 4, h3: 5 };

function Block({
  block,
  startsAi,
  documentId,
  writable,
  onChange,
}: {
  block: ViewBlock;
  startsAi: boolean;
  documentId: string;
  writable: boolean;
  onChange: (change: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { text, mark, type, source } = block;
  const label = MARKS[mark];
  const level = LEVELS[type];
  const Did = mark === "added" ? "ins" : mark === "removed" ? "del" : "span";
  const start = text.trim().split(/\s+/).slice(0, 5).join(" ") || "empty";
  return (
    <div
      className="history-block"
      data-mark={mark === "same" ? undefined : mark}
      data-ai={block.ai || undefined}
      tabIndex={mark === "same" ? undefined : -1}
    >
      {startsAi && <p className="history-label">AI text, not accepted</p>}
      {label && <p className="history-label">{label}</p>}
      <div className="history-line">
        {type === "hr" ? (
          <hr />
        ) : (
          <div
            className="history-prose"
            data-type={type}
            data-list={block.list ?? undefined}
            style={
              block.indent > 0
                ? { marginInlineStart: `${block.indent * 1.4}em` }
                : undefined
            }
            {...(level === undefined
              ? {}
              : { role: "heading", "aria-level": level })}
          >
            {mark === "changed" ? (
              <Pieces pieces={block.pieces} />
            ) : text === "" ? (
              <span className="history-empty">Empty paragraph</span>
            ) : (
              <Did>
                <Inlines inlines={block.inlines} />
              </Did>
            )}
          </div>
        )}
        <button
          type="button"
          className="icon-button history-more"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={`More for the paragraph “${start}”`}
          title="More"
          onClick={() => setOpen(!open)}
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="history-actions" id={id}>
          {source && writable ? (
            <PutBack
              source={source}
              label={
                mark === "removed"
                  ? "Put back this removed paragraph"
                  : "Put back this paragraph as it was"
              }
              onDone={onChange}
            />
          ) : (
            writable && (
              <span>
                {mark === "removed"
                  ? "It is in the document now."
                  : "The document says this now."}
              </span>
            )
          )}
          <Link {...tabRoute(historyTab(documentId, block.id))} className="ref">
            Earlier wordings
          </Link>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ A paragraph

function ParagraphHistory({
  documentId,
  block,
}: {
  documentId: string;
  block: string;
}) {
  const { bible } = useServices();
  const { storage } = bible;
  const subject = useSubject(documentId);
  const tick = useFreshness(documentId);
  const [pages, setPages] = useState(1);
  const [again, setAgain] = useState(0);
  const [read, setRead] = useState<
    | { readonly ok: true; readonly paragraph: Paragraph }
    | { readonly ok: false; readonly problem: string }
    | null
  >(null);
  const titleId = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` asks for another try
  useEffect(() => {
    if (tick === null) return;
    let current = true;
    void loadParagraph(storage, documentId, block, pages).then((found) => {
      if (!current) return;
      setRead(
        found.isOk()
          ? { ok: true, paragraph: found.value }
          : {
              ok: false,
              problem: `${PROBLEM} ${describeStorageError(found.error)}`,
            },
      );
    });
    return () => {
      current = false;
    };
  }, [storage, documentId, block, tick, pages, again]);
  const paragraph = read?.ok ? read.paragraph : null;
  return (
    <article
      className="page-sheet page-sheet-wide history-sheet"
      aria-labelledby={titleId}
    >
      <header className="page-head history-head">
        <h1 className="page-title" id={titleId}>
          Paragraph history
        </h1>
        <p className="page-meta history-lede">
          What one paragraph
          {subject.name !== undefined && ` of ${subject.name || "Untitled"}`}{" "}
          has said, newest first.{" "}
          <Link {...tabRoute(historyTab(documentId))} className="ref">
            The whole document
          </Link>
        </p>
        <CommandNote documentId={documentId} />
      </header>
      {read === null && <output>Reading the history…</output>}
      {read?.ok === false && (
        <Problem text={read.problem} retry={() => setAgain(again + 1)} />
      )}
      {paragraph && (
        <div className="history-wordings">
          {paragraph.text === null && (
            <p>This paragraph isn't in the document now.</p>
          )}
          {paragraph.wordings.length === 0 && paragraph.earliest === null && (
            <p className="empty">
              {paragraph.text === null
                ? "Nothing is recorded about this paragraph."
                : "This paragraph hasn't changed since recording began."}
            </p>
          )}
          <ol>
            {paragraph.wordings.map((wording) => (
              <li key={wording.key}>
                <WordingView
                  wording={wording}
                  documentId={documentId}
                  writable={subject.writable}
                  tick={tick ?? 0}
                />
              </li>
            ))}
            {paragraph.earliest && (
              <li>
                <p className="history-wording-title">
                  {paragraph.wordings.length === 0
                    ? "As this version began"
                    : "Before that, as this version's history began"}
                  {paragraph.earliest.behind && (
                    <span className="history-row-who">AI wording</span>
                  )}
                </p>
                <p className="history-prose">
                  {paragraph.earliest.text || (
                    <span className="history-empty">Empty paragraph</span>
                  )}
                </p>
                <div className="history-actions">
                  {paragraph.earliest.source && subject.writable && (
                    <PutBack
                      source={paragraph.earliest.source}
                      label="Put back the wording it began with"
                    />
                  )}
                  <Copy
                    label="Copy the wording it began with"
                    text={paragraph.earliest.text}
                  />
                  {paragraph.earliest.behind && (
                    <BehindRequest behind={paragraph.earliest.behind} />
                  )}
                </div>
              </li>
            )}
          </ol>
          {paragraph.more !== null && (
            <button
              type="button"
              className="button button-ghost button-small"
              onClick={() => setPages(pages + 1)}
            >
              Show earlier wordings
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function WordingView({
  wording,
  documentId,
  writable,
  tick,
}: {
  wording: Wording;
  documentId: string;
  writable: boolean;
  tick: number;
}) {
  const { title, who, at, text, pieces, mark, source, behind } = wording;
  const when = `${day(at)}, ${time(at)}`;
  return (
    <>
      <p className="history-wording-title">
        {title}
        <span className="history-row-who">
          {WHO[who]} · {when}
          {mark === "format" && " · Same words, formatted differently"}
          {behind && who !== "generation" && who !== "agent" && " · AI wording"}
        </span>
      </p>
      <p className="history-prose">
        {text === "" ? (
          <span className="history-empty">Empty paragraph</span>
        ) : (
          <Pieces pieces={pieces} />
        )}
      </p>
      <div className="history-actions">
        {source && writable && (
          <PutBack source={source} label={`Put back the wording of ${when}`} />
        )}
        {text && <Copy label={`Copy the wording of ${when}`} text={text} />}
        {wording.undoable && writable && (
          <UndoRestore
            documentId={documentId}
            change={wording.change}
            tick={tick}
          />
        )}
        {behind && <BehindRequest behind={behind} />}
      </div>
    </>
  );
}
