import { useNavigate } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { FindHit, FindTarget } from "~/workspace/find";
import { BesideContext, PaneIdContext } from "./beside";
import { findReturnFocus } from "./find-focus";
import { useServices, useStore } from "./hooks";
import { keys } from "./menu";
import { containerTab, folderTab, tabRoute, worldTab } from "./tab-routes";
import { TabIcon } from "./view-icons";
import "./find.css";

/** Opens Find over the page: the pane's button and the sidebar's row. */
export const OpenFind = createContext<
  (paneId?: string, control?: HTMLElement) => void
>(() => {});

export function FindButton() {
  const open = useContext(OpenFind);
  const paneId = useContext(PaneIdContext);
  return (
    <button
      type="button"
      className="icon-button"
      aria-label="Find"
      title={`Find in this world (${keys("⌘K", "Ctrl+K")})`}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      onClick={(event) => open(paneId, event.currentTarget)}
    >
      <Search size={16} aria-hidden="true" />
    </button>
  );
}

/** One instance per workspace; pending activations belong to its mounted dialog. */
export function FindControl({
  children,
  closeDrawer,
}: {
  children: ReactNode;
  closeDrawer: () => void;
}) {
  const { appUpdate, workspace } = useServices();
  const departing = useStore(appUpdate.state).reloading;
  const [invocation, setInvocation] = useState<{
    focus: ReturnType<typeof findReturnFocus>;
    paneId: string;
  } | null>(null);
  const current = useRef(invocation);
  current.current = invocation;
  const open = (paneId?: string, control?: HTMLElement) => {
    if (current.current || departing || document.querySelector("dialog[open]"))
      return;
    // Virtual clicks can skip the pane's pointer and focus handlers. Give
    // the router the invoking page now so Back can return to it.
    if (paneId !== undefined) workspace.commands.focusPane(paneId);
    const next = {
      focus: findReturnFocus(control),
      paneId: paneId ?? workspace.tabs.get().activePaneId,
    };
    current.current = next;
    closeDrawer();
    setInvocation(next);
  };
  const composing = useRef(false);
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        composing.current ||
        event.keyCode === 229 ||
        event.key.toLowerCase() !== "k" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        document.querySelector("dialog[open]")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      latest.current();
    };
    const start = () => {
      composing.current = true;
    };
    const end = () => {
      composing.current = false;
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("compositionstart", start, true);
    document.addEventListener("compositionend", end, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("compositionstart", start, true);
      document.removeEventListener("compositionend", end, true);
    };
  }, []);
  useEffect(
    () => () => {
      current.current?.focus.release(false);
      current.current = null;
    },
    [],
  );
  const close = (restore: boolean) => {
    const previous = current.current;
    current.current = null;
    flushSync(() => setInvocation(null));
    previous?.focus.release(restore);
  };
  return (
    <OpenFind value={open}>
      {children}
      {invocation && !departing && (
        <FindDialog close={close} paneId={invocation.paneId} />
      )}
    </OpenFind>
  );
}

export function findTab(target: FindTarget) {
  switch (target.kind) {
    case "book":
    case "chapter":
      return containerTab(target.kind, target.id);
    case "folder":
      return folderTab(target.id);
    case "draft":
      return target.id;
    case "scene":
      return target.documentId ?? worldTab(`scene:${target.id}`);
    default:
      return worldTab(`${target.kind}:${target.id}`);
  }
}

function FindDialog({
  close,
  paneId,
}: {
  close: (restore: boolean) => void;
  paneId: string;
}) {
  const { find, workspace } = useServices();
  const source = useStore(find.state);
  const beside = useContext(BesideContext);
  const latestBeside = useRef(beside);
  latestBeside.current = beside;
  const navigate = useNavigate();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState({ source, query, offset: 0 });
  const offset =
    page.source === source && page.query === query ? page.offset : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: search reads this subscribed store synchronously
  const results = useMemo(
    () => find.search(query, { offset }),
    [find, query, offset, source],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const groups = useMemo(() => grouped(results.hits), [results]);
  // The order on screen, which the arrows follow.
  const hits = useMemo(() => groups.flatMap((group) => group.hits), [groups]);
  const active = hits.find((hit) => hit.key === selected) ?? hits[0];
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef(0);
  const pending = useRef(false);
  const alive = useRef(true);
  const composing = useRef(false);
  const ids = useId();
  const activeIndex = active ? hits.indexOf(active) : -1;
  const dismiss = () => {
    attempt.current++;
    pending.current = false;
    close(true);
  };
  useLayoutEffect(() => {
    alive.current = true;
    modal.current?.showModal();
    input.current?.focus();
    return () => {
      alive.current = false;
      attempt.current++;
      modal.current?.close();
    };
  }, []);
  // A read-only tab sees what another tab saved only when it reads again.
  const { readOnly } = workspace;
  useEffect(() => {
    if (readOnly) void find.refresh();
  }, [find, readOnly]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll the newly rendered active row
  useLayoutEffect(() => {
    modal.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active?.key, results]);
  const cancelAttempt = () => {
    attempt.current++;
    pending.current = false;
    setBusy(false);
    setMessage("");
  };
  const activate = async (hit: FindHit, side = false) => {
    if (pending.current) return;
    pending.current = true;
    const token = ++attempt.current;
    setBusy(true);
    input.current?.focus();
    setMessage("");
    const valid = () =>
      alive.current &&
      token === attempt.current &&
      !!modal.current?.open &&
      !document.querySelector("dialog[open]:not(.find-dialog)");
    const opened = await find.activate(hit, (target) => {
      if (!valid()) return;
      const tab = findTab(target);
      // The pane may be merged now. The existing Beside command decides fit.
      close(false);
      // Close before publishing either destination. URL synchronization must
      // see navigation and the pane handoff together, or it opens the result
      // in the source pane first. Starting navigation before the tab command
      // also keeps the outgoing URL as the previous history entry.
      flushSync(() => {
        workspace.commands.focusPane(paneId);
        void navigate(tabRoute(tab));
        latestBeside.current?.open(tab, { paneId, same: !side });
      });
      document
        .querySelector<HTMLElement>('.pane[data-focused="true"]')
        ?.focus();
    });
    if (!valid()) return;
    pending.current = false;
    setBusy(false);
    if (!opened)
      setMessage(
        "That page changed or could not be checked. Choose from the current results.",
      );
  };
  const paginate = (next: number) => {
    cancelAttempt();
    setPage({ source, query, offset: next });
    setSelected(null);
    input.current?.focus();
  };
  const again = (
    <button
      type="button"
      className="text-action"
      onClick={() => {
        cancelAttempt();
        void find.refresh();
        input.current?.focus();
      }}
    >
      Try again
    </button>
  );
  return (
    <dialog
      className="dialog find-dialog"
      ref={modal}
      aria-labelledby={`${ids}-title`}
      onCancel={(event) => {
        event.preventDefault();
        if (!composing.current) dismiss();
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
      }}
      onClose={() => {
        if (alive.current) dismiss();
      }}
      onKeyDown={(event) => {
        const row =
          event.target instanceof Element
            ? event.target.closest<HTMLButtonElement>(".find-result")
            : null;
        if (
          composing.current ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        ) {
          // Native button activation must not turn an IME commit into a click.
          if (row && (event.key === "Enter" || event.key === " "))
            event.preventDefault();
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
          return;
        }
        // Arrow traversal belongs to the query and results, never action buttons.
        if (
          !(event.target instanceof Element) ||
          !event.target.closest(".find-query, .find-results")
        )
          return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (hits.length) {
            const at = Math.max(
              0,
              Math.min(
                hits.length - 1,
                activeIndex + (event.key === "ArrowDown" ? 1 : -1),
              ),
            );
            const next = hits[at];
            if (next) {
              setSelected(next.key);
              if (event.target.closest(".find-results"))
                modal.current
                  ?.querySelector<HTMLButtonElement>(
                    `[data-find-index="${at}"]`,
                  )
                  ?.focus();
            }
          }
        } else if (
          event.key === "Enter" &&
          (event.target === input.current ||
            (row && (event.metaKey || event.ctrlKey)))
        ) {
          event.preventDefault();
          const hit = row ? hits[Number(row.dataset.findIndex)] : active;
          if (hit) void activate(hit, event.metaKey || event.ctrlKey);
        }
      }}
    >
      <h1 className="visually-hidden" id={`${ids}-title`}>
        Find in this world
      </h1>
      <div className="find-query">
        <Search size={16} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder="Find scenes, articles and passages…"
          aria-label="Words or a page name"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${ids}-status`}
          aria-controls={`${ids}-results`}
          onChange={(event) => {
            cancelAttempt();
            setQuery(event.target.value);
            setSelected(null);
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close Find"
          title="Close"
          onClick={dismiss}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <output className="visually-hidden" id={`${ids}-status`}>
        {results.kind === "ready" &&
          results.total > 0 &&
          `${results.total} matching ${results.total === 1 ? "page" : "pages"}. `}
        {active && `Selected: ${active.label}. Enter opens this page. `}
        {busy && "Checking this result…"}
      </output>
      <div className="find-notes" aria-live="polite">
        {message && <p className="save-problem">{message}</p>}
        {results.kind === "unavailable" &&
          (source.kind === "loading" ? (
            <p className="empty">Checking current writing…</p>
          ) : (
            <p className="save-problem">
              Find unavailable. {results.message} {again}
            </p>
          ))}
        {results.kind === "ready" && (
          <>
            {results.total === 0 && (
              <p className="empty">
                {results.complete
                  ? "No matches."
                  : "No matches in the available writing."}
              </p>
            )}
            {results.status === "failed" && (
              <p>
                Some changes have not saved. They are searched here; keep this
                tab open.
              </p>
            )}
            {!results.complete && (
              <details className="find-problems">
                <summary>Some writing could not be searched</summary>
                <ul>
                  {results.affected.map((page) => (
                    <li key={page.key}>
                      {page.title}
                      {page.checking && " (still being checked)"}
                    </li>
                  ))}
                </ul>
                {again}
              </details>
            )}
          </>
        )}
      </div>
      {hits.length > 0 && (
        <section
          className="find-results"
          id={`${ids}-results`}
          aria-label="Matching pages"
          aria-busy={busy}
        >
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2>{group.label}</h2>
              <ul>
                {group.hits.map((hit) => (
                  <li key={hit.key}>
                    <button
                      type="button"
                      className="find-result"
                      data-find-index={hits.indexOf(hit)}
                      aria-label={hit.label}
                      aria-current={
                        active?.key === hit.key ? "true" : undefined
                      }
                      onFocus={() => setSelected(hit.key)}
                      onClick={(event) => {
                        if (!composing.current)
                          void activate(hit, event.metaKey || event.ctrlKey);
                      }}
                    >
                      <Result hit={hit} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      )}
      {hits.length > 0 && (
        <footer>
          <span className="find-keys" aria-hidden="true">
            ↑↓ to choose, ↵ to open
          </span>
          {results.kind === "ready" &&
            (offset > 0 || results.next !== null) && (
              <nav aria-label="Result pages">
                <button
                  type="button"
                  className="button button-ghost button-small"
                  disabled={offset === 0}
                  onClick={() => paginate(Math.max(0, offset - 50))}
                >
                  Previous
                </button>
                <span>
                  {offset + 1}–{offset + hits.length} of {results.total}
                </span>
                <button
                  type="button"
                  className="button button-ghost button-small"
                  disabled={results.next === null}
                  onClick={() => {
                    if (results.next !== null) paginate(results.next);
                  }}
                >
                  Next
                </button>
              </nav>
            )}
          {beside?.side && (
            <button
              type="button"
              className="button button-ghost button-small"
              aria-label="Open to the side"
              disabled={busy}
              onClick={() => {
                if (active) void activate(active, true);
              }}
            >
              Open to the side
              <span className="find-keys" aria-hidden="true">
                {keys("⌘↵", "Ctrl+↵")}
              </span>
            </button>
          )}
        </footer>
      )}
    </dialog>
  );
}

const GROUPS: Record<FindTarget["kind"], string> = {
  scene: "Scenes",
  book: "Books and chapters",
  chapter: "Books and chapters",
  folder: "Folders",
  draft: "Drafts",
  actor: "Articles",
  object: "Articles",
  entity: "Articles",
};

/** Hits by kind. The kind of the best match comes first. */
function grouped(hits: readonly FindHit[]) {
  const groups = new Map<string, FindHit[]>();
  for (const hit of hits) {
    const label = GROUPS[hit.target.kind];
    const group = groups.get(label);
    if (group) group.push(hit);
    else groups.set(label, [hit]);
  }
  return [...groups].map(([label, hits]) => ({ label, hits }));
}

/** The names in a hit's location, without the counting its label needs to
 * tell two pages of one name apart: "Character, People". */
function placeOf(hit: FindHit) {
  const [first = "", ...parents] = hit.location.split(" · ");
  const kind = first.replace(/^Wiki /, "").replace(/ \d+$/, "");
  const own = ["scene", "draft", "folder"].includes(hit.target.kind)
    ? []
    : [`${kind.charAt(0).toUpperCase()}${kind.slice(1)}`];
  return [
    ...own,
    ...parents.map((part) => part.replace(/^(book|chapter|folder) \d+: /, "")),
  ].join(" · ");
}

function Result({ hit }: { hit: FindHit }) {
  const named = hit.field === "name" && hit.extract.text === hit.title;
  return (
    <>
      <TabIcon tab={findTab(hit.target)} />
      <span className="find-name">
        <strong>{named ? <Extract hit={hit} /> : hit.title}</strong>
        <small>{placeOf(hit)}</small>
      </span>
      {!named && (
        <span className="find-extract">
          {hit.field === "alias" && "Known by the alias "}
          <Extract hit={hit} />
        </span>
      )}
    </>
  );
}

function Extract({ hit }: { hit: FindHit }) {
  const { text, matches, before, after } = hit.extract;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const range of matches) {
    parts.push(text.slice(from, range.start));
    parts.push(
      <mark key={range.start}>{text.slice(range.start, range.end)}</mark>,
    );
    from = range.end;
  }
  parts.push(text.slice(from));
  return (
    <>
      {before && "…"}
      {parts}
      {after && "…"}
    </>
  );
}
