/**
 * A tree in the sidebar: the manuscript, the World's folders, the story
 * trees. Books, chapters and top folders are headings, and what they hold
 * stands flush under them, so a name gets the whole width. One tab stop; the arrow keys walk its rows, Enter opens, F2 renames,
 * Delete removes, Alt+↑/↓ moves, and typing jumps to a name. A row's "⋯",
 * right-click and Menu key open the same menu.
 */
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import {
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ArticleKind } from "~/story/wiki";
import { activeTab } from "~/workspace/tabs";
import { BesideContext } from "./beside";
import { Chevron } from "./chevron";
import { useServices, useStore } from "./hooks";
import { InlineRename } from "./inline-rename";
import { kindHue } from "./kind-hue";
import { isMac, MenuButton, type MenuItem, useMenu } from "./menu";
import { type NewItemPlace, useNewItems, useObjectMenu } from "./object-menus";
import type { ObjectTarget } from "./objects";
import { tabRoute } from "./tab-routes";
import { thingIcons } from "./view-icons";
import { ARTICLE_KINDS } from "./wiki-model";

export interface TreeRow {
  /** `objectKey` of its target, or a key of its own. */
  readonly key: string;
  /** How deep it is, for the keyboard and a screen reader. */
  readonly depth: number;
  /** How many steps in it stands. Only folders in folders step in. */
  readonly indent?: number;
  /** Heads what follows it: a book over its chapters, or any other group. */
  readonly heading?: "book" | "group";
  /** An article's, for its dot. */
  readonly kind?: ArticleKind;
  /** As shown: "Untitled chapter" while `name` is empty. */
  readonly label: string;
  readonly name: string;
  /** What it opens, then any other tab that is also this row. */
  readonly tabs: readonly string[];
  readonly target?: ObjectTarget;
  readonly fold?: { readonly key: string; readonly open: boolean };
  /** What it holds, shown while it is folded. */
  readonly count?: number;
  /** A scene's number. */
  readonly position?: string;
  readonly planned?: boolean;
  /** What its "+" makes things in. */
  readonly inside?: NewItemPlace;
}

export type RowDrag = (
  row: TreeRow,
  index: number,
) => HTMLAttributes<HTMLElement>;

/** ⌘-click and Ctrl-click open to the side, as links do in a page. */
export function useSideClick() {
  const { workspace } = useServices();
  const beside = use(BesideContext);
  return (tab: string) => (event: ReactMouseEvent<HTMLElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || !beside) return;
    event.preventDefault();
    event.stopPropagation();
    beside.open(tab, { paneId: workspace.tabs.get().activePaneId });
  };
}

/** A "+": straight to the one thing it makes, or a menu of several. */
export function AddButton({
  label,
  items,
  one = false,
  tabIndex,
  className = "icon-button",
}: {
  label: string;
  items: () => readonly MenuItem[];
  /** There is only one thing to make. */
  one?: boolean;
  tabIndex?: number;
  className?: string;
}) {
  if (!one)
    return (
      <MenuButton
        label={label}
        icon={Plus}
        items={items}
        className={className}
        {...(tabIndex === undefined ? {} : { tabIndex })}
      />
    );
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      tabIndex={tabIndex}
      onClick={(event) => {
        event.stopPropagation();
        const [item] = items();
        if (item && (item.kind === undefined || item.kind === "action"))
          item.run();
      }}
    >
      <Plus size={16} aria-hidden="true" />
    </button>
  );
}

/** The last row of a list, which adds to it, and takes what is dropped there. */
export function AddRow({
  label,
  items,
  drop,
  dropLabel,
}: {
  label: string;
  items: () => readonly MenuItem[];
  drop?: HTMLAttributes<HTMLElement>;
  /** What dropping a row here does, said while one is over it. */
  dropLabel?: string;
}) {
  const menu = useMenu();
  return (
    <>
      <button
        type="button"
        className="rail-add"
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        data-drop-label={dropLabel}
        onClick={(event) => menu.openUnder(event.currentTarget, label, items())}
        {...drop}
      >
        <Plus size={16} aria-hidden="true" />
        <span className="rail-title">{label}</span>
      </button>
      {menu.node}
    </>
  );
}

const Folder = thingIcons.folder;
const kindName = (kind: ArticleKind) =>
  ARTICLE_KINDS.find((k) => k.kind === kind)?.label ?? "";

/**
 * Whether a row needs a gap before it. Rows stand flush, so without one a
 * scene after a chapter's last would look like that chapter's.
 */
const standsApart = (row: TreeRow, before: TreeRow | undefined) =>
  !row.heading &&
  before !== undefined &&
  row.depth < before.depth &&
  (row.indent ?? 0) === (before.indent ?? 0);

export function RailTree({
  label,
  rows,
  pathTo,
  drag,
}: {
  label: string;
  rows: readonly TreeRow[];
  /** The folds over a row, or null when it isn't in this tree. */
  pathTo: (key: string) => readonly string[] | null;
  drag?: RowDrag;
}) {
  const { objects, sidebar, workspace } = useServices();
  const menuOf = useObjectMenu();
  const newItems = useNewItems();
  const sideClick = useSideClick();
  const menu = useMenu();
  const renaming = useStore(objects.renaming);
  const revealed = useStore(sidebar.revealed);
  const current = activeTab(useStore(workspace.tabs));
  const tree = useRef<HTMLDivElement>(null);
  /** The row that last had focus, which the tab key comes back to. */
  const [last, setLast] = useState<string | null>(null);
  /** The row focus is in now. A row that goes away sends no blur. */
  const held = useRef<{ key: string; index: number } | null>(null);
  const typed = useRef({ text: "", at: 0 });
  const isCurrent = (row: TreeRow) =>
    current !== null && row.tabs.includes(current);
  const stop =
    rows.find((row) => row.key === last)?.key ??
    rows.find(isCurrent)?.key ??
    rows[0]?.key;

  const find = useCallback(
    (key: string) =>
      [...(tree.current?.children ?? [])].find(
        (row): row is HTMLElement =>
          row instanceof HTMLElement && row.dataset.row === key,
      ),
    [],
  );
  const focus = (index: number) => {
    const row = rows[index];
    if (row) find(row.key)?.focus();
  };

  // A row moved, renamed or removed takes the focus with it: put it back on
  // the row, or on the one now standing in its place.
  useLayoutEffect(() => {
    const was = held.current;
    if (!was || document.activeElement !== document.body) return;
    const at = rows.findIndex((row) => row.key === was.key);
    const row = rows[at === -1 ? Math.min(was.index, rows.length - 1) : at];
    if (row && row.key !== renaming) find(row.key)?.focus();
    else if (!row) held.current = null;
  });

  useEffect(() => {
    if (revealed === null) return;
    const folds = pathTo(revealed);
    if (!folds) return;
    sidebar.unfoldTree(folds);
    const row = find(revealed);
    // Not drawn until what was folded over it opens; this runs again then.
    if (!row || !rows.some((r) => r.key === revealed)) return;
    sidebar.revealed.set(null);
    row.scrollIntoView?.({ block: "nearest" });
    if (objects.renaming.get() !== revealed) row.focus();
  }, [revealed, rows, pathTo, sidebar, objects, find]);

  // Opening something from elsewhere brings its row into sight.
  const shown = rows.find(isCurrent)?.key;
  useEffect(() => {
    if (shown !== undefined)
      find(shown)?.scrollIntoView?.({ block: "nearest" });
  }, [shown, find]);

  const onKeyDown = (
    event: ReactKeyboardEvent<HTMLElement>,
    row: TreeRow,
    index: number,
  ) => {
    if (
      event.target instanceof Element &&
      event.target.closest("input, button")
    )
      return;
    const { target, fold } = row;
    const unit =
      target?.kind === "scene" ||
      target?.kind === "chapter" ||
      target?.kind === "book"
        ? { kind: target.kind, id: target.id }
        : null;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (
      event.altKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      done();
      if (unit && !workspace.readOnly)
        void objects.step(unit, event.key === "ArrowUp" ? "up" : "down");
      return;
    }
    if (event.altKey || event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      const tab = row.tabs[0];
      done();
      if (tab)
        event.currentTarget.querySelector("a")?.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            metaKey: true,
          }),
        );
      return;
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z"
    ) {
      done();
      void objects.undo();
      return;
    }
    if (event.metaKey || event.ctrlKey) return;
    switch (event.key) {
      case "ArrowDown":
        done();
        return focus(Math.min(index + 1, rows.length - 1));
      case "ArrowUp":
        done();
        return focus(Math.max(index - 1, 0));
      case "Home":
        done();
        return focus(0);
      case "End":
        done();
        return focus(rows.length - 1);
      case "ArrowRight":
        done();
        if (fold && !fold.open) sidebar.toggleTree(fold.key);
        else if ((rows[index + 1]?.depth ?? 0) > row.depth) focus(index + 1);
        return;
      case "ArrowLeft": {
        done();
        if (fold?.open) return sidebar.toggleTree(fold.key);
        for (let i = index - 1; i >= 0; i--)
          if ((rows[i]?.depth ?? 0) < row.depth) return focus(i);
        return;
      }
      case "Enter":
      case " ": {
        done();
        const link = event.currentTarget.querySelector("a");
        if (link) link.click();
        else if (fold) sidebar.toggleTree(fold.key);
        return;
      }
      case "F2":
        done();
        if (target && !workspace.readOnly) objects.renaming.set(row.key);
        return;
      case "Delete":
      case "Backspace":
        // Backspace deletes in a list on a Mac, and goes back elsewhere.
        if (event.key === "Backspace" && !isMac) return;
        done();
        if (target) void objects.remove(target);
        return;
    }
    if (event.key.length !== 1) return;
    done();
    const now = Date.now();
    const text =
      (now - typed.current.at < 700 ? typed.current.text : "") +
      event.key.toLowerCase();
    typed.current = { text, at: now };
    const from = text.length === 1 ? index + 1 : index;
    for (let i = 0; i < rows.length; i++) {
      const at = (from + i) % rows.length;
      if (rows[at]?.label.toLowerCase().startsWith(text)) return focus(at);
    }
  };

  if (rows.length === 0) return null;
  // One column for every scene's number, as wide as the longest.
  const numbers = Math.max(...rows.map((row) => row.position?.length ?? 0));
  return (
    <>
      <div
        className="rail-tree"
        role="tree"
        aria-label={label}
        style={{ "--numbers": numbers } as CSSProperties}
        ref={tree}
        onBlur={() => {
          held.current = null;
        }}
      >
        {rows.map((row, index) => {
          const { target, fold } = row;
          const tab = row.tabs[0];
          const edited = renaming === row.key && target !== undefined;
          const context = target
            ? menu.context(row.label, () =>
                menuOf(target, {
                  at: "row",
                  rename: () => objects.renaming.set(row.key),
                }),
              )
            : null;
          const buttons = row.key === stop ? 0 : -1;
          const chevron = fold && (
            // The arrow keys fold a row; this is the pointer's way.
            // biome-ignore lint/a11y/noStaticElementInteractions: aria-expanded and ←/→ on the row carry this for the keyboard
            // biome-ignore lint/a11y/useKeyWithClickEvents: as above
            <span
              className="rail-fold"
              data-open={fold.open || undefined}
              onClick={(event) => {
                event.stopPropagation();
                sidebar.toggleTree(fold.key);
              }}
            >
              <Chevron />
            </span>
          );
          return (
            // The tree's rows are its options, and hold the link they open.
            <div
              key={row.key}
              role="treeitem"
              className="rail-row"
              data-row={row.key}
              data-heading={row.heading}
              data-apart={standsApart(row, rows[index - 1]) || undefined}
              data-planned={row.planned || undefined}
              data-menu={menu.isOpen && last === row.key ? "" : undefined}
              style={{ "--indent": row.indent ?? 0 } as CSSProperties}
              tabIndex={row.key === stop ? 0 : -1}
              aria-label={`${row.position ? `${row.position} ` : ""}${row.label}${row.planned ? ", planned" : ""}`}
              aria-description={row.kind && kindName(row.kind)}
              aria-level={row.depth + 1}
              aria-expanded={fold?.open}
              aria-current={isCurrent(row) ? "page" : undefined}
              onFocus={() => {
                held.current = { key: row.key, index };
                setLast(row.key);
              }}
              onContextMenu={(event) => {
                setLast(row.key);
                context?.onContextMenu(event);
              }}
              onKeyDown={(event) => {
                context?.onKeyDown(event);
                if (!event.defaultPrevented) onKeyDown(event, row, index);
              }}
              {...(edited || workspace.readOnly ? {} : drag?.(row, index))}
            >
              {row.kind ? (
                <span
                  className="rail-dot"
                  style={{ "--kind": kindHue(row.kind) } as CSSProperties}
                />
              ) : (
                !row.heading &&
                target?.kind === "folder" &&
                (chevron ?? (
                  <span className="rail-fold">
                    <Folder size={12} aria-hidden="true" />
                  </span>
                ))
              )}
              {edited ? (
                <InlineRename
                  name={row.name}
                  placeholder={row.label}
                  label={`Name of ${row.label}`}
                  rename={objects.renames.of(row.key)}
                  onSave={(name) => objects.saveName(target, name)}
                  onClose={() => {
                    if (objects.renaming.get() === row.key)
                      objects.renaming.set(null);
                  }}
                />
              ) : tab === undefined ? (
                // biome-ignore lint/a11y/noStaticElementInteractions: as the chevron
                // biome-ignore lint/a11y/useKeyWithClickEvents: as the chevron
                <span
                  className="rail-link"
                  onClick={() => fold && sidebar.toggleTree(fold.key)}
                >
                  <span className="rail-title">{row.label}</span>
                </span>
              ) : (
                <Link
                  {...tabRoute(tab)}
                  tabIndex={-1}
                  draggable={false}
                  className="rail-link"
                  title={
                    row.kind
                      ? `${row.label} · ${kindName(row.kind)}`
                      : row.label
                  }
                  onClick={sideClick(tab)}
                >
                  {row.position && (
                    <span className="rail-position">{row.position}</span>
                  )}
                  <span className="rail-title">{row.label}</span>
                </Link>
              )}
              {!edited && row.heading && chevron}
              {!edited && fold && !fold.open && row.count ? (
                <span className="rail-count" aria-hidden="true">
                  {row.count}
                </span>
              ) : null}
              {!edited && target && (
                <span className="rail-tools">
                  {row.inside && !workspace.readOnly && (
                    <AddButton
                      label={`New in ${row.label}`}
                      one={row.inside.kind === "chapter"}
                      items={() => (row.inside ? newItems(row.inside) : [])}
                      tabIndex={buttons}
                      className="icon-button rail-row-add"
                    />
                  )}
                  <MenuButton
                    label={`Actions for ${row.label}`}
                    items={() =>
                      menuOf(target, {
                        at: "row",
                        rename: () => objects.renaming.set(row.key),
                      })
                    }
                    tabIndex={buttons}
                  />
                </span>
              )}
            </div>
          );
        })}
      </div>
      {menu.node}
    </>
  );
}
