/**
 * What stays put around a document while it scrolls: a bar along the bottom,
 * saying whether the writing is saved and how long it is, what the page
 * shows, and the ways to what can be opened beside it; and the column on the
 * right that the open one is in. Both are placed on the page's frame, which
 * doesn't scroll, so nothing here can move the text.
 *
 * Write has no button of its own: it is asked for at the caret or over the
 * words it is to change, and is in the bar only while it holds work.
 */
import {
  ClipboardCheck,
  Drama,
  Info,
  Layers2,
  PenLine,
  UserRound,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { sceneOfDocument } from "~/story/scenes";
import type { DocumentSession } from "~/workspace/document-session";
import { Bookkeeping } from "./bookkeeping";
import { EarlierVersions, hiddenVersions } from "./earlier-versions";
import { HistoryMenu } from "./history-links";
import { useServices, useStore } from "./hooks";
import { OnPageFrame } from "./page-frame";
import { PAGE_VIEWS } from "./page-view";
import { getPassagesController } from "./passages-controller";
import { Reference } from "./reference";
import { SaveIcon } from "./save-status";
import { SceneDetails } from "./scene-details";
import { Segmented } from "./segmented";
import { SceneWritingCount } from "./writing-count";
import { WritingTools } from "./writing-tools";

/** In the bar's order. `work` is a tool's key in `documentWork`. */
const TOOLS = [
  { title: "Article", icon: UserRound, work: "reference", listed: false },
  { title: "Write", icon: PenLine, work: "writing", listed: false },
  {
    title: "Check scene",
    icon: ClipboardCheck,
    work: "bookkeeping",
    listed: true,
  },
  { title: "Details", icon: Info, work: "links", listed: true },
  { title: "Earlier versions", icon: Layers2, work: "versions", listed: false },
] as const;
type Tool = (typeof TOOLS)[number]["work"];
const VIEW_NAMES = { beats: "Beats", both: "Both", text: "Text" } as const;

export function DocumentTools({
  session,
  scene = false,
  links = true,
  readOnly = false,
}: {
  session: DocumentSession | null;
  /** It is a scene's text, so it has beats, a length and a check. */
  scene?: boolean;
  /** Its details are a tool. An article has them on its page. */
  links?: boolean;
  /** The document can't be written now. */
  readOnly?: boolean;
}) {
  const id = useId();
  const { bible, documentWork, generation, pageView, simulations } =
    useServices();
  const panels = useStore(documentWork.panels);
  const pending = useStore(documentWork.all);
  const requested = useStore(documentWork.requested);
  const slip = useStore(generation.slip);
  const view = useStore(pageView);
  const locked = readOnly || (session?.readOnly ?? false);
  const story = useStore(bible.state);
  /** What can be opened in a tab that can only read. */
  const readable = (work: string) =>
    work === "reference" ||
    work === "versions" ||
    (work === "links" &&
      links &&
      session?.readOnly === true &&
      story.kind === "ready" &&
      sceneOfDocument(story.story, session.documentId) !== undefined);
  const kept = session ? panels.get(session.documentId) : undefined;
  const active =
    TOOLS.find(({ work }) => work === kept && (!locked || readable(work)))
      ?.work ?? null;
  const bar = useRef<HTMLDivElement>(null);
  /** The text opened it, so leaving it goes back there. */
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
        ?.closest(".page-frame, body")
        ?.querySelector<HTMLElement>(`[data-work~="${work}"]`);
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
    (tool: Tool | null) => {
      if (session)
        documentWork.panels.set(
          new Map(documentWork.panels.get()).set(session.documentId, tool),
        );
    },
    [documentWork, session],
  );
  /** The record the Article column is about. */
  const [reference, setReference] = useState<string | null>(null);
  useEffect(() => {
    if (!session || requested?.documentId !== session.documentId) return;
    const onPage = requested.tool === "links" && !links;
    const tool = onPage
      ? undefined
      : TOOLS.find(({ work }) => work === requested.tool)?.work;
    if (tool) {
      setActive(tool);
      fromProse.current = requested.action !== undefined;
    } else if (requested.tool === "beats" && pageView.get() === "text")
      pageView.show("both");
    if (tool === "reference") setReference(requested.action ?? null);
    if (requested.resume !== undefined) resume.current(requested.resume);
    // One that asks for more is cleared by what does it.
    if (!requested.action || tool === "reference")
      documentWork.requested.set(null);
  }, [session, requested, links, setActive, documentWork, pageView]);
  // A request put together here takes the column.
  const slipHere = slip !== null && slip.documentId === session?.documentId;
  useEffect(() => {
    if (slipHere) setActive(null);
  }, [slipHere, setActive]);
  // Whatever opened it, a tool stays once it has been: a form in it may be
  // half filled in.
  const [visited, setVisited] = useState<readonly Tool[]>([]);
  if (active !== null && !visited.includes(active))
    setVisited([...visited, active]);
  const close = () => {
    const button = bar.current?.querySelector<HTMLElement>(
      '[aria-expanded="true"]',
    );
    const at = document.activeElement;
    setActive(null);
    // Someone writing beside the open tool stays in the text.
    if (at !== document.body && !at?.closest(".document-tools")) return;
    const editor = session?.editor;
    if (!fromProse.current && button) return button.focus();
    if (!editor?.selection) return button?.focus();
    // After the words, not over them: the next ones typed would replace them.
    editor.tf.collapse({ edge: "end" });
    editor.tf.focus();
  };
  // Escape closes it from anywhere in the page, once nothing nearer has
  // taken it: a menu, a name being typed, a request, a generation.
  const onEscape = useRef((_: KeyboardEvent) => {});
  onEscape.current = (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
      return;
    const pane = bar.current?.closest(".pane");
    const at = event.target;
    const here =
      at === document.body ||
      (at instanceof Node && pane?.contains(at) !== false);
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
  const open = active !== null;
  useEffect(() => {
    if (!open) return;
    const listen = (event: KeyboardEvent) => onEscape.current(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, [open]);

  const panel = (tool: Tool, held: DocumentSession): ReactNode => {
    switch (tool) {
      case "reference":
        return reference && <Reference at={reference} />;
      case "writing":
        return <WritingTools session={held} active={active === "writing"} />;
      case "bookkeeping":
        return <Review session={held} />;
      case "links":
        return <SceneDetails session={held} active={active === "links"} />;
      case "versions":
        return <EarlierVersions session={held} />;
    }
  };
  return (
    <OnPageFrame>
      <aside
        className="document-tools"
        aria-label="Tools"
        data-open={open ? "" : undefined}
      >
        {session && (
          <div className="document-dock" hidden={!open}>
            <button
              type="button"
              className="icon-button document-tools-close"
              aria-label="Close"
              title="Close (Esc)"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
            {TOOLS.map(({ work }) => (
              <div
                key={work}
                id={id + work}
                className="document-tool"
                hidden={active !== work}
              >
                {visited.includes(work) && panel(work, session)}
              </div>
            ))}
          </div>
        )}
        <div className="document-toolbar" ref={bar}>
          <div className="document-facts">
            {session && <SaveIcon session={session} />}
            {session && scene && (
              <SceneWritingCount documentId={session.documentId} />
            )}
          </div>
          {scene && (
            <Segmented
              label="Show"
              options={PAGE_VIEWS.map((value) => ({
                value,
                label: VIEW_NAMES[value],
              }))}
              value={view}
              onChange={pageView.show}
            />
          )}
          <div className="document-ways">
            {TOOLS.map(({ title, icon: Icon, work, listed }) => {
              if (work === "links" && !links) return null;
              const waiting = pending.some(
                (p) => p.documentId === session?.documentId && p.panel === work,
              );
              const button = (
                <button
                  type="button"
                  key={work}
                  title={title}
                  disabled={session === null}
                  aria-expanded={active === work}
                  aria-controls={session ? id + work : undefined}
                  // The words selected in the text stay the ones it works on.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    fromProse.current = false;
                    setActive(work === active ? null : work);
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="document-tool-name">{title}</span>
                  {waiting && (
                    <span className="document-tool-pending"> · Pending</span>
                  )}
                </button>
              );
              if (work === "versions")
                return (
                  session && (
                    <WhenVersions
                      key={work}
                      session={session}
                      open={active === work}
                      arrows={scene && !locked && view !== "text"}
                    >
                      {button}
                    </WhenVersions>
                  )
                );
              if (work === "bookkeeping" && !scene && !waiting) return null;
              return (listed && (!locked || readable(work))) || waiting
                ? button
                : null;
            })}
            {session && scene && !locked && (
              <button
                type="button"
                title="Simulate"
                data-simulate="scene"
                onClick={() => simulations.open(session.documentId, "scene")}
              >
                <Drama size={16} aria-hidden="true" />
                <span className="document-tool-name">Simulate</span>
              </button>
            )}
            {session && <HistoryMenu session={session} className="" />}
          </div>
        </div>
      </aside>
    </OnPageFrame>
  );
}

/** Its own component, so that typing doesn't render the bar. */
function WhenVersions({
  session,
  open,
  arrows,
  children,
}: {
  session: DocumentSession;
  open: boolean;
  /** The beats are on the page, with their arrows. */
  arrows: boolean;
  children: ReactNode;
}) {
  const state = useStore(getPassagesController(session).state);
  return open ||
    hiddenVersions(state, arrows) ||
    // What can be done about those is in there.
    state.unreadable?.branches !== undefined
    ? children
    : null;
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
