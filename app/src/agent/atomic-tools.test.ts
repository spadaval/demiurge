import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { BackendProfile, Completion, ToolCall } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import {
  executeStoryCommand,
  loadStory,
  registerTrashGuard,
} from "../story/store";
import { closePage, savesStep } from "../test/interrupt";
import { loadSessionLog } from "./records";
import { type Complete, createAgentRunner } from "./runner";

const profile: BackendProfile = {
  name: "local",
  kind: "generic",
  baseUrl: "https://example.invalid",
  model: "fixture",
  sampler: {},
};
const start = {
  id: "s",
  role: "plan",
  scope: { kind: "world" },
} as const;
const call = (name: string, args: object): ToolCall => ({
  id: "tool",
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const rename = call("write", {
  actors: [{ ref: "actor:ivo", name: "Suggested" }],
});
const answer = (...toolCalls: ToolCall[]): Completion => ({
  text: toolCalls.length ? "" : "Done",
  toolCalls,
  logprobs: null,
  model: null,
  finishReason: toolCalls.length ? "tool_calls" : "stop",
});
const runner = (
  storage: StorageAdapter,
  complete: Complete = () => okAsync(answer()),
) =>
  createAgentRunner({
    storage,
    bindings: { plan: { profile }, prose: { profile } },
    complete,
  });
async function value<T, E>(r: ResultAsync<T, E>) {
  return (await r)._unsafeUnwrap();
}
const name = async (storage: StorageAdapter) =>
  (await value(loadStory(storage))).actors[0]?.name;

/** A session whose page closed once the model had asked for `calls`. */
async function paused(storage: StorageAdapter, ...calls: ToolCall[]) {
  await value(
    executeStoryCommand(storage, {
      type: "addActor",
      id: "ivo",
      name: "Ivo",
      kind: "person",
      notes: "",
    }),
  );
  const agent = runner(storage, () => okAsync(answer(...calls)));
  await value(agent.start(start));
  const page = closePage(storage, savesStep(0));
  expect((await agent.send("s", "Edit")).isErr()).toBe(true);
  expect(page.closed).toBe(true);
  return value(loadSessionLog(storage, "s"));
}

for (const adapter of ["memory", "indexeddb"]) {
  for (const phase of ["before", "after"]) {
    test(`${adapter} interruption ${phase} the mutation batch leaves a matching answer after restart`, async () => {
      const factory = new IDBFactory();
      const open = () =>
        value(openIndexedDbStorage({ name: "atomic", factory }));
      let storage = adapter === "memory" ? createMemoryStorage() : await open();
      await paused(storage, rename);
      const batch = storage.batch;
      const interrupted = () =>
        errAsync(failure({ operation: "save" }, "simulated interruption"));
      const observed: string[][] = [];
      storage.batch = (writes) => {
        if (!writes.some((w) => w.kind === "saveStoryRecord"))
          return batch(writes);
        observed.push(
          writes.flatMap((w) =>
            w.kind === "saveAgentRecord" ? [w.record.kind] : [],
          ),
        );
        return phase === "before"
          ? interrupted()
          : batch(writes).andThen(interrupted);
      };
      const events: string[] = [];
      const result = await runner(storage).resume("s", {
        onEvent: (event) => events.push(event.kind),
      });
      expect(result._unsafeUnwrapErr().kind).toBe("failure");
      expect(observed).toEqual([["step", "conversation"]]);
      // It began, and was never said to be answered.
      expect(events).toEqual(["doing"]);
      storage.batch = batch;
      if (adapter === "indexeddb") {
        storage.close();
        storage = await open();
      }
      const interruptedLog = await value(loadSessionLog(storage, "s"));
      const saved = phase === "after";
      expect(await name(storage)).toBe(saved ? "Suggested" : "Ivo");
      expect(interruptedLog.session.next).toBe(saved ? "model" : "tools");
      expect(interruptedLog.steps[0]?.calls.length).toBe(saved ? 1 : 0);
      if (saved)
        await value(
          executeStoryCommand(storage, {
            type: "updateActor",
            id: "ivo",
            name: "Writer",
          }),
        );
      await value(runner(storage).resume("s"));
      expect(await name(storage)).toBe(saved ? "Writer" : "Suggested");
      const log = await value(loadSessionLog(storage, "s"));
      expect(log.steps[0]?.calls).toHaveLength(1);
      expect(log.steps[0]?.calls[0]?.changes).toMatchObject([
        {
          id: "actor/ivo",
          before: { name: "Ivo" },
          after: { name: "Suggested" },
        },
      ]);
      expect(
        log.session.messages.filter((m) => m.role === "tool"),
      ).toHaveLength(1);
      storage.close();
    });
  }
}

test("IndexedDB aborts earlier writes when the final step cannot be cloned", async () => {
  const factory = new IDBFactory();
  const open = () => value(openIndexedDbStorage({ name: "abort", factory }));
  const storage = await open();
  await paused(storage, rename);
  const batch = storage.batch;
  storage.batch = (writes) =>
    batch(
      writes.map((w) =>
        w.kind === "saveAgentRecord" && w.record.kind === "step"
          ? { ...w, record: { ...w.record, uncloneable: () => {} } }
          : w,
      ),
    );
  expect((await runner(storage).resume("s"))._unsafeUnwrapErr().kind).toBe(
    "failure",
  );
  storage.close();
  const reopened = await open();
  expect(await name(reopened)).toBe("Ivo");
  const log = await value(loadSessionLog(reopened, "s"));
  expect(log.session.next).toBe("tools");
  expect(log.steps[0]?.calls).toHaveLength(0);
  await value(runner(reopened).resume("s"));
  expect(await name(reopened)).toBe("Suggested");
  reopened.close();
});

test("two runners share session ownership without locking other sessions or the story", async () => {
  const storage = createMemoryStorage();
  const gate = Promise.withResolvers<Completion>();
  const entered = Promise.withResolvers<void>();
  const a = runner(storage, () => {
    entered.resolve();
    return ResultAsync.fromSafePromise(gate.promise);
  });
  const b = runner(storage);
  const first = a.start(start);
  expect((await b.start(start))._unsafeUnwrapErr().kind).toBe("busy");
  await value(first);
  const sending = a.send("s", "First");
  await entered.promise;
  try {
    for (const result of await Promise.all([
      b.send("s", "Other"),
      b.resume("s"),
      b.configure("s", { systemPrompt: "Overwrite" }),
      b.start(start),
    ]))
      expect(result._unsafeUnwrapErr()).toEqual({ kind: "busy", id: "s" });
    await value(b.start({ ...start, id: "other" }));
    await value(b.send("other", "Independent"));
    await value(
      executeStoryCommand(storage, {
        type: "addActor",
        id: "ivo",
        name: "Writer",
        kind: "person",
        notes: "",
      }),
    );
  } finally {
    gate.resolve(answer());
  }
  await value(sending);
  await value(b.send("s", "Second"));
  expect(
    (await value(loadSessionLog(storage, "s"))).session.runs.map(
      (r) => r.message,
    ),
  ).toEqual(["First", "Second"]);
  expect(await name(storage)).toBe("Writer");
});

test("a failed agent removal rolls back its held editor, and retry commits it once", async () => {
  const storage = createMemoryStorage();
  await paused(storage, call("remove", { refs: ["actor:ivo"] }));
  const stages: string[] = [];
  registerTrashGuard(storage, () => {
    stages.push("hold");
    return okAsync({
      async rollback() {
        stages.push("rollback");
      },
      async afterCommit() {
        stages.push("commit");
      },
    });
  });
  closePage(
    storage,
    (writes) => writes.some((w) => w.kind === "saveStoryRecord"),
    { stored: false },
  );
  expect((await runner(storage).resume("s")).isErr()).toBe(true);
  expect(stages).toEqual(["hold", "rollback"]);
  await value(runner(storage).resume("s"));
  expect(stages).toEqual(["hold", "rollback", "hold", "commit"]);
});

test("a mixed turn resumes between two mutations, preserving call IDs and prior answers", async () => {
  const storage = createMemoryStorage();
  await paused(
    storage,
    call("read", { refs: ["actor:ivo"] }),
    rename,
    call("write", { actors: [{ ref: "actor:ivo", notes: "Added" }] }),
  );
  const page = closePage(storage, savesStep(2));
  expect((await runner(storage).resume("s")).isErr()).toBe(true);
  expect(page.closed).toBe(true);
  await value(
    executeStoryCommand(storage, {
      type: "updateActor",
      id: "ivo",
      name: "Writer",
    }),
  );
  await value(runner(storage).resume("s"));
  const log = await value(loadSessionLog(storage, "s"));
  expect(log.steps[0]?.calls.map((c) => c.call.id)).toEqual([
    "tool",
    "tool~1",
    "tool~1.2",
  ]);
  expect((await value(loadStory(storage))).actors[0]).toMatchObject({
    name: "Writer",
    notes: "Added",
  });
});
