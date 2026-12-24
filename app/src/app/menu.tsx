/**
 * The app's one menu. A row's right-click, its "⋯", its Menu key and a
 * container's "+" all open this same list, so a thing's actions are the same
 * wherever it shows. Items are plain data; `useMenu` opens them at a point or
 * under a control, and `MenuButton` is the control that does so.
 *
 * It renders into the nearest open dialog, or the body, so no scrolling
 * ancestor can clip it.
 */
import { Check, ChevronLeft, ChevronRight, Ellipsis } from "lucide-react";
import {
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

type Icon = ComponentType<{ size?: number; "aria-hidden"?: "true" }>;

export type MenuItem =
  | {
      readonly kind?: "action";
      readonly label: string;
      readonly icon?: Icon;
      /** Shown at the right, for a key the row itself answers. */
      readonly shortcut?: string;
      readonly danger?: boolean;
      readonly disabled?: boolean;
      /** Set for a choice among several: the current one is checked. */
      readonly checked?: boolean;
      readonly run: () => void;
    }
  | {
      /** Opens `items` in place of this list, with a way back. */
      readonly kind: "more";
      readonly label: string;
      readonly icon?: Icon;
      readonly disabled?: boolean;
      readonly items: readonly MenuItem[];
    }
  | { readonly kind: "heading"; readonly label: string }
  | { readonly kind: "separator" };

/** Shorthand for a list with parts left out: `[a, canMove && b]`. */
export const menuItems = (
  ...items: readonly (MenuItem | false | null | undefined)[]
): MenuItem[] => {
  const kept = items.filter((item): item is MenuItem => !!item);
  // A separator only ever stands between two groups.
  return kept.filter((item, i) => {
    if (item.kind !== "separator") return true;
    const next = kept[i + 1];
    return (
      next !== undefined &&
      next.kind !== "separator" &&
      kept.slice(0, i).some((before) => before.kind !== "separator")
    );
  });
};

export const SEPARATOR: MenuItem = { kind: "separator" };

interface Opened {
  readonly items: readonly MenuItem[];
  readonly label: string;
  readonly at: { readonly x: number; readonly y: number };
  /** Opened under a control: its top, so the menu can flip above it. */
  readonly top?: number;
  readonly opener: HTMLElement | null;
}

export interface MenuControl {
  /** Render this once beside whatever opens the menu. */
  readonly node: ReactNode;
  readonly isOpen: boolean;
  readonly openUnder: (
    control: HTMLElement,
    label: string,
    items: readonly MenuItem[],
  ) => void;
  /**
   * Props that give an element a context menu: right-click, a long press
   * where the system sends one, the Menu key and Shift+F10. `items` is read
   * as it opens. Shift+right-click keeps the browser's own menu.
   */
  readonly context: (
    label: string,
    items: () => readonly MenuItem[],
  ) => {
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  };
}

export function useMenu(): MenuControl {
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = useCallback(() => setOpened(null), []);
  return {
    isOpen: opened !== null,
    node: opened && <Menu key={openKey(opened)} {...opened} onClose={close} />,
    openUnder: (control, label, items) => {
      if (items.length === 0) return;
      const box = control.getBoundingClientRect();
      setOpened({
        items,
        label,
        at: { x: box.left, y: box.bottom + 4 },
        top: box.top - 4,
        opener: control,
      });
    },
    context: (label, items) => ({
      onContextMenu: (event) => {
        if (event.shiftKey) return;
        // Words being selected or typed keep the browser's menu.
        if (
          event.target instanceof Element &&
          event.target.closest("input, textarea, [contenteditable=true]")
        )
          return;
        const list = items();
        if (list.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        setOpened({
          items: list,
          label,
          at: { x: event.clientX, y: event.clientY },
          opener: focusable(event.currentTarget),
        });
      },
      onKeyDown: (event) => {
        if (
          event.key !== "ContextMenu" &&
          !(event.shiftKey && event.key === "F10")
        )
          return;
        const list = items();
        if (list.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        setOpened({
          items: list,
          label,
          at: { x: box.left + 24, y: box.bottom },
          top: box.top,
          opener:
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : focusable(event.currentTarget),
        });
      },
    }),
  };
}

const openKey = (opened: Opened) => `${opened.at.x}:${opened.at.y}`;

const focusable = (element: HTMLElement): HTMLElement | null =>
  element.matches("a[href], button, [tabindex]")
    ? element
    : element.querySelector<HTMLElement>("a[href], button, [tabindex]");

const enabled = (item: MenuItem) =>
  item.kind !== "separator" && item.kind !== "heading" && !item.disabled;

function Menu({
  items,
  label,
  at,
  top,
  opener,
  onClose,
}: Opened & { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  /** Which item each list inside this one was opened from: names repeat. */
  const [path, setPath] = useState<readonly number[]>([]);
  const [place, setPlace] = useState({ x: at.x, y: at.y });
  const typed = useRef({ text: "", at: 0 });

  let shown = items;
  let heading = "";
  for (const step of path) {
    const next = shown[step];
    shown = next?.kind === "more" ? next.items : [];
    heading = next?.kind === "more" ? next.label : "";
  }
  const depth = path.length;
  // All of a list's items have an icon or none shows one, so names line up.
  const icons = shown.every(
    (item) => item.kind === "separator" || item.kind === "heading" || item.icon,
  );

  useLayoutEffect(() => {
    void depth;
    const menu = box.current;
    if (!menu) return;
    const { width, height } = menu.getBoundingClientRect();
    const below = at.y + height <= window.innerHeight - 8;
    const above = (top ?? at.y) - height;
    setPlace({
      x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      y: below
        ? at.y
        : above >= 8
          ? above
          : Math.max(8, window.innerHeight - height - 8),
    });
    const first = menu.querySelectorAll<HTMLElement>(
      '[role^="menuitem"]:not([aria-disabled])',
    );
    // Inside a list, the first row is the way back.
    (first[depth > 0 ? 1 : 0] ?? first[0])?.focus({ preventScroll: true });
  }, [at, top, depth]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (event.target instanceof Node && box.current?.contains(event.target))
        return;
      onClose();
    };
    const gone = () => onClose();
    // The row it belongs to moves away underneath it. A pane that scrolls
    // elsewhere, as one does while its page loads, leaves it be.
    const scrolled = (event: Event) => {
      if (!opener || !(event.target instanceof Node)) return onClose();
      if (event.target.contains(opener)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    };
  }, [onClose, opener]);

  const dismiss = () => {
    onClose();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  const choose = (item: MenuItem, index: number) => {
    if (!enabled(item)) return;
    if (item.kind === "more") return setPath([...path, index]);
    if (item.kind === "separator" || item.kind === "heading") return;
    // Focus goes back first, so an action may move it on, as Rename does.
    dismiss();
    item.run();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    event.stopPropagation();
    const rows = [
      ...(box.current?.querySelectorAll<HTMLElement>(
        '[role^="menuitem"]:not([aria-disabled])',
      ) ?? []),
    ];
    const now = rows.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      rows[(index + rows.length) % rows.length]?.focus();
    };
    if (event.key === "ArrowDown") return go(now + 1);
    if (event.key === "ArrowUp") return go(now < 0 ? -1 : now - 1);
    if (event.key === "Home") return go(0);
    if (event.key === "End") return go(-1);
    if (event.key === "Tab") {
      event.preventDefault();
      return dismiss();
    }
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      if (event.key === "ArrowLeft" && path.length === 0) return;
      event.preventDefault();
      if (path.length > 0) setPath(path.slice(0, -1));
      else dismiss();
      return;
    }
    if (event.key === "ArrowRight") {
      const row = rows[now];
      if (row?.getAttribute("aria-haspopup")) {
        event.preventDefault();
        row.click();
      }
      return;
    }
    if (event.key.length === 1 && event.key !== " " && !event.metaKey) {
      const time = Date.now();
      const text =
        (time - typed.current.at < 600 ? typed.current.text : "") +
        event.key.toLowerCase();
      typed.current = { text, at: time };
      const from = text.length === 1 ? now + 1 : Math.max(now, 0);
      const found = [...rows.slice(from), ...rows.slice(0, from)].find((row) =>
        row
          .querySelector(".menu-label")
          ?.textContent?.toLowerCase()
          .startsWith(text),
      );
      found?.focus();
    }
  };

  return createPortal(
    <div
      ref={box}
      className="menu"
      role="menu"
      tabIndex={-1}
      aria-label={heading || label}
      style={{ left: place.x, top: place.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      // React bubbles through portals: keep the row underneath out of it.
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {path.length > 0 && (
        <>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => setPath(path.slice(0, -1))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span className="menu-label">{heading}</span>
          </button>
          <div className="menu-separator" />
        </>
      )}
      {shown.map((item, i) => {
        if (item.kind === "separator")
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: separators have no name, and the list never reorders while open
            <div key={`separator-${i}`} className="menu-separator" />
          );
        if (item.kind === "heading")
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: two books can share a name, and the list never reorders while open
            <div key={`heading-${i}`} className="menu-heading">
              {item.label}
            </div>
          );
        const Icon = item.icon;
        const choice = item.kind !== "more" && item.checked !== undefined;
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: two chapters can share a name, and the list never reorders while open
            key={i}
            type="button"
            {...(choice
              ? { role: "menuitemradio", "aria-checked": item.checked }
              : { role: "menuitem" })}
            aria-haspopup={item.kind === "more" ? "menu" : undefined}
            aria-disabled={item.disabled || undefined}
            data-danger={(item.kind !== "more" && item.danger) || undefined}
            className="menu-item"
            tabIndex={-1}
            onPointerMove={(event) => {
              if (!item.disabled)
                event.currentTarget.focus({ preventScroll: true });
            }}
            onClick={() => choose(item, i)}
          >
            {icons && Icon && <Icon size={16} aria-hidden="true" />}
            <span className="menu-label">{item.label}</span>
            {item.kind !== "more" && item.shortcut && (
              <span className="menu-shortcut" aria-hidden="true">
                {item.shortcut}
              </span>
            )}
            {item.kind !== "more" && item.checked && (
              <Check size={16} aria-hidden="true" />
            )}
            {item.kind === "more" && (
              <ChevronRight size={16} aria-hidden="true" />
            )}
          </button>
        );
      })}
    </div>,
    opener?.closest("dialog[open]") ?? document.body,
  );
}

/** A control that opens a menu under itself: "⋯" unless told otherwise. */
export function MenuButton({
  label,
  items,
  icon: Icon = Ellipsis,
  className = "icon-button",
  disabled = false,
  tabIndex,
  title,
  children,
}: {
  /** What the menu is for, read out and shown as a tooltip. */
  label: string;
  items: () => readonly MenuItem[];
  icon?: Icon;
  className?: string;
  disabled?: boolean;
  tabIndex?: number;
  /** A tooltip for a button whose words a narrow page hides. */
  title?: string;
  /** Words beside the icon; without them it is an icon button. */
  children?: ReactNode;
}) {
  const menu = useMenu();
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label}
        title={children ? title : label}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        disabled={disabled}
        tabIndex={tabIndex}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          menu.openUnder(event.currentTarget, label, items());
        }}
      >
        <Icon size={16} aria-hidden="true" />
        {children}
      </button>
      {menu.node}
    </>
  );
}

/** Shortcuts as this machine writes them. */
export const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iP(hone|ad)/.test(navigator.platform);
export const keys = (mac: string, other: string) => (isMac ? mac : other);
