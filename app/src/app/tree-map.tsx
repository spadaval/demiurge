/**
 * Draws a tree of boxes that can be panned, zoomed, folded and walked
 * through (DESIGN.md, Story trees). It is told what the boxes say and where
 * they go (`trees/layout.ts` decides that), and knows nothing about stories.
 *
 * Panning is the browser's own scrolling, so touch, trackpads, scrollbars
 * and momentum work as they do anywhere. To a screen reader it is an ARIA
 * tree that runs across: Down goes in, Up goes out, Left and Right move
 * along a row, which is also where the boxes are.
 */

import { LocateFixed, Maximize, Minus, Plus } from "lucide-react";
import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { LayoutSize, TreeLayout } from "~/trees/layout";
import { type MenuItem, useMenu } from "./menu";
import "./tree-map.css";

export interface MapItem {
  readonly id: string;
  readonly parent: string | null;
  readonly name: string;
  /** A quieter second line. */
  readonly hint: string;
  /** Something about it needs saying: `hint` is that, not a taste of it. */
  readonly notable: boolean;
  readonly onPath: boolean;
  /** Its place among its siblings, from 1, and how many there are. */
  readonly position: number;
  readonly siblings: number;
  /** How many boxes are below it, folded away or not. */
  readonly below: number;
  readonly folded: boolean;
}

interface TreeMapProps {
  readonly label: string;
  /** What shows: each after its parent, siblings in order. */
  readonly items: readonly MapItem[];
  readonly layout: TreeLayout;
  readonly size: LayoutSize;
  readonly current: string | null;
  readonly onGo: (id: string) => void;
  /** Enter or a double click: read it. */
  readonly onOpen: (id: string) => void;
  readonly onFold: (id: string, folded: boolean) => void;
  readonly onRename?: ((id: string) => void) | undefined;
  readonly onRemove?: ((id: string) => void) | undefined;
  /** A box's own menu, on a right click or the Menu key. */
  readonly menuFor: (id: string) => readonly MenuItem[];
}

/** Around the drawing, so the outermost boxes aren't against the edge. */
const MARGIN = 40;
const MOST = 2;
/** Below this the second line goes and names are set larger. */
const FAR = 0.6;
/** Below this no name can be read, and the boxes are only a shape. */
const SHAPE = 0.25;
/** A press that moves further than this is a drag. */
const DRAG = 4;

export function TreeMap({
  label,
  items,
  layout,
  size,
  current,
  onGo,
  onOpen,
  onFold,
  onRename,
  onRemove,
  menuFor,
}: TreeMapProps) {
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const scaleNow = useRef(scale);
  scaleNow.current = scale;

  /** The box that takes the focus: the current one, or what it is folded in. */
  const byId = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const stop =
    current !== null && byId.has(current)
      ? current
      : (items.filter(({ onPath }) => onPath).at(-1)?.id ??
        items[0]?.id ??
        null);
  const boxOf = (id: string) =>
    canvas.current?.querySelector<HTMLElement>(
      `[data-id="${CSS.escape(id)}"]`,
    ) ?? null;

  // ---------------------------------------------------------------- zoom

  /** The scale at which the whole tree shows. */
  const fitting = () => {
    const box = view.current;
    if (!box || layout.width === 0) return 1;
    return Math.min(
      1,
      (box.clientWidth - 2 * MARGIN) / layout.width,
      (box.clientHeight - 2 * MARGIN) / layout.height,
    );
  };

  /** Zooms, leaving what is at `at` (or the middle) where it is. */
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const box = view.current;
    const drawing = canvas.current;
    if (!box || !drawing) return;
    const least = Math.min(SHAPE, Math.max(0.005, fitting()));
    const to = Math.min(MOST, Math.max(least, next));
    const from = scaleNow.current;
    const frame = box.getBoundingClientRect();
    const x = at?.x ?? frame.left + box.clientWidth / 2;
    const y = at?.y ?? frame.top + box.clientHeight / 2;
    const before = drawing.getBoundingClientRect();
    flushSync(() => setScale(to));
    const after = drawing.getBoundingClientRect();
    box.scrollLeft += after.left + ((x - before.left) / from) * to - x;
    box.scrollTop += after.top + ((y - before.top) / from) * to - y;
  };
  const zoomBy = (factor: number) => zoomTo(scaleNow.current * factor);
  const fit = () => {
    zoomTo(fitting());
    const box = view.current;
    if (!box) return;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = 0;
  };

  // The browser zooms the whole page on these unless they are taken here,
  // which React's passive listeners can't do.
  const zoom = useRef(zoomTo);
  zoom.current = zoomTo;
  useEffect(() => {
    const box = view.current;
    if (!box) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const by = Math.max(-60, Math.min(60, event.deltaY * lines));
      zoom.current(scaleNow.current * Math.exp(-by / 200), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    let pinch: { readonly apart: number; readonly scale: number } | null = null;
    const fingers = ({ touches: [a, b] }: TouchEvent) =>
      a && b
        ? {
            apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
            x: (a.clientX + b.clientX) / 2,
            y: (a.clientY + b.clientY) / 2,
          }
        : null;
    const touch = (event: TouchEvent) => {
      const now = event.touches.length === 2 ? fingers(event) : null;
      if (!now) {
        pinch = null;
        return;
      }
      event.preventDefault();
      if (!pinch) pinch = { apart: now.apart || 1, scale: scaleNow.current };
      else zoom.current((pinch.scale * now.apart) / pinch.apart, now);
    };
    box.addEventListener("wheel", wheel, { passive: false });
    const touches = ["touchstart", "touchmove", "touchend", "touchcancel"];
    for (const type of touches)
      box.addEventListener(type as "touchmove", touch, { passive: false });
    return () => {
      box.removeEventListener("wheel", wheel);
      for (const type of touches)
        box.removeEventListener(type as "touchmove", touch);
    };
  }, []);

  // ------------------------------------------------------------- in view

  const reveal = (centre: boolean) => {
    const box = view.current;
    const target = stop === null ? null : boxOf(stop);
    if (!box || !target || box.clientWidth === 0) return;
    const frame = box.getBoundingClientRect();
    const at = target.getBoundingClientRect();
    if (centre) {
      box.scrollLeft +=
        at.left + at.width / 2 - (frame.left + box.clientWidth / 2);
      box.scrollTop +=
        at.top + at.height / 2 - (frame.top + box.clientHeight / 2);
      return;
    }
    const over = (start: number, end: number, from: number, room: number) =>
      start < from + 16
        ? start - from - 16
        : end > from + room - 16
          ? end - (from + room - 16)
          : 0;
    box.scrollLeft += over(at.left, at.right, frame.left, box.clientWidth);
    // The fold hangs below the box.
    box.scrollTop += over(at.top, at.bottom + 14, frame.top, box.clientHeight);
  };
  /** A box to leave where it is on the screen while the others move. */
  const held = useRef<{ id: string; left: number; top: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what move the current box
  useLayoutEffect(() => {
    const box = view.current;
    const hold = held.current;
    held.current = null;
    const target = hold && boxOf(hold.id);
    if (box && hold && target) {
      const at = target.getBoundingClientRect();
      box.scrollLeft += at.left - hold.left;
      box.scrollTop += at.top - hold.top;
    } else reveal(false);
  }, [stop, layout]);
  // It has no size while the page shows its other view, and opens with the
  // current box in the middle each time it gets one.
  const revealNow = useRef(reveal);
  revealNow.current = reveal;
  useEffect(() => {
    const box = view.current;
    if (!box) return;
    let shown = false;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth > 0 && !shown) revealNow.current(true);
      shown = box.clientWidth > 0;
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // -------------------------------------------------------------- pointer

  const drag = useRef<{
    readonly x: number;
    readonly y: number;
    readonly left: number;
    readonly top: number;
    moved: boolean;
  } | null>(null);
  /** The click that ends a drag chooses nothing. */
  const dragged = useRef(false);
  const press = (event: ReactPointerEvent) => {
    dragged.current = false;
    // Touch already pans by scrolling.
    const box = view.current;
    if (event.pointerType !== "mouse" || event.button !== 0 || !box) return;
    const frame = box.getBoundingClientRect();
    // A press on a scrollbar is the scrollbar's.
    if (
      event.clientX - frame.left > box.clientWidth ||
      event.clientY - frame.top > box.clientHeight
    )
      return;
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    };
  };
  const move = (event: ReactPointerEvent) => {
    const from = drag.current;
    const box = view.current;
    if (!from || !box) return;
    const x = event.clientX - from.x;
    const y = event.clientY - from.y;
    if (!from.moved) {
      if (Math.hypot(x, y) <= DRAG) return;
      from.moved = true;
      box.setPointerCapture(event.pointerId);
    }
    box.scrollLeft = from.left - x;
    box.scrollTop = from.top - y;
  };
  const release = () => {
    dragged.current = drag.current?.moved ?? false;
    drag.current = null;
  };

  const fold = (item: MapItem) => {
    const at = boxOf(item.id)?.getBoundingClientRect();
    if (at) held.current = { id: item.id, left: at.left, top: at.top };
    onFold(item.id, !item.folded);
  };
  const itemAt = (target: EventTarget) => {
    const id =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-id]")?.dataset.id
        : undefined;
    return id === undefined ? undefined : byId.get(id);
  };
  const click = (target: EventTarget) => {
    const item = itemAt(target);
    if (dragged.current || !item) return;
    if (target instanceof Element && target.closest("[data-fold]"))
      return fold(item);
    boxOf(item.id)?.focus({ preventScroll: true });
    onGo(item.id);
  };

  // ------------------------------------------------------------- keyboard

  const keyDown = (event: ReactKeyboardEvent) => {
    const item = itemAt(event.target);
    if (!item || event.ctrlKey || event.metaKey || event.altKey) return;
    const go = (next: MapItem | undefined) => {
      if (!next) return;
      boxOf(next.id)?.focus({ preventScroll: true });
      onGo(next.id);
    };
    const at = items.indexOf(item);
    const row = layout.at.get(item.id)?.depth;
    const inRow = ({ id }: MapItem) => layout.at.get(id)?.depth === row;
    switch (event.key) {
      case "ArrowDown":
        if (item.folded) fold(item);
        else go(items.find(({ parent }) => parent === item.id));
        break;
      case "ArrowUp":
        if (item.parent !== null) go(byId.get(item.parent));
        break;
      case "ArrowRight":
        go(items.slice(at + 1).find(inRow));
        break;
      case "ArrowLeft":
        go(items.slice(0, at).filter(inRow).at(-1));
        break;
      case "Home":
        go(items[0]);
        break;
      case "End":
        go(items.at(-1));
        break;
      case " ":
        if (item.below > 0) fold(item);
        break;
      case "Enter":
        onOpen(item.id);
        break;
      case "F2":
        onRename?.(item.id);
        break;
      case "Delete":
        onRemove?.(item.id);
        break;
      case "+":
      case "=":
        zoomBy(1.25);
        break;
      case "-":
        zoomBy(0.8);
        break;
      case "0":
        fit();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // ----------------------------------------------------------------- menu

  const menu = useMenu();
  // One function for the map's life: a new one would draw every box again.
  const itemsNow = useRef(menuFor);
  itemsNow.current = menuFor;
  const contextNow = useRef(menu.context);
  contextNow.current = menu.context;
  const contextOf = useRef((id: string, name: string) =>
    contextNow.current(`Actions for ${name}`, () => itemsNow.current(id)),
  ).current;

  // -------------------------------------------------------------- drawing

  const [lines, trail] = useMemo(
    () => edges(items, layout, size),
    [items, layout, size],
  );
  const drawn = useMemo(
    () =>
      items.map((item) => {
        const place = layout.at.get(item.id);
        return place ? (
          <Box
            key={item.id}
            {...item}
            x={place.x}
            y={place.y}
            level={place.depth + 1}
            width={size.width}
            height={size.height}
            current={item.id === current}
            stop={item.id === stop}
            contextOf={contextOf}
          />
        ) : null;
      }),
    [items, layout, size, current, stop, contextOf],
  );
  return (
    <div className="tree-map">
      <div className="tree-map-tools">
        <Tool label="Zoom out" onPress={() => zoomBy(0.8)}>
          <Minus size={16} aria-hidden="true" />
        </Tool>
        <button
          type="button"
          className="tree-map-scale"
          aria-label={`Zoom ${percent(scale)}. Set to 100%`}
          title="Set to 100%"
          onClick={() => zoomTo(1)}
        >
          {percent(scale)}
        </button>
        <Tool label="Zoom in" onPress={() => zoomBy(1.25)}>
          <Plus size={16} aria-hidden="true" />
        </Tool>
        <Tool label="Show the whole tree" onPress={fit}>
          <Maximize size={16} aria-hidden="true" />
        </Tool>
        {current !== null && (
          <Tool label="Where I am" onPress={() => reveal(true)}>
            <LocateFixed size={16} aria-hidden="true" />
          </Tool>
        )}
      </div>
      <div
        ref={view}
        className="tree-map-view"
        role="tree"
        aria-label={label}
        aria-orientation="horizontal"
        // Only its boxes take the focus.
        tabIndex={-1}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onClick={(event) => click(event.target)}
        onDoubleClick={(event) => {
          const item = itemAt(event.target);
          const folds =
            event.target instanceof Element &&
            event.target.closest("[data-fold]");
          if (item && !folds) onOpen(item.id);
        }}
        onKeyDown={keyDown}
      >
        <div
          className="tree-map-room"
          role="presentation"
          style={{
            width: layout.width * scale + 2 * MARGIN,
            height: layout.height * scale + 2 * MARGIN,
          }}
        >
          <div
            ref={canvas}
            className="tree-map-canvas"
            role="presentation"
            data-zoom={scale < SHAPE ? "shape" : scale < FAR ? "far" : "near"}
            style={{
              left: MARGIN,
              top: MARGIN,
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
            }}
          >
            <svg
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
              focusable="false"
            >
              <path d={lines} />
              <path d={trail} data-trail="" />
            </svg>
            {drawn}
          </div>
        </div>
      </div>
      {menu.node}
    </div>
  );
}

const percent = (scale: number) =>
  `${scale < 0.1 ? (scale * 100).toFixed(1) : Math.round(scale * 100)}%`;

function Tool({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

/** The lines between boxes, and those of the current path. */
function edges(
  items: readonly MapItem[],
  { at }: TreeLayout,
  { width, height, drop }: LayoutSize,
): readonly [string, string] {
  const all: string[] = [];
  const trail: string[] = [];
  for (const { id, parent, onPath } of items) {
    const from = parent === null ? undefined : at.get(parent);
    const to = at.get(id);
    if (!from || !to) continue;
    const line = `M${from.x + width / 2} ${from.y + height}v${drop / 2}H${to.x + width / 2}v${drop / 2}`;
    (onPath ? trail : all).push(line);
  }
  return [all.join(""), trail.join("")];
}

const Box = memo(function Box({
  id,
  name,
  hint,
  notable,
  onPath,
  position,
  siblings,
  below,
  folded,
  x,
  y,
  level,
  width,
  height,
  current,
  stop,
  contextOf,
}: MapItem & {
  x: number;
  y: number;
  level: number;
  width: number;
  height: number;
  current: boolean;
  stop: boolean;
  contextOf: (
    id: string,
    name: string,
  ) => ReturnType<ReturnType<typeof useMenu>["context"]>;
}) {
  const here = onPath && !current;
  return (
    <div
      role="treeitem"
      className="tree-map-box"
      data-id={id}
      data-path={onPath ? "" : undefined}
      data-current={current ? "" : undefined}
      tabIndex={stop ? 0 : -1}
      aria-level={level}
      aria-posinset={position}
      aria-setsize={siblings}
      aria-selected={current}
      aria-expanded={below > 0 ? !folded : undefined}
      aria-label={[
        name,
        hint,
        here ? (folded ? "You are inside this fold" : "On your path") : "",
        folded ? `${below} folded away` : "",
      ]
        .map((part) => part.replace(/[.\s]+$/, ""))
        .filter((part) => part !== "")
        .join(". ")}
      style={{ transform: `translate(${x}px, ${y}px)`, width, height }}
      {...contextOf(id, name)}
    >
      <span className="tree-map-name">{name}</span>
      {hint && (
        <span className="tree-map-hint" data-notable={notable ? "" : undefined}>
          {hint}
        </span>
      )}
      {below > 0 && (
        // The keyboard and screen readers fold with the box itself.
        <span
          className="tree-map-fold"
          data-fold=""
          data-folded={folded ? "" : undefined}
          aria-hidden="true"
          title={folded ? `Unfold ${below} below` : "Fold"}
        >
          {folded ? `+${below}` : "−"}
        </span>
      )}
    </div>
  );
});
