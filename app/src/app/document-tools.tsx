import { BookMarked, ClipboardCheck, ListTree, PenLine, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { alternativeSlot } from "./alternative-work";
import { beatSlot } from "./beat-work";
import { Bookkeeping } from "./bookkeeping";
import { HistoryLinks } from "./history-links";
import { useServices, useStore } from "./hooks";
import { OnPageFrame } from "./page-frame";
import { Passages } from "./passages";
import { Sources } from "./sources";
import { WritingTools } from "./writing-tools";

/** The tools in the bar's order. `work` is a tool's key in `documentWork`. */
const TOOLS = [
  { title: "Outline", icon: ListTree, work: "outline" },
  { title: "Write", icon: PenLine, work: "writing" },
  { title: "Links", icon: BookMarked, work: "links" },
  { title: "Bookkeeping", icon: ClipboardCheck, work: "bookkeeping" },
] as const;

/**
 * A document's tools: four words on the title's line, beside the prose, and
 * the open one's panel docked under them. In a wide pane that is the notes'
 * column; in a narrow one a bar along the bottom, with the panel as a sheet
 * above it. After them, the ways into its history, which are all that a
 * document that can't be written keeps.
 *
 * It is placed on the page's frame, which doesn't scroll, so nothing here
 * can move the prose.
 */
export function DocumentTools({
  session,
  readOnly = false,
}: {
  session: DocumentSession | null;
  /** The document can't be written now, so only its history is offered. */
  readOnly?: boolean;
}) {
  const id = useId();
  const { documentWork, generation } = useServices();
  const panels = useStore(documentWork.panels);
  const pending = useStore(documentWork.all);
  const requested = useStore(documentWork.requested);
  const slip = useStore(generation.slip);
  const active = session ? (panels.get(session.documentId) ?? null) : null;
  const bar = useRef<HTMLDivElement>(null);
  /** The selected words opened it, so leaving it goes back to them. */
  const fromProse = useRef(false);
  /**
   * Puts the caret in work left unfinished. Its page may still be opening, so
   * it waits for the field, until the writer presses or types anything: from
   * then on where the caret goes is theirs.
   */
  const resume = useRef((work: string) => {
    let tries = 40;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", stop, true);
      document.removeEventListener("keydown", stop, true);
    };
    const look = () => {
      const at = document.activeElement;
      // Prose that opens with words selected takes focus unasked.
      if (at && at !== document.body && !at.matches(".pane, .prose"))
        return stop();
      const place = bar.current
        ?.closest(".document-tools")
        ?.querySelector<HTMLElement>(`[data-work="${work}"]`);
      // With nothing to type in, the panel itself: a button there may stop
      // a request, and the next space would press it.
      const field =
        place?.querySelector<HTMLElement>("[data-resume]:not(:disabled)") ??
        (place?.matches("[tabindex]")
          ? place
          : place?.querySelector<HTMLElement>("textarea, input"));
      field?.focus();
      // One still hidden takes no focus.
      if (field && document.activeElement === field) return stop();
      if (tries-- > 0) {
        timer = setTimeout(look, 50);
        return;
      }
      stop();
      // In the prose, the next words typed would press the button.
      if (!at?.matches(".prose"))
        bar.current
          ?.querySelector<HTMLElement>('[aria-expanded="true"]')
          ?.focus();
    };
    document.addEventListener("pointerdown", stop, true);
    document.addEventListener("keydown", stop, true);
    timer = setTimeout(look, 0);
  });
  const setActive = useCallback(
    (value: number | null) => {
      if (session)
        documentWork.panels.set(
          new Map(documentWork.panels.get()).set(session.documentId, value),
        );
    },
    [documentWork, session],
  );
  useEffect(() => {
    if (session && requested?.documentId === session.documentId) {
      const tool = TOOLS.findIndex(({ work }) => work === requested.tool);
      if (tool >= 0) {
        setActive(tool);
        fromProse.current = requested.action !== undefined;
        if (requested.resume !== undefined) resume.current(requested.resume);
      }
      // One that asks for more is cleared by the tool that does it.
      if (!requested.action) documentWork.requested.set(null);
    }
  }, [session, requested, setActive, documentWork]);
  // A request put together here takes the tools' place.
  const slipHere = slip !== null && slip.documentId === session?.documentId;
  useEffect(() => {
    if (slipHere) setActive(null);
  }, [slipHere, setActive]);
  // Whatever opened it, a panel stays once it has been: a form in it may be
  // half filled in.
  const [visited, setVisited] = useState<readonly number[]>([]);
  if (active !== null && !visited.includes(active))
    setVisited([...visited, active]);
  const close = () => {
    const button = bar.current?.querySelectorAll("button")[active ?? 0];
    const at = document.activeElement;
    setActive(null);
    // Someone writing beside the open tool stays in the prose.
    if (at !== document.body && !at?.closest(".document-tools")) return;
    const editor = session?.editor;
    if (!fromProse.current || !editor?.selection) return button?.focus();
    // After the words, not over them: the next ones typed would replace them.
    editor.tf.collapse({ edge: "end" });
    editor.tf.focus();
  };
  // Escape closes them from anywhere in the pane, once nothing nearer has
  // taken it: a menu, a name being typed, a request, a generation.
  const onEscape = useRef((_: KeyboardEvent) => {});
  onEscape.current = (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
      return;
    const pane = bar.current?.closest(".pane");
    const at = event.target;
    const here =
      at === document.body
        ? pane?.getAttribute("data-focused") !== "false"
        : at instanceof Node && pane?.contains(at) !== false;
    if (
      !here ||
      session === null ||
      generation.active(session.documentId).get() !== null ||
      document.querySelector("dialog[open], [role=menu]")
    )
      return;
    event.preventDefault();
    close();
  };
  const locked = readOnly || (session?.readOnly ?? false);
  const open = active !== null && !locked;
  useEffect(() => {
    if (!open) return;
    const listen = (event: KeyboardEvent) => onEscape.current(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, [open]);
  if (locked)
    return session ? (
      <OnPageFrame>
        <aside className="document-tools" aria-label="Tools">
          <div className="document-toolbar">
            <HistoryLinks session={session} />
          </div>
        </aside>
      </OnPageFrame>
    ) : null;
  return (
    <OnPageFrame>
      <aside
        className="document-tools"
        aria-label="Tools"
        data-open={active === null ? undefined : ""}
      >
        <div className="document-toolbar" ref={bar}>
          {TOOLS.map(({ title, icon: Icon, work }, i) => {
            const waiting = pending.some(
              (p) => p.documentId === session?.documentId && p.panel === work,
            );
            return (
              <button
                type="button"
                key={title}
                title={title}
                disabled={session === null}
                aria-expanded={active === i}
                aria-controls={session ? id + i : undefined}
                // The words selected in the prose stay the ones it works on.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  fromProse.current = false;
                  setActive(i === active ? null : i);
                }}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="document-tool-name">{title}</span>
                {waiting && (
                  <span className="document-tool-pending"> · Pending</span>
                )}
              </button>
            );
          })}
          {session && <HistoryLinks session={session} />}
        </div>
        {active !== null && (
          <button
            type="button"
            className="icon-button document-tools-close"
            aria-label="Close tools"
            title="Close (Esc)"
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
        {session &&
          [
            <Passages
              key="outline"
              session={session}
              work={alternativeSlot(documentWork, session.documentId).state}
              beats={beatSlot(documentWork, session.documentId).state}
              branching={
                requested?.documentId === session.documentId &&
                requested.tool === "outline" &&
                requested.action === "branch"
              }
              onBranch={() => documentWork.requested.set(null)}
            />,
            <WritingTools
              key="write"
              session={session}
              active={active === 1}
            />,
            <Sources key="links" session={session} />,
            <Review key="review" session={session} />,
          ].map((tool, i) => (
            <div
              key={tool.key}
              id={id + i}
              className="document-tool"
              hidden={active !== i}
            >
              {visited.includes(i) && tool}
            </div>
          ))}
      </aside>
    </OnPageFrame>
  );
}

function Review({ session }: { session: DocumentSession }) {
  const { models } = useServices();
  const profile = useStore(models.agent);
  return (
    <Bookkeeping
      session={session}
      profile={profile}
      {...(models.fetch ? { fetch: models.fetch } : {})}
    />
  );
}
