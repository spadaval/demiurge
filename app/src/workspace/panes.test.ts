import { describe, expect, test } from "bun:test";
import {
  activeTab,
  closeTabInPanes,
  dragDivider,
  fitPaneWidths,
  focusPane,
  type KeyValueStore,
  keepTab,
  loadTabs,
  mergePanes,
  moveTab,
  NO_PANES,
  openTabInPane,
  openToSide,
  PANE_MIN_WIDTH,
  type PanesState,
  paneBeside,
  panesFit,
  paneWidths,
  resizePanes,
  saveTabs,
  selectTab,
  splitRight,
  transferTab,
  worldTab,
} from "./tabs";

function memoryKeyValue(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** a and b open in the one pane, b active. */
function twoTabs(): PanesState {
  const first = keepTab(openTabInPane(NO_PANES, "a"), "a");
  return keepTab(openTabInPane(first, "b"), "b");
}

describe("panes", () => {
  test("split right opens the active tab in a new pane, which takes half the width and focus", () => {
    const split = splitRight(twoTabs());
    expect(split.panes.map((p) => [p.id, p.open, p.active, p.size])).toEqual([
      ["p1", ["a", "b"], "b", 0.5],
      ["p2", ["b"], "b", 0.5],
    ]);
    expect(split.activePaneId).toBe("p2");
    expect(activeTab(split)).toBe("b");
    // A pane with nothing active doesn't split.
    expect(splitRight(NO_PANES)).toBe(NO_PANES);
  });

  test("open to the side: the pane to the right, else the left, else a split, else the same pane", () => {
    // One pane with room for two: it splits, and the new pane holds only the tab.
    const split = openToSide(twoTabs(), "t", { canSplit: true });
    expect(split.panes.map((p) => [p.id, p.open, p.active, p.size])).toEqual([
      ["p1", ["a", "b"], "b", 0.5],
      ["p2", ["t"], "t", 0.5],
    ]);
    expect(split.activePaneId).toBe("p2");
    // One pane with no room: the same pane.
    const same = openToSide(twoTabs(), "t", { canSplit: false });
    expect(same.panes.map((p) => [p.open, p.active])).toEqual([
      [["a", "b", "t"], "t"],
    ]);
    // From the left pane, into the pane to its right, which takes focus.
    const three = splitRight(splitRight(twoTabs()), "p1");
    expect(three.panes.map((p) => p.id)).toEqual(["p1", "p3", "p2"]);
    const right = openToSide(three, "u", { paneId: "p1", canSplit: true });
    expect(right.activePaneId).toBe("p3");
    expect(right.panes[1]?.open).toEqual(["b", "u"]);
    expect(right.panes).toHaveLength(3);
    // From the rightmost pane, into the pane to its left.
    expect(paneBeside(three, "p2")).toBe("p3");
    const left = openToSide(three, "u", { paneId: "p2", canSplit: true });
    expect(left.activePaneId).toBe("p3");
    expect(left.panes[1]?.active).toBe("u");
    // A pane already holding the tab brings it forward, not a second copy.
    const again = openToSide(focusPane(right, "p1"), "u", {
      paneId: "p1",
      canSplit: true,
    });
    expect(again.panes[1]?.open).toEqual(["b", "u"]);
    expect(paneBeside(NO_PANES)).toBeNull();
  });

  test("opening goes to the focused pane; focus moves between panes", () => {
    let state = openTabInPane(splitRight(twoTabs()), "c");
    expect(state.panes[1]?.open).toEqual(["b", "c"]);
    state = focusPane(state, "p1");
    expect(activeTab(state)).toBe("b");
    state = openTabInPane(state, "d");
    expect(state.panes[0]?.open).toEqual(["a", "b", "d"]);
    expect(focusPane(state, "nope")).toBe(state);
  });

  test("a background open never changes what a pane shows", () => {
    const state = twoTabs();
    expect(openTabInPane(state, "a", { background: true })).toBe(state);
    const added = openTabInPane(state, "z", { background: true });
    expect(added.panes[0]).toMatchObject({
      open: ["a", "b", "z"],
      active: "b",
    });
  });

  test("selecting a tab focuses the pane that holds it", () => {
    const state = openTabInPane(splitRight(twoTabs()), "c");
    const selected = selectTab(state, "a");
    expect(selected.activePaneId).toBe("p1");
    expect(activeTab(selected)).toBe("a");
    // Held by the focused pane: stays there.
    expect(selectTab(state, "b").activePaneId).toBe("p2");
  });

  test("closing a pane's last tab closes the pane; its neighbour takes the width and focus", () => {
    const split = splitRight(twoTabs());
    const closed = closeTabInPanes(split, "b", "p2");
    expect(closed.panes.map((p) => [p.id, p.open, p.size])).toEqual([
      ["p1", ["a", "b"], 1],
    ]);
    expect(closed.activePaneId).toBe("p1");
    // With no pane given, a tab closes everywhere; the last pane stays.
    const everywhere = closeTabInPanes(split, "b");
    expect(everywhere.panes).toHaveLength(1);
    expect(mergePanes(everywhere)).toEqual({ open: ["a"], active: "a" });
    expect(closeTabInPanes(closeTabInPanes(everywhere, "a"), "x")).toEqual(
      NO_PANES,
    );
  });

  test("the leftmost pane's width goes to its right neighbour when it closes", () => {
    const state = resizePanes(splitRight(twoTabs()), [3, 1]);
    const closed = closeTabInPanes(focusPane(state, "p1"), "a", "p1");
    const again = closeTabInPanes(closed, "b", "p1");
    expect(again.panes.map((p) => [p.id, p.size])).toEqual([["p2", 4]]);
    expect(again.activePaneId).toBe("p2");
  });

  test("the next page replaces the preview in its slot even after selecting a kept tab", () => {
    let state = openTabInPane(selectTab(twoTabs(), "a"), worldTab("cast"));
    state = selectTab(state, "b");
    expect(state.panes[0]?.preview).toBe(worldTab("cast"));
    state = openTabInPane(state, "c");
    expect(state.panes[0]).toMatchObject({
      open: ["a", "c", "b"],
      active: "c",
      preview: "c",
    });
    state = keepTab(state, "c");
    state = openTabInPane(state, worldTab("event:wreck"));
    expect(state.panes[0]?.open).toEqual([
      "a",
      "c",
      worldTab("event:wreck"),
      "b",
    ]);
    expect(
      closeTabInPanes(state, worldTab("event:wreck")).panes[0]?.preview,
    ).toBeUndefined();
  });

  test("each pane restores its own preview and moving it keeps it", () => {
    const store = memoryKeyValue();
    const left = openTabInPane(twoTabs(), "c");
    const split = openToSide(left, "d", { canSplit: true });
    saveTabs(store, "w", split);
    const restored = loadTabs(store, "w");
    expect(restored.panes.map((p) => p.preview)).toEqual(["c", "d"]);
    const moved = transferTab(restored, {
      from: "p1",
      to: "p2",
      id: "c",
      slot: 0,
    });
    expect(moved.panes.map((p) => p.preview)).toEqual([undefined, "d"]);
    expect(openTabInPane(moved, "e").panes[1]?.open).toEqual(["c", "e"]);
    expect(moveTab(left, "p1", "c", 0).panes[0]?.preview).toBeUndefined();
  });

  test("merged, the panes read as one group: left pane's tabs first, the focused pane's active tab active", () => {
    const state = openTabInPane(splitRight(twoTabs()), "c");
    expect(mergePanes(state)).toEqual({ open: ["a", "b", "c"], active: "c" });
  });

  test("resizing sets weights; dragging a divider stops at 420px", () => {
    const state = splitRight(twoTabs());
    expect(resizePanes(state, [1])).toBe(state);
    expect(resizePanes(state, [1, -1])).toBe(state);
    expect(resizePanes(state, [2, 1]).panes.map((p) => p.size)).toEqual([2, 1]);

    expect(paneWidths([1, 1], 1201)).toEqual([600, 600]);
    expect(dragDivider([1, 1], 0, 100, 1201)).toEqual([700, 500]);
    expect(dragDivider([1, 1], 0, 500, 1201)).toEqual([
      1200 - PANE_MIN_WIDTH,
      PANE_MIN_WIDTH,
    ]);
    expect(dragDivider([1, 1], 0, -500, 1201)).toEqual([
      PANE_MIN_WIDTH,
      1200 - PANE_MIN_WIDTH,
    ]);
  });

  test("panes are shown at 420px or more whatever their saved weights", () => {
    // Split twice from the right: weights halve to an eighth.
    const widths = fitPaneWidths([0.5, 0.25, 0.125, 0.125], 2259);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(PANE_MIN_WIDTH);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(2256);
    expect(widths[0]).toBeGreaterThan(widths[1] ?? 0);
    // Dragged to the minimum at 2260px, then the window narrows.
    expect(fitPaneWidths([1839, 420], 1300)).toEqual([879, PANE_MIN_WIDTH]);
    // Weights that already fit are kept.
    expect(fitPaneWidths([1, 1], 1201)).toEqual([600, 600]);
    // Too narrow for all (shown merged): by weight alone.
    expect(fitPaneWidths([1, 1], 801)).toEqual([400, 400]);
  });

  test("panes fit when each can be 420px; one pane always fits", () => {
    expect(panesFit(1, 300)).toBe(true);
    expect(panesFit(2, 841)).toBe(true);
    expect(panesFit(2, 840)).toBe(false);
    expect(panesFit(3, 0)).toBe(true);
  });
});

describe("pane persistence", () => {
  test("panes, their tabs, focus and sizes survive a reload", () => {
    const store = memoryKeyValue();
    const state = resizePanes(splitRight(twoTabs()), [700, 500]);
    saveTabs(store, "w1", state);
    expect(loadTabs(store, "w1")).toEqual(state);
    // The merged group is written too, for a tab running an older build.
    const saved = JSON.parse(store.getItem("worldcrafter:w1:tabs") ?? "null");
    expect(saved).toMatchObject({ open: ["a", "b"], active: "b" });
  });

  test("tabs saved before panes load as one pane", () => {
    const store = memoryKeyValue();
    store.setItem(
      "worldcrafter:w1:tabs",
      JSON.stringify({ open: ["a", "b"], active: "b" }),
    );
    expect(loadTabs(store, "w1")).toEqual({
      panes: [{ id: "p1", open: ["a", "b"], active: "b", size: 1 }],
      activePaneId: "p1",
    });
  });

  test("broken panes are repaired: empty panes dropped, bad sizes and focus reset", () => {
    const store = memoryKeyValue();
    store.setItem(
      "worldcrafter:w1:tabs",
      JSON.stringify({
        panes: [
          { id: "x", open: [], active: null, size: 1 },
          { id: "y", open: ["a", "a", 4], active: "zz", size: -2 },
          "junk",
          { id: "y", open: ["b"], active: "b", size: 2 },
        ],
        activePaneId: "gone",
      }),
    );
    const loaded = loadTabs(store, "w1");
    expect(loaded.panes.map((p) => [p.open, p.active, p.size])).toEqual([
      [["a"], "a", 1],
      [["b"], "b", 2],
    ]);
    expect(new Set(loaded.panes.map((p) => p.id)).size).toBe(2);
    expect(loaded.activePaneId).toBe("y");
    store.setItem("worldcrafter:w1:tabs", JSON.stringify({ panes: [] }));
    expect(loadTabs(store, "w1")).toEqual(NO_PANES);
  });
});

test("moving a tab preserves its focus, the other pane and persisted order", () => {
  const before = splitRight(twoTabs());
  const after = moveTab(before, "p1", "a", 1);
  expect(after.panes[0]?.open).toEqual(["b", "a"]);
  expect(after.panes[0]?.active).toBe(before.panes[0]?.active ?? null);
  expect(after.panes[1]).toEqual(before.panes[1]);
  expect(activeTab(after)).toBe(activeTab(before));
  const store = memoryKeyValue();
  saveTabs(store, "world", after);
  expect(loadTabs(store, "world")).toEqual(after);
  expect(moveTab(after, "p1", "a", -1)).toBe(after);
  expect(moveTab(after, "p1", "missing", 0)).toBe(after);
});

test("dragging between panes moves the tab once and collapses an emptied pane", () => {
  const start = splitRight(twoTabs());
  const next = transferTab(start, { id: "a", from: "p1", to: "p2", slot: 0 });
  expect(next.panes.map((p) => p.open)).toEqual([["b"], ["a", "b"]]);
  expect(activeTab(next)).toBe("a");
  const last = transferTab(next, { id: "b", from: "p1", to: "p2", slot: 0 });
  expect(last.panes.map((p) => p.open)).toEqual([["b", "a"]]);
  expect(activeTab(last)).toBe("b");
  expect(
    transferTab(last, { id: "a", from: "p2", to: "missing", slot: 1 }),
  ).toBe(last);
});

test("dropping a tab on a pane edge splits off that tab and preserves the other one", () => {
  const split = transferTab(twoTabs(), {
    id: "a",
    from: "p1",
    to: "p1",
    slot: "split",
  });
  expect(split.panes.map((p) => p.open)).toEqual([["b"], ["a"]]);
  expect(activeTab(split)).toBe("a");
  expect(
    transferTab(split, { id: "a", from: "p2", to: "p2", slot: "split" }),
  ).toBe(split);
});
