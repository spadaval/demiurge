import { describe, expect, test } from "bun:test";
import {
  closedSince,
  closeTab,
  type KeyValueStore,
  keepTab,
  loadTabs,
  moveTab,
  NO_TABS,
  openTab,
  replaceTab,
  restoreTab,
  SCRATCHPAD_TAB,
  saveTabs,
  type TabsState,
  worldTab,
} from "./tabs";

function memoryKeyValue(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** a and b open, b active, neither a preview. */
function twoTabs(): TabsState {
  const first = keepTab(openTab(NO_TABS, "a"), "a");
  return keepTab(openTab(first, "b"), "b");
}

/** What a build of any age left under the world's key, as it loads now. */
function load(saved: unknown): TabsState {
  const store = memoryKeyValue();
  store.setItem("worldcrafter:w1:tabs", JSON.stringify(saved));
  return loadTabs(store, "w1");
}

describe("tabs", () => {
  test("a new page opens right of the active tab; an open one is brought forward", () => {
    const state = openTab(openTab(twoTabs(), "a"), "c");
    expect(state).toEqual({
      open: ["a", "c", "b"],
      active: "c",
      preview: "c",
    });
    expect(openTab(state, "b")).toMatchObject({
      open: ["a", "c", "b"],
      active: "b",
    });
    expect(openTab(state, "c")).toBe(state);
  });

  test("a tab opened in the background is kept, and leaves the page and its preview alone", () => {
    const state = openTab(twoTabs(), "p");
    expect(openTab(state, "a", { background: true })).toBe(state);
    expect(openTab(state, "z", { background: true })).toEqual({
      open: ["a", "b", "p", "z"],
      active: "p",
      preview: "p",
    });
    // With nothing open there is no page to leave.
    expect(openTab(NO_TABS, "z", { background: true }).active).toBe("z");
  });

  test("the next page replaces the preview in its slot even after selecting a kept tab", () => {
    let state = openTab(openTab(twoTabs(), "a"), worldTab("timeline"));
    state = openTab(state, "b");
    expect(state.preview).toBe(worldTab("timeline"));
    state = openTab(state, "c");
    expect(state).toEqual({
      open: ["a", "c", "b"],
      active: "c",
      preview: "c",
    });
    state = openTab(keepTab(state, "c"), worldTab("event:wreck"));
    expect(state.open).toEqual(["a", "c", worldTab("event:wreck"), "b"]);
    expect(closeTab(state, worldTab("event:wreck")).preview).toBeUndefined();
  });

  test("closing the active tab shows its right neighbour, else its left, else nothing", () => {
    const three = keepTab(openTab(openTab(twoTabs(), "a"), "m"), "m");
    const right = closeTab(three, "m");
    expect(right).toMatchObject({ open: ["a", "b"], active: "b" });
    const left = closeTab(right, "b");
    expect(left).toMatchObject({ open: ["a"], active: "a" });
    expect(closeTab(left, "a")).toEqual(NO_TABS);
    expect(closeTab(left, "x")).toBe(left);
    // Closing another tab leaves the page.
    expect(closeTab(three, "a").active).toBe("m");
  });

  test("moving a tab keeps it and changes only the order", () => {
    const before = openTab(twoTabs(), "c");
    const after = moveTab(before, "c", 0);
    expect(after).toEqual({ open: ["c", "a", "b"], active: "c" });
    for (const [id, index] of [
      ["a", -1],
      ["a", 3],
      ["a", 0.5],
      ["missing", 0],
    ] as const)
      expect(moveTab(before, id, index)).toBe(before);
  });

  test("a closed tab goes back where it stood, and shows if it did", () => {
    const before = twoTabs();
    const after = closeTab(before, "b");
    const places = closedSince(before, after, ["a", "b", "x"]);
    expect(places).toEqual([{ id: "b", index: 1, active: true }]);
    const [place] = places;
    if (!place) throw new Error("b closed");
    expect(restoreTab(after, place)).toMatchObject(before);
    expect(restoreTab(after, place, true)).toMatchObject({
      open: ["a", "b"],
      active: "a",
    });
    // Opened again meanwhile: it stays where it is.
    const reopened = moveTab(openTab(after, "b"), "b", 0);
    expect(restoreTab(reopened, place).open).toEqual(["b", "a"]);
  });

  test("replacing a tab keeps its place", () => {
    const state = twoTabs();
    expect(replaceTab(state, "a", "c")).toMatchObject({
      open: ["c", "b"],
      active: "b",
    });
    // The other page is open already: it is shown, and the first one goes.
    expect(replaceTab(state, "b", "a")).toMatchObject({
      open: ["a"],
      active: "a",
    });
    // In the background, what is on screen stays.
    expect(replaceTab(openTab(state, "c"), "b", "a")).toMatchObject({
      open: ["a", "c"],
      active: "c",
      preview: "c",
    });
  });
});

describe("saved tabs", () => {
  test("the tabs, the active one and the preview survive a reload", () => {
    const store = memoryKeyValue();
    const state = openTab(twoTabs(), "c");
    saveTabs(store, "w1", state);
    expect(loadTabs(store, "w1")).toEqual(state);
    expect(store.getItem("worldcrafter:w1:tabs")).not.toBeNull();
    expect(loadTabs(store, "w2")).toEqual(NO_TABS);
  });

  test("tabs saved before there were panes load as they were", () => {
    expect(load({ open: ["a", "b"], active: "b" })).toEqual({
      open: ["a", "b"],
      active: "b",
    });
  });

  test("a layout of one pane loads as it was", () => {
    expect(
      load({
        panes: [
          { id: "p1", open: ["a", "b"], active: "a", preview: "b", size: 1 },
        ],
        activePaneId: "p1",
        open: ["a", "b"],
        active: "a",
      }),
    ).toEqual({ open: ["a", "b"], active: "a", preview: "b" });
  });

  test("two panes join left to right without duplicates, showing what the focused one did", () => {
    const panes = [
      { id: "p1", open: ["a", "b"], active: "a", size: 0.5 },
      { id: "p2", open: ["b", "c"], active: "c", size: 0.5 },
    ];
    const open = ["a", "b", "c"];
    expect(load({ panes, activePaneId: "p1" })).toEqual({ open, active: "a" });
    expect(load({ panes, activePaneId: "p2" })).toEqual({ open, active: "c" });
  });

  test("any number of panes join, losing no tab", () => {
    const panes = [
      { id: "p1", open: ["a", "b"], active: "b", size: 700 },
      { id: "p4", open: ["c"], active: "c", size: 420 },
      { id: "p2", open: ["a", "d", "e"], active: "d", size: 420 },
      { id: "p3", open: ["e", "f"], active: "e", size: 420 },
    ];
    expect(load({ panes, activePaneId: "p2" })).toEqual({
      open: ["a", "b", "c", "d", "e", "f"],
      active: "d",
    });
  });

  test("only the focused pane's preview can still be replaced, and not if another pane kept it", () => {
    const left = { id: "p1", open: ["a", "b"], active: "a", preview: "b" };
    const right = { id: "p2", open: ["c"], active: "c", preview: "c" };
    const joined = load({ panes: [left, right], activePaneId: "p2" });
    expect(joined.preview).toBe("c");
    expect(openTab(joined, "n").open).toEqual(["a", "b", "n"]);
    const kept = { ...right, open: ["c", "b"], preview: undefined };
    expect(
      load({ panes: [left, kept], activePaneId: "p1" }).preview,
    ).toBeUndefined();
  });

  test("a broken layout is repaired: empty panes, unknown tabs and a lost focus", () => {
    expect(
      load({
        panes: [
          { id: "x", open: [], active: null, size: 1 },
          { id: "y", open: ["a", "a", 4], active: "zz", size: -2 },
          "junk",
          { id: "y", open: ["b"], active: "b", size: 2 },
        ],
        activePaneId: "gone",
      }),
    ).toEqual({ open: ["a", "b"], active: "a" });
    // No pane can be read, but the joined list saved beside them can.
    expect(load({ panes: ["junk"], open: ["a"], active: "a" })).toEqual({
      open: ["a"],
      active: "a",
    });
    for (const nothing of [{ panes: [] }, null, "junk", 4])
      expect(load(nothing)).toEqual(NO_TABS);
  });

  test("Settings and the Scratchpad's document are no longer tabs of their own", () => {
    expect(
      load({
        panes: [
          { id: "p1", open: ["sheet:settings", "a"], active: "sheet:settings" },
          { id: "p2", open: [SCRATCHPAD_TAB], active: SCRATCHPAD_TAB },
        ],
        activePaneId: "p1",
      }),
    ).toEqual({ open: ["a", SCRATCHPAD_TAB], active: "a" });
  });
});
