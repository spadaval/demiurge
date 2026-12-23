import { expect, test } from "bun:test";
import {
  CLOSED_TOPICS_TAB,
  containerOfTab,
  containerTab,
  folderOfTab,
  folderTab,
  historyOfTab,
  historyTab,
  INBOX_TAB,
  OPEN_TOPICS_TAB,
  TRASH_TAB,
  tabOfPath,
  tabRoute,
  talkSubjectOfTab,
  talkTab,
  topicOfTab,
  topicTab,
  WORLD_TALK_TAB,
  worldTab,
} from "./tab-routes";

test("each kind of tab has a route, and each route path names its tab", () => {
  expect(tabRoute("doc1")).toEqual({
    to: "/doc/$documentId",
    params: { documentId: "doc1" },
  });
  expect(tabRoute(topicTab("t1"))).toEqual({
    to: "/topic/$topicId",
    params: { topicId: "t1" },
  });
  expect(tabRoute(INBOX_TAB)).toEqual({ to: "/inbox" });
  expect(tabRoute(CLOSED_TOPICS_TAB)).toEqual({ to: "/topics/closed" });
  expect(tabRoute(TRASH_TAB)).toEqual({ to: "/trash" });
  expect(tabRoute(worldTab("drive:keep-light"))).toEqual({
    to: "/world",
    search: { at: "drive:keep-light" },
  });

  expect(tabOfPath("/doc/doc1")).toBe("doc1");
  expect(tabOfPath("/folder")).toBe(folderTab(""));
  expect(tabOfPath("/topic/t%201")).toBe(topicTab("t 1"));
  expect(tabOfPath("/inbox")).toBe(INBOX_TAB);
  expect(tabOfPath("/topics/closed")).toBe(CLOSED_TOPICS_TAB);
  expect(tabOfPath("/")).toBeNull();
  // A dialog over the page, not a tab.
  expect(tabOfPath("/settings")).toBeNull();
  expect(tabOfPath("/trash")).toBe(TRASH_TAB);
  // Nothing below Trash is a tab of its own.
  expect(tabOfPath("/trash/scene")).toBeNull();
  expect(tabOfPath("/world", { at: "event:wreck" })).toBe(
    worldTab("event:wreck"),
  );
  // The World lens with no `at` shows Cast & Drives.
  expect(tabOfPath("/world")).toBe(worldTab("cast"));

  expect(topicOfTab(topicTab("t1"))).toBe("t1");
  expect(topicOfTab(talkTab("scene:s1"))).toBeNull();
  expect(topicOfTab(INBOX_TAB)).toBeNull();
  expect(topicOfTab("doc1")).toBeNull();
});

test("World Talk, a subject's Talk page and the open-topics index have routes", () => {
  expect(tabRoute(WORLD_TALK_TAB)).toEqual({ to: "/talk", search: {} });
  expect(tabRoute(talkTab("scene:storm-night"))).toEqual({
    to: "/talk",
    search: { about: "scene:storm-night" },
  });
  expect(tabRoute(OPEN_TOPICS_TAB)).toEqual({ to: "/topics" });

  expect(tabOfPath("/talk")).toBe(WORLD_TALK_TAB);
  expect(tabOfPath("/talk", { about: "actor:ardelia" })).toBe(
    talkTab("actor:ardelia"),
  );
  expect(tabOfPath("/topics")).toBe(OPEN_TOPICS_TAB);

  expect(talkSubjectOfTab(WORLD_TALK_TAB)).toBe("world");
  expect(talkSubjectOfTab(talkTab("actor:ardelia"))).toBe("actor:ardelia");
  expect(talkSubjectOfTab(OPEN_TOPICS_TAB)).toBeNull();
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
