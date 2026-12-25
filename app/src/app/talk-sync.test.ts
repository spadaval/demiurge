/**
 * Sending in a discussion while a sync brings in another device's reply:
 * what the writer said is stored or back in the composer, and nothing the
 * other device said is replaced.
 */
import { expect, test } from "bun:test";
import { errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { createAgentDefaultsStore } from "~/agent/defaults";
import type { Complete } from "~/agent/runner";
import type { BackendProfile } from "~/llm/types";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { saveStory } from "~/story/store";
import { newStory } from "~/story/story";
import { listWorlds, openWorld, syncWorld, turnOn } from "~/sync/client";
import { createFetchTransport } from "~/sync/transport";
import { loadTopic } from "~/talk/records";
import { createTalk } from "~/talk/talk";
import { inProcessWorker } from "~/worker/testing";
import { createStore } from "~/workspace/store";
import { type AppTalkOptions, createAppTalk } from "./talk";

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();
const id = "lamp";
const profile: BackendProfile = {
  name: "p",
  kind: "generic",
  baseUrl: "https://example.invalid/v1",
  model: "m",
  sampler: {},
};
const bodies = async (storage: StorageAdapter) =>
  (await value(loadTopic(storage, id))).messages.map(({ body }) => body);

/** A discussion on two devices, with a reply on its way from the other. */
async function replied() {
  const transport = createFetchTransport({ fetch: inProcessWorker().fetch });
  const here = { storage: createMemoryStorage(), transport };
  const there = { storage: createMemoryStorage(), transport };
  const complete: Complete = () =>
    okAsync({
      text: "answer",
      finishReason: "stop",
      toolCalls: [],
      logprobs: null,
      model: null,
    });
  const talkOn = (storage: StorageAdapter) =>
    createTalk({
      storage,
      model: () => ({ label: "P", binding: { profile } }),
      complete,
    });
  await value(saveStory(here.storage, newStory("The lamp goes out."), 1));
  await value(
    talkOn(here.storage).start({
      id,
      title: "The lamp",
      scope: { kind: "world" },
      message: "Why leave?",
    }),
  );
  await value(turnOn({ ...here, name: "World" }));
  const [listed] = await value(listWorlds(transport));
  await value(openWorld({ ...there, world: listed?.world ?? "" }));
  await value(talkOn(there.storage).send(id, "from there"));
  await value(syncWorld(there));
  return { here, there, talkOn };
}

/** The app's discussions on `storage`, with `MINE` in the composer. */
async function composing(
  storage: StorageAdapter,
  options: Partial<AppTalkOptions> = {},
) {
  const items = new Map<string, string>();
  const talk = createAppTalk({
    storage,
    readOnly: false,
    defaults: createAgentDefaultsStore(
      {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, item) => void items.set(key, item),
      },
      "w",
    ),
    profile: createStore({ ...profile, label: "P" }) as never,
    fetch: (async () => new Response("down", { status: 500 })) as never,
    ...options,
  });
  await talk.open(id);
  talk.setUnsent(id, { text: "MINE" });
  return { talk, unsent: () => talk.unsent.get().get(id)?.text };
}

test("a message refused because another reply arrived goes back to the composer, with its request edits", async () => {
  const { here } = await replied();
  /** Context reads until the sync: the slip's own comes before the send's. */
  let reads = Number.POSITIVE_INFINITY;
  const { talk, unsent } = await composing(here.storage, {
    beforeContext: async () => {
      reads -= 1;
      if (reads === 0) await value(syncWorld(here));
      return ok(undefined);
    },
  });
  talk.showSlip(id, { kind: "next" });
  for (let i = 0; i < 200 && !talk.nextTurns.get().has(id); i++)
    await Bun.sleep(1);
  const next = talk.nextTurns.get().get(id);
  if (next?.kind !== "ready") throw new Error("no next turn");
  talk.setNextDraft(id, { ...next.draft, model: "another" });
  reads = 2;
  expect(await talk.send(id, "MINE")).toBe(false);
  expect(talk.errors.get().get(id)).toContain("This conversation changed");
  expect(unsent()).toBe("MINE");
  expect(talk.nextTurns.get().get(id)).toMatchObject({
    draft: { model: "another" },
  });
  expect(await bodies(here.storage)).toEqual([
    "Why leave?",
    "answer",
    "from there",
    "answer",
  ]);
  // Sent again, it is stored once and leaves the composer.
  await talk.send(id, "MINE");
  expect((await bodies(here.storage)).slice(4)).toEqual(["MINE"]);
  expect(unsent()).toBe("");
});

test("a message stored though storage reported an error doesn't come back as unsent", async () => {
  const { here } = await replied();
  const storage: StorageAdapter = {
    ...here.storage,
    batch: (writes, origin) =>
      here.storage
        .batch(writes, origin)
        .andThen(() =>
          writes.some(
            (write) =>
              write.kind === "saveTalkRecord" &&
              write.record.kind === "message",
          )
            ? errAsync(failure({ operation: "save" }, "the answer was lost"))
            : okAsync(undefined),
        ),
  };
  const { talk, unsent } = await composing(storage);
  expect(await talk.send(id, "MINE")).toBe(false);
  expect(await bodies(here.storage)).toEqual(["Why leave?", "answer", "MINE"]);
  expect(unsent()).toBe("");
});

test("a sync that begins while a message is being written waits, and replaces neither message", async () => {
  const { here, there, talkOn } = await replied();
  let syncing: ReturnType<typeof syncWorld> | undefined;
  // The discussion has been read and its next number taken. The sync gets
  // all the time it needs before the message is written.
  const { storage } = here;
  const write = storage.batch;
  // In place, so that sync and the discussion share one storage.
  Object.assign(storage, {
    batch: (...args: Parameters<typeof write>) => {
      const says = args[0].some(
        (one) => one.kind === "saveTalkRecord" && one.record.kind === "message",
      );
      if (syncing || !says) return write(...args);
      syncing = syncWorld(here);
      return new ResultAsync(Bun.sleep(100).then(() => write(...args)));
    },
  });
  await talkOn(storage).send(id, "MINE");
  if (!syncing) throw new Error("no message was written");
  await syncing;
  for (const device of [here, there, here]) await value(syncWorld(device));
  const said = await bodies(here.storage);
  expect(said).toContain("MINE");
  expect(said).toContain("from there");
  expect(await bodies(there.storage)).toEqual(said);
});
