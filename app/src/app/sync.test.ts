/**
 * The app on two devices, over the Worker's real code: what is sent, what
 * waits, and what a writer sees. The rule for combining has its own tests
 * (`src/sync/`).
 */
import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, type Result } from "neverthrow";
import { createAccount } from "~/account/account";
import { describeStorageError } from "~/storage/describe";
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
import { deviceName } from "./sync";
import { placeOf, SYNC_WORDS } from "./sync-words";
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
    const held = new Set<string>();
    const locks = {
      request: async (
        name: string,
        _options: unknown,
        callback: (lock: unknown) => unknown,
      ) => void (await callback(held.has(name) ? null : {})),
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
    return { registry, worlds, net, asked, sent, page, held };
  }
  return { browser, worker };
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
  const { browser, worker } = world();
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
  const { env } = worker;
  return { laptop, phone, at, on, row, opened, listed: listed.worlds[0], env };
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

/** A laptop with a world that has a scene, and isn't open. */
async function closed() {
  const { browser } = world();
  const [laptop, phone] = [await browser(), await browser()];
  const { id } = await value(laptop.worlds.create("Ninefold"));
  const open = () => laptop.page(id);
  const first = await open();
  await value(first.storage.documents.save(scene("one", "Bells", "Water")));
  first.storage.close();
  const { server } = laptop.worlds;
  if (!server || !phone.worlds.server) throw new Error("no server");
  const row = async () =>
    (await value(laptop.registry.list())).find((each) => each.id === id);
  const listed = async () => {
    const list = await phone.worlds.server?.list();
    if (list?.kind !== "worlds") throw new Error("not listed");
    return list.worlds;
  };
  return { laptop, phone, id, server, row, listed, open };
}

test("sync turned on for a world that isn't open sends it, and goes on when it opens", async () => {
  const { phone, id, server, row, listed, open } = await closed();
  const turned = server.turnOn(id);
  expect(server.turning.get().get(id)).toEqual({ kind: "busy" });
  expect((await server.turnOn(id)).isErr()).toBe(true);
  await value(turned);
  expect(server.turning.get().size).toBe(0);
  expect((await row())?.sync?.on).toBe(true);
  const [there] = await listed();
  if (!there || !phone.worlds.server) throw new Error("not on the server");
  expect(there.name).toBe("Ninefold");
  const on = await phone.page(
    (await value(phone.worlds.server.open(there))).id,
  );
  const at = await open();
  expect(at.sync.state.get()).toMatchObject({ mode: "on", onServer: true });
  await (await at.say("one", " rising")).held.release();
  await at.sync.now();
  // Typed before the other's words arrived, so one text is kept as a clash.
  await (await on.say("one", " falling")).held.release();
  await on.sync.now();
  await at.sync.now();
  await on.sync.now();
  expect(await on.text("one")).toBe(await at.text("one"));
  for (const each of [at, on]) {
    const clashes = JSON.stringify(each.sync.conflicts.get());
    for (const words of ["Water rising", "Water falling"])
      expect((await each.text("one")) + clashes).toContain(words);
  }
});

test("turned off and on again while closed, a world keeps what both sides wrote", async () => {
  const { phone, id, server, row, listed, open, laptop } = await closed();
  await value(server.turnOn(id));
  const [there] = await listed();
  if (!there || !phone.worlds.server) throw new Error("not on the server");
  const on = await phone.page(
    (await value(phone.worlds.server.open(there))).id,
  );
  await value(server.turnOff(id));
  expect((await row())?.sync).toEqual({ world: there.world, on: false });
  laptop.asked.length = 0;
  const off = await open();
  expect(off.sync.state.get()).toMatchObject({ mode: "off", onServer: false });
  await (await off.say("one", " alone")).held.release();
  await off.sync.now();
  expect(laptop.asked).toEqual([]);
  off.storage.close();
  await value(on.storage.documents.save(scene("two", "Elsewhere")));
  await on.sync.now();
  await value(server.turnOn(id));
  const at = await open();
  await at.sync.now();
  await on.sync.now();
  expect(await at.text("two")).toContain("Elsewhere");
  expect(await on.text("one")).toContain("Water alone");
});

test("a world another tab has open refuses to be turned on or off from here", async () => {
  const { laptop, id, server, row } = await closed();
  laptop.held.add(`worldcrafter:${id}:writer`);
  for (const turn of [server.turnOn, server.turnOff]) {
    const refused = (await turn(id))._unsafeUnwrapErr();
    expect(refused).toMatchObject({ message: SYNC_WORDS.openElsewhere });
    expect(server.turning.get().get(id)).toEqual({
      kind: "problem",
      message: SYNC_WORDS.openElsewhere,
    });
  }
  expect(laptop.asked).toEqual([]);
  expect((await row())?.sync).toBeUndefined();
});

test.each([
  "create",
  "push",
  "upload",
  "finish",
])("an upload that fails at %s leaves a closed world unsynced and says why", async (step) => {
  const { laptop, id, server, row, listed, open } = await closed();
  laptop.net.before = async (operation) => {
    if (operation === step) laptop.net.site = "offline";
  };
  const failed = (await server.turnOn(id))._unsafeUnwrapErr();
  expect(failed).toMatchObject({ message: SYNC_WORDS.unreachable });
  expect((await row())?.sync).toMatchObject({ on: false, unfinished: true });
  expect(placeOf(await row()).where).toBe(SYNC_WORDS.onlyHere);
  expect(await listed()).toEqual([]);
  laptop.net.before = async () => {};
  laptop.net.site = "up";
  laptop.asked.length = 0;
  const at = await open();
  expect(at.sync.state.get()).toMatchObject({ mode: "off", onServer: false });
  expect(laptop.asked).toEqual([]);
  at.storage.close();
  // Asked again, it finishes what it began.
  await value(server.turnOn(id));
  expect((await row())?.sync?.on).toBe(true);
  expect(await listed()).toHaveLength(1);
});

test("the open world is said to be on the server only once all of it is", async () => {
  const { laptop, row, listed, open } = await closed();
  const at = await open();
  laptop.net.before = async (operation) => {
    if (operation === "finish") laptop.net.site = "offline";
  };
  await at.sync.turnOn();
  expect(at.sync.state.get()).toMatchObject({ mode: "on", onServer: false });
  expect((await row())?.sync).toMatchObject({ on: true, unfinished: true });
  expect(placeOf(await row())).toEqual({
    where: SYNC_WORDS.onlyHere,
    status: null,
    hint: SYNC_WORDS.unfinished,
  });
  laptop.net.before = async () => {};
  laptop.net.site = "up";
  await at.sync.now();
  expect(at.sync.state.get().onServer).toBe(true);
  expect(await listed()).toHaveLength(1);
  const { where, hint } = placeOf(await row());
  expect([where, hint]).toEqual([SYNC_WORDS.onBoth, null]);
});

test("a request is fetched when it is opened, and one that can't be never holds up writing", async () => {
  const { laptop, phone, at, on, env } = await together();
  const save = (id: string) =>
    value(
      at.storage.requests.save({
        id,
        documentId: "one",
        request: { prompt: id },
        createdAt: 1,
      }),
    );
  Object.assign(env, { REQUESTS_OFF: "1" });
  await save("first");
  await (await at.say("one", " deep")).held.release();
  await at.sync.now();
  await until(() => at.sync.state.get().requestsLate, "it to say so");
  expect(at.sync.state.get().status).toEqual({ kind: "synced" });
  await on.sync.now();
  expect(await on.text("one")).toContain("Water deep");
  const open = (id: string) => on.services.behindText.requests.load(id);
  const why = async (id: string) =>
    describeStorageError((await open(id))._unsafeUnwrapErr());
  expect(await why("first")).toMatch(/^This was sent from .+, which hasn't/);

  // Not with every save, but at once when asked.
  laptop.asked.length = 0;
  await (await at.say("one", " and")).held.release();
  Object.assign(env, { REQUESTS_OFF: undefined });
  await at.sync.now();
  await until(() => !at.sync.state.get().requestsLate, "it to be sent");
  await on.sync.now();
  expect(phone.asked.some((each) => each.startsWith("body"))).toBe(false);
  expect((await value(open("first"))).request).toEqual({ prompt: "first" });
  expect(await value(on.storage.requests.list())).toEqual([]);

  phone.net.site = "offline";
  expect(await why("first")).toContain("Try again when you are online");
  phone.net.site = "up";
  await on.sync.turnOff();
  phone.asked.length = 0;
  expect(await why("first")).toContain("sync is off on this one");
  expect(phone.asked).toEqual([]);
});

test("a device is called by its browser and system", () => {
  const like = (rest: string) => deviceName(`Mozilla/5.0 ${rest}`);
  expect(
    like(
      "(Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
    ),
  ).toBe("Chrome on Android");
  expect(
    like("(X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"),
  ).toBe("Firefox on Linux");
  expect(like("(Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0")).toBe(
    "Edge on Windows",
  );
  expect(like("")).toBe("a browser on another device");
});
