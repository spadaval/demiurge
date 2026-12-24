/**
 * The app on two devices, over the Worker's real code: what is sent, what
 * waits, and what a writer sees. The rule for combining has its own tests
 * (`src/sync/`).
 */
import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, type Result } from "neverthrow";
import { createAccount } from "~/account/account";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter } from "~/storage/types";
import { openWorldRegistry, worldDatabaseName } from "~/storage/world-registry";
import { createFetchTransport } from "~/sync/transport";
import { versionsOf } from "~/test/versions";
import { inProcessWorker } from "~/worker/testing";
import { createStorageConnection } from "~/workspace/connection";
import type { WritableStore } from "~/workspace/store";
import { createWorkspace } from "~/workspace/workspace";
import type { WriterRole } from "~/workspace/writer-lock";
import { beatDraft, beatPatch, beatSlot, NO_BEATS } from "./beat-work";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";
import { SYNC_WORDS } from "./sync-words";
import { CONFLICTS_KEY } from "./undo";
import { createWorldManagement } from "./world-management";

const value = async <T, E>(result: PromiseLike<Result<T, E>>): Promise<T> =>
  (await result)._unsafeUnwrap();

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

async function until(check: () => boolean | Promise<boolean>, what: string) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return;
    await Bun.sleep(5);
  }
  throw new Error(`timed out waiting for ${what}`);
}

type Site = "up" | "offline" | "signed out" | "not set up";

/** One server, and devices that reach it. */
function world() {
  const worker = inProcessWorker();
  const none = inProcessWorker(undefined, { db: null });

  /** A browser of its own, with nothing in it. */
  async function browser() {
    const factory = new IDBFactory();
    const registry = await value(openWorldRegistry({ factory }));
    const asked: string[] = [];
    const sent: string[] = [];
    const net = {
      site: "up" as Site,
      before: async (_operation: string) => {},
    };
    const fetch = async (url: string, init: RequestInit) => {
      const operation = url.split("/").at(-1) ?? "";
      asked.push(operation);
      if (typeof init.body === "string") sent.push(init.body);
      await net.before(operation);
      if (net.site === "offline") throw new TypeError("offline");
      if (net.site === "signed out") return new Response("", { status: 302 });
      return (net.site === "up" ? worker : none).fetch(url, init);
    };
    const account = createAccount({
      fetch,
      here: () => "https://app.test/",
      go: () => undefined,
      save: async () => undefined,
    });
    const transport = createFetchTransport({ fetch });
    const open: typeof openIndexedDbStorage = (options) =>
      openIndexedDbStorage({ ...options, factory });
    const locks = {
      request: async (
        _name: string,
        _options: unknown,
        callback: (lock: unknown) => unknown,
      ) => void (await callback({})),
    };
    const worlds = createWorldManagement({
      registry,
      open,
      locks,
      server: { transport, account },
    });

    /** Opens a world here as a page does. */
    async function page(id: string, role: WriterRole = "writer") {
      const storage: StorageAdapter = await value(
        open({ name: worldDatabaseName(id), create: false }),
      );
      const data = new Map([
        [
          `worldcrafter:${id}:backend-profile`,
          JSON.stringify({
            name: "profile-1",
            label: "Fake",
            kind: "generic",
            baseUrl: "https://models.example/v1",
            apiKey: "sk-secret",
            model: "fake",
            sampler: {},
          }),
        ],
      ]);
      const keyValue = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, text: string) => void data.set(key, text),
      };
      const full = { now: false };
      const live: StorageAdapter = {
        ...storage,
        // A failed save reopens storage, and here that is this one again.
        close() {},
        documents: {
          ...storage.documents,
          save: (record, origin) =>
            full.now
              ? errAsync({
                  kind: "failure",
                  operation: "save",
                  message: "disk full",
                  cause: null,
                })
              : storage.documents.save(record, origin),
        },
      };
      const workspace = createWorkspace({
        worldId: id,
        connection: createStorageConnection(live, () => okAsync(live)),
        tabStore: keyValue,
        readOnly: role === "reader",
        saveDelayMs: 60_000,
        retryDelayMs: 60_000,
      });
      await value(workspace.refreshDocuments());
      const row = (await value(registry.list())).find((r) => r.id === id);
      const services = await createAppServices({
        workspace,
        keyValue,
        layerSource: createLayerSource(),
        environment: {
          role,
          persistence: "granted",
          storage: "indexeddb",
          worldName: row?.name ?? null,
        },
        worlds,
        account,
        transport,
      });
      const { sync } = services;
      stops.push(await sync.start());
      const say = async (document: string, words: string) => {
        const held = workspace.hold(document);
        const session = await value(held.session);
        const { editor } = session;
        editor.tf.select(editor.api.end([]));
        editor.tf.insertText(words);
        return { session, held };
      };
      const text = async (document: string) =>
        JSON.stringify((await value(storage.documents.load(document))).content);
      return { id, storage, full, workspace, services, sync, say, text };
    }
    return { registry, worlds, net, asked, sent, page };
  }
  return { browser };
}

const scene = (id: string, ...paragraphs: string[]) => ({
  id,
  title: "The Drowned Bell",
  content: paragraphs.map((words, index) => ({
    type: "p",
    id: `${id}-${index}`,
    children: [{ text: words }],
  })),
  updatedAt: 1,
});

/** A laptop whose world syncs, and a phone that opened it from the server. */
async function together() {
  const { browser } = world();
  const [laptop, phone] = [await browser(), await browser()];
  const row = await value(laptop.worlds.create("Ninefold"));
  const at = await laptop.page(row.id);
  await value(at.storage.documents.save(scene("one", "Bells", "Water")));
  await at.workspace.refreshDocuments();
  await at.sync.turnOn();
  expect(at.sync.state.get()).toMatchObject({
    mode: "on",
    status: { kind: "synced" },
    problem: null,
  });
  const listed = await phone.worlds.server?.list();
  if (listed?.kind !== "worlds" || !listed.worlds[0] || !phone.worlds.server)
    throw new Error("the phone sees no world");
  const opened = await value(phone.worlds.server.open(listed.worlds[0]));
  const on = await phone.page(opened.id);
  await on.sync.now();
  return { laptop, phone, at, on, row, opened, listed: listed.worlds[0] };
}

test("a world opened on a second device has its name and text, and is offered once", async () => {
  const { phone, laptop, on, opened, at, listed } = await together();
  expect(opened.name).toBe("Ninefold");
  expect(await on.text("one")).toBe(await at.text("one"));
  expect(on.sync.state.get().mode).toBe("on");
  for (const each of [phone, laptop])
    expect(await each.worlds.server?.list()).toEqual({
      kind: "worlds",
      worlds: [],
    });
  expect((await phone.worlds.server?.open(listed))?.isErr()).toBe(true);
  expect(await value(phone.registry.list())).toHaveLength(1);
});

test("a download that fails leaves no world behind, and those there alone", async () => {
  const { browser } = world();
  const [laptop, phone] = [await browser(), await browser()];
  const row = await value(laptop.worlds.create("Ninefold"));
  const at = await laptop.page(row.id);
  await at.sync.turnOn();
  await value(phone.worlds.create("Other"));
  const before = await value(phone.registry.list());
  const listed = await phone.worlds.server?.list();
  if (listed?.kind !== "worlds" || !listed.worlds[0]) throw new Error("none");
  phone.net.site = "offline";
  expect((await phone.worlds.server?.open(listed.worlds[0]))?.isErr()).toBe(
    true,
  );
  expect(await value(phone.registry.list())).toEqual(before);
});

test("before sync is turned on nothing is sent, and no keys ever are", async () => {
  const { browser } = world();
  const laptop = await browser();
  const row = await value(laptop.worlds.create("Ninefold"));
  const at = await laptop.page(row.id);
  await at.sync.now();
  await value(at.storage.documents.save(scene("one", "Bells")));
  expect(laptop.asked).toEqual([]);
  expect(at.sync.state.get().mode).toBe("none");
  expect(at.services.models.agent.get()?.apiKey).toBe("sk-secret");
  await at.sync.turnOn();
  expect(laptop.sent.join()).toContain("Ninefold");
  expect(laptop.sent.join()).not.toMatch(/sk-secret|models\.example/);
});

test("a site without the API refuses to turn it on, and changes nothing", async () => {
  const { browser } = world();
  const laptop = await browser();
  laptop.net.site = "not set up";
  expect(await laptop.worlds.server?.list()).toEqual({ kind: "unavailable" });
  const row = await value(laptop.worlds.create("Ninefold"));
  const at = await laptop.page(row.id);
  await at.sync.now();
  expect(laptop.asked).toEqual(["account"]);
  expect((await value(laptop.registry.list()))[0]?.sync).toBeUndefined();
});

test("only the tab that writes syncs", async () => {
  const { laptop, row } = await together();
  for (const role of ["reader", "unguarded"] as const) {
    const other = await laptop.page(row.id, role);
    laptop.asked.length = 0;
    await other.sync.now();
    expect(other.sync.refusal).not.toBeNull();
    expect(laptop.asked).toEqual([]);
  }
});

test("what arrives goes into an open scene beside unsaved typing, once", async () => {
  const { at, on } = await together();
  const there = await on.say("one", " deep");
  await there.held.release();
  await on.sync.now();

  const { session, held } = await at.say("one", "");
  session.editor.tf.insertText(" rang", { at: { path: [0, 0], offset: 5 } });
  await at.sync.now();
  expect(JSON.stringify(session.editor.children)).toContain("Bells rang");
  expect(JSON.stringify(session.editor.children)).toContain("Water deep");
  expect(session.hasUnsavedChanges()).toBe(false);

  const log = async () => (await value(at.storage.history.changes())).changes;
  const before = await log();
  await at.workspace.flushAll();
  expect(await log()).toEqual(before);
  await held.release();
  await on.sync.now();
  expect(await on.text("one")).toBe(await at.text("one"));
});

test("the writer can type while a sync is fetching", async () => {
  const { laptop, at, on } = await together();
  await (await on.say("one", " deep")).held.release();
  await on.sync.now();
  const { session } = await at.say("one", "");
  laptop.net.before = async (operation) => {
    if (operation !== "pull") return;
    laptop.net.before = async () => {};
    session.editor.tf.insertText("Hey ", { at: { path: [0, 0], offset: 0 } });
  };
  await at.sync.now();
  expect(JSON.stringify(session.editor.children)).toContain("Hey Bells");
  expect(JSON.stringify(session.editor.children)).toContain("Water deep");
});

test("what arrives waits for a form, and goes in once it is settled", async () => {
  const { at, on } = await together();
  await (await on.say("one", " deep")).held.release();
  await on.sync.now();
  const field = at.services.records.of(
    { kind: "scene", id: "s" },
    "summary",
    "Summary",
  );
  field.type("Half a thought");
  await at.sync.now();
  expect(at.sync.state.get().status).toEqual({
    kind: "waiting",
    reason: "Save or discard unfinished record fields to let them in.",
  });
  expect(await at.text("one")).not.toContain("Water deep");
  field.discard();
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("synced");
  expect(await at.text("one")).toContain("Water deep");
});

test("what arrives waits while text is generating", async () => {
  const { at, on } = await together();
  await (await on.say("one", " deep")).held.release();
  await on.sync.now();
  const running = at.services.talk.running as WritableStore<
    ReadonlyMap<string, unknown>
  >;
  running.set(new Map([["topic", {}]]));
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("waiting");
  expect(await at.text("one")).not.toContain("Water deep");
  running.set(new Map());
  await at.sync.now();
  expect(await at.text("one")).toContain("Water deep");
});

test("a half-typed beat holds off what arrives, and saves only its own fields", async () => {
  const { at, on } = await together();
  await (await on.say("one", " deep")).held.release();
  await on.sync.now();
  const slot = beatSlot(at.services.documentWork, "one");
  const from = { ...beatDraft(), name: "Landing", summary: "He lands." };
  const draft = { ...from, summary: "He lands late." };
  slot.state.set({ ...NO_BEATS, editing: { id: from.id, from, draft } });
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("waiting");
  expect(beatPatch({ from, draft })).toEqual({ summary: "He lands late." });
  slot.state.set(NO_BEATS);
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("synced");
});

test("turning it off in the middle of the first upload leaves it off", async () => {
  const { browser } = world();
  const laptop = await browser();
  const row = await value(laptop.worlds.create("Ninefold"));
  const at = await laptop.page(row.id);
  laptop.net.before = async (operation) => {
    if (operation === "finish") await at.sync.turnOff();
  };
  await at.sync.turnOn();
  expect(at.sync.state.get().mode).toBe("off");
  expect((await value(laptop.registry.list()))[0]?.sync?.on).toBe(false);
  laptop.net.before = async () => {};
  await at.sync.turnOn();
  expect(at.sync.state.get().status.kind).toBe("synced");
});

test("what arrives waits while a document can't be saved, and loses nothing", async () => {
  const { at, on } = await together();
  await (await on.say("one", " deep")).held.release();
  await on.sync.now();
  const { session } = await at.say("one", " still");
  at.full.now = true;
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("waiting");
  expect(JSON.stringify(session.editor.children)).toContain("Water still");
  at.full.now = false;
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("synced");
});

test("the status says why it can't sync, and writing goes on", async () => {
  const { laptop, at } = await together();
  const kind = () => at.sync.state.get().status.kind;
  laptop.net.site = "offline";
  await at.sync.now();
  expect(kind()).toBe("offline");
  laptop.net.site = "signed out";
  await at.sync.now();
  expect(kind()).toBe("signed_out");
  laptop.net.site = "not set up";
  await at.sync.now();
  expect(at.sync.state.get().status).toMatchObject({
    kind: "attention",
    message: expect.stringContaining("Sync is turned off on the server"),
  });
  const { session } = await at.say("one", " on");
  await at.workspace.flushAll();
  expect(session.hasUnsavedChanges()).toBe(false);
  laptop.net.site = "up";
  await at.sync.now();
  expect(kind()).toBe("synced");
});

test("one sync runs at a time", async () => {
  const { laptop, at } = await together();
  let running = 0;
  let most = 0;
  laptop.net.before = async (operation) => {
    if (operation !== "pull") return;
    most = Math.max(most, ++running);
    await Bun.sleep(5);
    running--;
  };
  await Promise.all([at.sync.now(), at.sync.now(), at.sync.now()]);
  window.dispatchEvent(new Event("online"));
  await at.sync.now();
  expect(most).toBe(1);
});

test("turned off, the world stays, nothing is sent, and it can go on later", async () => {
  const { laptop, at, on } = await together();
  await at.sync.turnOff();
  expect(at.sync.state.get().mode).toBe("off");
  laptop.asked.length = 0;
  await (await at.say("one", " alone")).held.release();
  window.dispatchEvent(new Event("online"));
  await at.sync.now();
  expect(laptop.asked).toEqual([]);
  // The next visit remembers, and the chooser doesn't offer it again.
  const again = await laptop.page(at.id);
  expect(again.sync.state.get().mode).toBe("off");
  expect(await laptop.worlds.server?.list()).toEqual({
    kind: "worlds",
    worlds: [],
  });
  await again.sync.turnOn();
  await on.sync.now();
  expect(await on.text("one")).toContain("Water alone");
});

test("another version pauses it, and says so", async () => {
  const { at } = await together();
  const versions = versionsOf(at.storage);
  await versions.open(await versions.start("Draft", await versions.now()));
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("paused");
  await versions.open("main");
  await at.sync.now();
  expect(at.sync.state.get().status.kind).toBe("synced");
});

test("a clash is listed with both texts, and taking one can be undone", async () => {
  const { at, on } = await together();
  await (await on.say("one", " of the phone")).held.release();
  await on.sync.now();
  await (await at.say("one", " of the laptop")).held.release();
  await at.sync.now();
  await until(() => at.sync.conflicts.get().length === 1, "the conflict");
  const [shown] = at.sync.conflicts.get();
  if (!shown?.texts[0]) throw new Error("no text");
  expect(shown).toMatchObject({ name: "The Drowned Bell" });
  const [{ text, said }] = [shown.texts[0]];
  const both = [shown.now, said].sort();
  expect(both).toEqual(["Water of the laptop", "Water of the phone"]);

  await at.sync.settle(shown, text);
  expect(at.sync.conflicts.get()).toEqual([]);
  expect(await at.text("one")).toContain(said);
  const note = () => at.services.undo.notes.get().get(CONFLICTS_KEY)?.text;
  expect(note()).toBe(SYNC_WORDS.taken);

  await at.sync.toggleSettled();
  expect(note()).toBe(SYNC_WORDS.takenBack);
  expect(await at.text("one")).toContain(shown.now ?? "missing");
  expect(at.sync.conflicts.get()[0]?.texts.map((t) => t.said)).toContain(said);

  await at.sync.toggleSettled();
  expect(await at.text("one")).toContain(said);
  await at.sync.now();
  await on.sync.now();
  expect(await on.text("one")).toBe(await at.text("one"));
  expect(on.sync.conflicts.get()).toEqual([]);
});
