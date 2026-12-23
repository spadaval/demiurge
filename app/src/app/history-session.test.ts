import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { createProviderStore } from "~/generate/providers";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { undoChange } from "~/undo/undo";
import { type KeyValueStore, loadTabs } from "~/workspace/tabs";
import type { WriterRole } from "~/workspace/writer-lock";
import {
  draftTabs,
  openHistory,
  requestVersion,
  type VersionTicket,
} from "./history-session";

const previousUrl = window.location.href;
beforeEach(() => {
  window.location.href = "https://demiurge.test/";
});
afterEach(() => {
  window.location.href = previousUrl;
  sessionStorage.clear();
});
async function fixture() {
  const storage = (
    await openIndexedDbStorage({
      name: "worldcrafter-default",
      factory: new IDBFactory(),
    })
  )._unsafeUnwrap();
  const title = async (text: string, updatedAt: number) =>
    (
      await storage.documents.save({
        id: "one",
        title: text,
        content: [],
        updatedAt,
      })
    )._unsafeUnwrap();
  await title("Before", 1);
  (
    await storage.versions.create({
      id: "other",
      name: "Other",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  await title("After", 2);
  const { device, last, version } = (
    await storage.sync.place()
  )._unsafeUnwrap();
  const ticket = {
    action: "switch" as const,
    id: "other",
    place: { device, seq: last, version },
  };
  const saved = async () =>
    (await storage.documents.load("one"))._unsafeUnwrap().title;
  return { storage, ticket, title, saved };
}
const arrive = (handoff: unknown, world = "default") => {
  sessionStorage.setItem("worldcrafter:checkout:one", JSON.stringify(handoff));
  window.history.replaceState(null, "", `?world=${world}&checkout=one`);
};
const spent = () => {
  expect(sessionStorage.getItem("worldcrafter:checkout:one")).toBeNull();
  expect(new URL(location.href).searchParams.has("checkout")).toBe(false);
};

test("a switch happens exactly once, before anything opens the world", async () => {
  const { storage, ticket, title, saved } = await fixture();
  arrive({ worldId: "default", ticket });
  const session = await openHistory(storage, "writer");
  expect(session).toEqual({ active: "other", name: "Other", tabs: "other" });
  expect(await saved()).toBe("Before");
  spent();
  await title("Later", 3);
  // A reload, or the same address opened again, has no ticket to spend.
  window.history.replaceState(null, "", "?world=default&checkout=one");
  const again = await openHistory(storage, "writer");
  expect(again.active).toBe("other");
  expect(again.warning).toContain("Only the tab that asked");
  expect(await saved()).toBe("Later");
  storage.close();
});

const refusals: readonly {
  readonly name: string;
  readonly says: string;
  readonly role?: WriterRole;
  readonly handoff: (ticket: VersionTicket) => unknown;
}[] = [
  {
    name: "another world's",
    says: "another world",
    handoff: (ticket) => ({ worldId: "other-world", ticket }),
  },
  {
    name: "an older build's",
    says: "Demiurge was updated",
    handoff: () => ({
      worldId: "default",
      ticket: { version: 3, working: "w", action: { kind: "checkout" } },
    }),
  },
  {
    name: "a second tab's",
    says: "another tab",
    role: "reader",
    handoff: (ticket) => ({ worldId: "default", ticket }),
  },
  {
    name: "a missing version's",
    says: "wasn't switched",
    handoff: (ticket) => ({
      worldId: "default",
      ticket: { ...ticket, id: "gone" },
    }),
  },
];
for (const { name, says, role = "writer", handoff } of refusals)
  test(`${name} switch is refused and writes nothing`, async () => {
    const { storage, ticket, saved } = await fixture();
    arrive(handoff(ticket));
    const session = await openHistory(storage, role);
    expect(session.warning).toContain(says);
    expect(session.active).toBe("main");
    expect(await saved()).toBe("After");
    spent();
    storage.close();
  });

test("a switch is refused once anything was written after the writer chose it", async () => {
  const { storage, ticket, title, saved } = await fixture();
  arrive({ worldId: "default", ticket });
  await title("In another tab", 3);
  const session = await openHistory(storage, "writer");
  expect(session.active).toBe("main");
  expect(session.warning).toContain("wasn't switched");
  expect(await saved()).toBe("In another tab");
  storage.close();
});

test("using a version as Main from inside it opens Main and says so", async () => {
  const { storage, ticket, title, saved } = await fixture();
  arrive({ worldId: "default", ticket });
  await openHistory(storage, "writer");
  await title("In the other", 3);
  const { device, last, version } = (
    await storage.sync.place()
  )._unsafeUnwrap();
  arrive({
    worldId: "default",
    ticket: {
      action: "main",
      id: "other",
      place: { device, seq: last, version },
    },
  });
  const session = await openHistory(storage, "writer");
  expect(session).toMatchObject({ active: "main", name: "Main" });
  expect(session.notice).toContain("Main now says");
  expect(session.warning).toBeUndefined();
  expect(await saved()).toBe("In the other");
  const [change] = (
    await storage.history.changes({ version: "main" })
  )._unsafeUnwrap().changes;
  expect(change?.label).toBe("useAsMain");
  (await undoChange(storage, change?.id ?? ""))._unsafeUnwrap();
  expect(await saved()).toBe("After");
  storage.close();
});

test("default keeps original settings, Main tabs and draft tabs without copying providers", () => {
  const data = new Map<string, string>([
    [
      "worldcrafter:default:tabs",
      JSON.stringify({ open: ["one"], active: "one" }),
    ],
    [
      "worldcrafter:default:tabs:draft-1",
      JSON.stringify({ open: ["two"], active: "two" }),
    ],
  ]);
  const keyValue: KeyValueStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  const original = createProviderStore(keyValue, "default");
  original
    .save({
      ...original.get(),
      providers: [
        {
          name: "local",
          label: "local",
          kind: "llamacpp",
          baseUrl: "http://localhost:8080",
          model: "synthetic",
        },
      ],
    })
    ._unsafeUnwrap();
  const before = new Map(data);
  expect(createProviderStore(keyValue, "default").get().providers).toEqual(
    original.get().providers,
  );
  expect(
    loadTabs(draftTabs(keyValue, "main"), "default").panes[0]?.active,
  ).toBe("one");
  expect(
    loadTabs(draftTabs(keyValue, "draft-1"), "default").panes[0]?.active,
  ).toBe("two");
  expect(createProviderStore(keyValue, "other").get().providers).toEqual([]);
  expect(data).toEqual(before);
});

test("a switch returns to World home in the same world and binds a one-shot ticket", async () => {
  const { storage, ticket } = await fixture();
  window.history.replaceState(null, "", "?world=other#/doc/one");
  const replace = spyOn(location, "replace").mockImplementation(() => {});
  try {
    requestVersion(ticket, "target");
    const target = new URL(String(replace.mock.calls[0]?.[0]));
    expect(target.hash).toBe("#/overview");
    expect(target.searchParams.get("world")).toBe("target");
    const nonce = target.searchParams.get("checkout");
    expect(nonce).not.toBeNull();
    expect(
      JSON.parse(
        sessionStorage.getItem(`worldcrafter:checkout:${nonce}`) ?? "null",
      ),
    ).toEqual({ worldId: "target", ticket });
  } finally {
    replace.mockRestore();
    storage.close();
  }
});
