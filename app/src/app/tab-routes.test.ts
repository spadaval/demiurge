import { expect, test } from "bun:test";
import { sheetTab } from "~/workspace/tabs";
import {
  containerOfTab,
  containerTab,
  conversationOfPath,
  conversationOfTab,
  folderOfTab,
  folderTab,
  historyOfTab,
  historyTab,
  TRASH_TAB,
  tabOfPath,
  tabRoute,
  worldTab,
} from "./tab-routes";

test("each kind of tab has a route, and each route path names its tab", () => {
  expect(tabRoute("doc1")).toEqual({
    to: "/doc/$documentId",
    params: { documentId: "doc1" },
  });
  expect(tabRoute(TRASH_TAB)).toEqual({ to: "/trash" });
  expect(tabRoute(worldTab("drive:keep-light"))).toEqual({
    to: "/world",
    search: { at: "drive:keep-light" },
  });

  expect(tabOfPath("/doc/doc1")).toBe("doc1");
  expect(tabOfPath("/folder")).toBe(folderTab(""));
  expect(tabOfPath("/")).toBeNull();
  // A dialog over the page, not a tab.
  expect(tabOfPath("/settings")).toBeNull();
  expect(tabOfPath("/trash")).toBe(TRASH_TAB);
  // Nothing below Trash is a tab of its own.
  expect(tabOfPath("/trash/scene")).toBeNull();
  expect(tabOfPath("/world", { at: "event:wreck" })).toBe(
    worldTab("event:wreck"),
  );
  // The World lens with no `at` shows the timeline.
  expect(tabOfPath("/world")).toBe(worldTab("timeline"));
  // The old Cast page is still a tab, which its page turns into another.
  expect(tabOfPath("/world", { at: "cast" })).toBe(worldTab("cast"));
});

test("addresses and tabs from before the co-author's sidebar name their conversation, and no tab", () => {
  const list = { topic: null, about: null };
  const scene = { kind: "scene", scene: "storm-night" } as const;
  for (const [path, search, tab, expected] of [
    ["/topic/t%201", {}, "topic/t 1", { topic: "t 1", about: null }],
    [
      "/talk",
      { about: "scene:storm-night" },
      "talk/scene:storm-night",
      { topic: null, about: scene },
    ],
    ["/talk", {}, "talk/world", list],
    ["/inbox", {}, "inbox", list],
    ["/topics", {}, "topics", list],
    ["/topics/closed", {}, "topics/closed", list],
  ] as const) {
    expect(tabOfPath(path)).toBeNull();
    const fromTab = conversationOfTab(sheetTab(tab));
    expect(conversationOfPath(path, search)).toEqual(expected);
    expect(fromTab?.topic ?? null).toBe(expected.topic);
    if (expected.about) expect(fromTab?.about).toEqual(expected.about);
  }
  for (const tab of ["doc1", TRASH_TAB, worldTab("timeline")])
    expect(conversationOfTab(tab)).toBeNull();
  expect(conversationOfPath("/doc/doc1")).toBeNull();
});

for (const id of ["west/α %#?+", "lost:maps"]) {
  test(`folder tab round trip preserves the complete ID ${id}`, () => {
    const tab = folderTab(id);
    expect(folderOfTab(tab)).toBe(id);
    expect(tabRoute(tab)).toEqual({ to: "/folder", search: { id } });
    expect(tabOfPath("/folder", { id })).toBe(tab);
    expect(folderOfTab(worldTab(`entity:${id}`))).toBeNull();
  });
}

for (const kind of ["book", "chapter"] as const) {
  for (const id of [
    "demiurge:legacy-book:west/α %#?+",
    "true",
    "chapter/book:0",
  ]) {
    test(`${kind} routes retain complete IDs: ${id}`, () => {
      const tab = containerTab(kind, id);
      expect(containerOfTab(tab)).toEqual({ kind, id });
      expect(tabRoute(tab)).toEqual({ to: `/${kind}`, search: { id } });
      expect(tabOfPath(`/${kind}`, { id })).toBe(tab);
      expect(containerOfTab(folderTab(id))).toBeNull();
    });
  }
}

test("a history's tab keeps the document's and the paragraph's own IDs", () => {
  const id = "demiurge:a/b %2F";
  for (const block of [undefined, "p/1 %"]) {
    const tab = historyTab(id, block);
    expect(historyOfTab(tab)).toEqual(
      block === undefined ? { documentId: id } : { documentId: id, block },
    );
    expect(tabRoute(tab)).toEqual({
      to: "/history/$documentId",
      params: { documentId: id },
      search: block === undefined ? {} : { block },
    } as never);
    expect(
      tabOfPath(
        `/history/${encodeURIComponent(id)}`,
        block === undefined ? {} : { block },
      ),
    ).toBe(tab);
  }
  expect(historyOfTab(TRASH_TAB)).toBeNull();
});
