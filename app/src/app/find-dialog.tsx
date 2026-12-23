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
  const hits: readonly FindHit[] = results.hits;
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
    setMessage("Checking this result…");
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
        "This writing changed or could not be checked. Choose a current result or Refresh.",
      );
  };
  const paginate = (next: number) => {
    cancelAttempt();
    setPage({ source, query, offset: next });
    setSelected(null);
    input.current?.focus();
  };
  return (
    <dialog
      className="find-dialog"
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
      <header>
        <h1 id={`${ids}-title`}>Find in this world</h1>
        <button
          type="button"
          className="find-close"
          aria-label="Close Find"
          onClick={dismiss}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <label className="find-query">
        Words or a page name
        <input
          ref={input}
          type="search"
          value={query}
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
      </label>
      <output className="find-status" id={`${ids}-status`} aria-live="polite">
        {workspace.readOnly && (
          <span>Saved writing · Refresh to read newer saved changes.</span>
        )}
        {results.kind === "blank" ? (
          <span>
            Find scenes, books, chapters, Wiki pages and loose drafts.
          </span>
        ) : results.kind === "unavailable" ? (
          <span>Find unavailable. {results.message}</span>
        ) : (
          <>
            <span>
              {results.total
                ? `${results.total} matching ${results.total === 1 ? "page" : "pages"}`
                : results.complete
                  ? "No matches."
                  : "No matches in the available writing."}
            </span>
            {results.status === "failed" ? (
              <span>
                Some changes have not saved. Results include your current
                writing; keep this tab open.
              </span>
            ) : (
              results.status === "unsaved" && (
                <span>Includes unsaved writing.</span>
              )
            )}
            {!results.complete && (
              <span>
                Results incomplete. Some writing is still being checked or could
                not be included. Refresh to check again.
              </span>
            )}
          </>
        )}
        {message && <span>{message}</span>}
        {active && (
          <span className="visually-hidden">
            Selected: {active.label}. Enter opens this page.
          </span>
        )}
      </output>
      {results.kind === "ready" && !results.complete && (
        <details className="find-problems">
          <summary>Writing not included</summary>
          <ul>
            {results.affected.map((page) => (
              <li key={page.key}>
                {page.title}:{" "}
                {page.checking
                  ? "Checking saved writing"
                  : "Writing unavailable or incomplete"}
              </li>
            ))}
          </ul>
          <p>
            Other ownership or read problems may have no visible page. Private
            and removed writing stays excluded.
          </p>
        </details>
      )}
      <ul
        className="find-results"
        id={`${ids}-results`}
        aria-label="Matching pages"
        aria-busy={busy}
      >
        {hits.map((hit, index) => (
          <li key={hit.key}>
            <button
              type="button"
              className="find-result"
              data-find-index={index}
              aria-label={hit.label}
              aria-current={active?.key === hit.key ? "true" : undefined}
              onFocus={() => setSelected(hit.key)}
              onClick={(event) => {
                if (!composing.current)
                  void activate(hit, event.metaKey || event.ctrlKey);
              }}
            >
              <strong>{hit.title}</strong>
              <small>{hit.location}</small>
              <span className="find-extract">
                <span className="find-field">
                  {hit.field === "name"
                    ? "Name"
                    : hit.field === "body"
                      ? "Writing"
                      : hit.field}
                  :{" "}
                </span>
                <Extract hit={hit} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <button
          type="button"
          onClick={() => {
            cancelAttempt();
            void find.refresh();
          }}
        >
          Refresh
        </button>
        {results.kind === "ready" && (offset > 0 || results.next !== null) && (
          <nav aria-label="Result pages">
            <button
              type="button"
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
              disabled={results.next === null}
              onClick={() => {
                if (results.next !== null) paginate(results.next);
              }}
            >
              Next
            </button>
          </nav>
        )}
        <button
          type="button"
          disabled={!active || busy}
          onClick={() => {
            if (active) void activate(active, true);
          }}
        >
          Open beside
        </button>
      </footer>
      <details className="find-help">
        <summary>Search scope and keys</summary>
        <p>
          Names and aliases come first, then summaries, synopses and current
          visible prose. Scratchpad, discussions, requests, Trash, old versions,
          private notes and other worlds stay out. Searches stay in this tab.
        </p>
        <p>
          Use ↑ and ↓ in the field or results, Enter to open, and Escape to
          return. Command or Control with Enter or a result click opens beside
          when space permits. Tab reaches every result and action.
        </p>
      </details>
    </dialog>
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
