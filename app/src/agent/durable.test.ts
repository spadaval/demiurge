import { describe, expect, test } from "bun:test";
import type { ChatMessage, ToolCall } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import {
  type DurableConversation,
  type DurableHost,
  type DurableReply,
  openConversation,
} from "./durable";

const call = (id: string, name = "write"): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: `{"id":"${id}"}` },
});
const says = (text: string, ...calls: ToolCall[]): DurableReply => ({
  ok: true,
  text,
  calls,
  tokens: 10,
});
const never = () => new Promise<never>(() => undefined);

type Script = ((
  messages: readonly ChatMessage[],
) => DurableReply | Promise<DurableReply>)[];

/** A host that answers from `script` and remembers what it was asked. */
function host(script: Script, over: Partial<DurableHost> = {}) {
  const asked: (readonly ChatMessage[])[] = [];
  const ran: string[] = [];
  const value: DurableHost = {
    tools: ["write"],
    room: 100_000,
    maxSteps: 5,
    seed: () => ({ messages: [], said: [] }),
    ask: async (messages) => {
      asked.push(messages);
      const next = script.shift();
      if (!next) throw new Error("Asked once too often");
      return next(messages);
    },
    summarize: async () => ({ ok: true, text: "SUMMARY" }),
    run: async (id) => {
      ran.push(id);
      return `did ${id}`;
    },
    answered: async (_id, told) => told,
    ...over,
  };
  return { value, asked, ran };
}

/** `storage` as a page that closed leaves it: nothing it asks for is done. */
function page(storage: StorageAdapter) {
  let closed = false;
  return {
    close: () => {
      closed = true;
    },
    storage: {
      ...storage,
      batch: (writes) =>
        closed
          ? (never() as unknown as ReturnType<StorageAdapter["batch"]>)
          : storage.batch(writes),
    } satisfies StorageAdapter,
  };
}

const open = async (
  storage: StorageAdapter,
  of: DurableHost,
): Promise<DurableConversation> => openConversation(storage, "talk-1", of);

const roles = (messages: readonly ChatMessage[] | undefined) =>
  messages?.map(({ role }) => role).join(" ");

describe("a conversation on pi-durable", () => {
  test("answers several messages at once, also when it closed between them", async () => {
    const both = [
      { id: "m1", text: "One" },
      { id: "m2", text: "Two" },
    ];
    const asked: ChatMessage[] = [
      { role: "user", content: "One" },
      { role: "user", content: "Two" },
    ];
    const whole = host([() => says("Both.")]);
    const talk = await open(createMemoryStorage(), whole.value);
    expect(await talk.say(both)).toEqual({ kind: "answered" });
    expect(whole.asked).toEqual([asked]);
    await talk.close();

    const world = createMemoryStorage();
    const { batch } = world;
    const cut = await open(world, host([]).value);
    const closing = page(world);
    let left = 1;
    // Only the first message is saved before the page is gone.
    world.batch = (writes) =>
      left-- > 0 ? batch(writes) : closing.storage.batch(writes);
    closing.close();
    void cut.say(both);
    while (!(await cut.has("m1"))) await Bun.sleep(0);
    world.batch = batch;
    const again = host([() => says("Both.")]);
    const later = await open(world, again.value);
    expect(await later.has("m1")).toBe(true);
    expect(await later.has("m2")).toBe(false);
    expect(await later.say(both.slice(1))).toEqual({ kind: "answered" });
    expect(again.asked).toEqual([asked]);
    await later.close();
  });

  test("runs calls and goes on after reopening", async () => {
    const world = createMemoryStorage();
    const first = host([
      () => says("On it.", call("a"), call("b")),
      () => says("Done."),
    ]);
    const talk = await open(world, first.value);
    expect(await talk.say([{ id: "m1", text: "Do it" }])).toEqual({
      kind: "answered",
    });
    expect(first.ran).toEqual(["a", "b"]);
    await talk.close();
    const second = host([() => says("Again.")]);
    const later = await open(world, second.value);
    expect(await later.say([{ id: "m2", text: "More" }])).toEqual({
      kind: "answered",
    });
    await later.close();
    expect(second.asked[0]).toEqual([
      { role: "user", content: "Do it" },
      {
        role: "assistant",
        content: "On it.",
        tool_calls: [call("a"), call("b")],
      },
      { role: "tool", tool_call_id: "a", content: "did a" },
      { role: "tool", tool_call_id: "b", content: "did b" },
      { role: "assistant", content: "Done." },
      { role: "user", content: "More" },
    ]);
  });

  test("takes up a page closed during a model call", async () => {
    const world = createMemoryStorage();
    const closing = page(world);
    const reached = Promise.withResolvers<void>();
    const first = host([
      () => says("", call("a")),
      () => {
        reached.resolve();
        return never();
      },
    ]);
    const talk = await open(closing.storage, first.value);
    void talk.say([{ id: "m1", text: "Do it" }]);
    await reached.promise;
    closing.close();
    const second = host([() => says("Done.")]);
    const later = await open(world, second.value);
    expect(await later.goOn()).toEqual({ kind: "answered" });
    expect(second.ran).toEqual([]);
    expect(roles(second.asked[0])).toBe("user assistant tool");
    await later.close();
  });

  test("asks again for a call a closed page left running", async () => {
    const world = createMemoryStorage();
    const closing = page(world);
    const reached = Promise.withResolvers<void>();
    const first = host([() => says("", call("a"), call("b"))], {
      run: () => {
        reached.resolve();
        return never();
      },
    });
    const talk = await open(closing.storage, first.value);
    void talk.say([{ id: "m1", text: "Do it" }]);
    await reached.promise;
    closing.close();
    const second = host([() => says("Done.")]);
    const later = await open(world, second.value);
    expect(await later.goOn()).toEqual({ kind: "answered" });
    expect(second.ran).toEqual(["a", "b"]);
    await later.close();
  });

  test("shows a message sent meanwhile with the results", async () => {
    const answered = Promise.withResolvers<DurableReply>();
    const reached = Promise.withResolvers<void>();
    const only = host([
      () => {
        reached.resolve();
        return answered.promise;
      },
      () => says("Both."),
    ]);
    const talk = await open(createMemoryStorage(), only.value);
    const end = talk.say([{ id: "m1", text: "Do it" }]);
    await reached.promise;
    expect(await talk.join({ id: "m2", text: "And this" })).toBe(true);
    answered.resolve(says("", call("a")));
    expect(await end).toEqual({ kind: "answered" });
    expect(only.asked[1]?.at(-1)).toEqual({
      role: "user",
      content: "And this",
    });
    expect(await talk.join({ id: "m3", text: "Too late" })).toBe(false);
    await talk.close();
  });

  test("answers a message sent during the last model call", async () => {
    const answered = Promise.withResolvers<DurableReply>();
    const reached = Promise.withResolvers<void>();
    const only = host([
      () => {
        reached.resolve();
        return answered.promise;
      },
      () => says("And that."),
    ]);
    const talk = await open(createMemoryStorage(), only.value);
    const end = talk.say([{ id: "m1", text: "Do it" }]);
    await reached.promise;
    await talk.join({ id: "m2", text: "And this" });
    answered.resolve(says("This."));
    expect(await end).toEqual({ kind: "answered" });
    expect(roles(only.asked[1])).toBe("user assistant user");
    await talk.close();
  });

  test("goes on after a failed call, a stop and the limit", async () => {
    const reached = Promise.withResolvers<void>();
    const told: string[] = [];
    const only = host(
      [
        () => ({ ok: false, reason: "failed", message: "No network" }),
        () => says("", call("a")),
        () => {
          reached.resolve();
          return never();
        },
        () => says("", call("b")),
        () => says("", call("c")),
        () => says("Done."),
      ],
      {
        maxSteps: 2,
        answered: async (id, text) => {
          told.push(`${id}: ${text}`);
          return text;
        },
      },
    );
    const talk = await open(createMemoryStorage(), only.value);
    expect(await talk.say([{ id: "m1", text: "Do it" }])).toEqual({
      kind: "failed",
      message: "No network",
    });
    const stopping = talk.goOn();
    await reached.promise;
    await talk.stop();
    expect(await stopping).toEqual({ kind: "stopped" });
    expect(await talk.goOn()).toEqual({ kind: "limit" });
    expect(await talk.goOn()).toEqual({ kind: "answered" });
    expect(told).toEqual(["a: did a", "b: did b", "c: did c"]);
    expect(roles(only.asked.at(-1))).toBe(
      "user assistant tool assistant tool assistant tool",
    );
    await talk.close();
  });

  test("after a stop, every call has an answer", async () => {
    const reached = Promise.withResolvers<void>();
    const told: string[] = [];
    const only = host(
      [
        () => says("", call("a"), call("b"), call("c", "gone")),
        () => says("Done."),
      ],
      {
        run: (_id, signal) =>
          new Promise((_, reject) => {
            signal.addEventListener("abort", () =>
              reject(new Error("stopped")),
            );
            reached.resolve();
          }),
        answered: async (id, text) => {
          told.push(`${id}: ${text}`);
          return text;
        },
      },
    );
    const talk = await open(createMemoryStorage(), only.value);
    const end = talk.say([{ id: "m1", text: "Do it" }]);
    await reached.promise;
    await talk.stop();
    expect(await end).toEqual({ kind: "stopped" });
    expect(told.map((line) => line.slice(0, 2))).toEqual(["a:"]);
    expect(await talk.goOn()).toEqual({ kind: "answered" });
    expect(roles(only.asked[1])).toBe("user assistant tool tool tool");
    await talk.close();
  });

  test("a host that throws leaves the call to be asked for again", async () => {
    const world = createMemoryStorage();
    const first = host([() => says("", call("a"))], {
      run: async () => {
        throw new Error("Storage is full");
      },
    });
    const talk = await open(world, first.value);
    expect(talk.say([{ id: "m1", text: "Do it" }])).rejects.toThrow(
      "Storage is full",
    );
    await talk.say([{ id: "m1", text: "Do it" }]).catch(() => undefined);
    await talk.close();
    const second = host([() => says("Done.")]);
    const later = await open(world, second.value);
    expect(await later.goOn()).toEqual({ kind: "answered" });
    expect(second.ran).toEqual(["a"]);
    await later.close();
  });

  test("takes up a conversation from its messages", async () => {
    const seed: ChatMessage[] = [
      { role: "user", content: "Do it" },
      {
        role: "assistant",
        content: null,
        tool_calls: [call("a", "listScenes")],
      },
      { role: "tool", tool_call_id: "a", content: "none" },
    ];
    const only = host([() => says("Done.")], {
      seed: () => ({
        messages: seed.map((message) => ({ message })),
        said: ["m1"],
      }),
    });
    const talk = await open(createMemoryStorage(), only.value);
    expect(await talk.has("m1")).toBe(true);
    expect(await talk.has("m2")).toBe(false);
    expect(await talk.goOn()).toEqual({ kind: "answered" });
    expect(only.asked[0]).toEqual(seed);
    await talk.close();
  });

  test("summarizes what no longer fits", async () => {
    const summarized: (string | undefined)[] = [];
    const long = "word ".repeat(400);
    const only = host(
      Array.from({ length: 12 }, () => (messages: readonly ChatMessage[]) => ({
        ok: true as const,
        text: long,
        calls: [],
        tokens: JSON.stringify(messages).length / 2,
      })),
      {
        room: 8000,
        summarize: async (messages) => {
          summarized.push(roles(messages));
          return { ok: true, text: "SUMMARY" };
        },
      },
    );
    const talk = await open(createMemoryStorage(), only.value);
    for (let n = 0; n < 12; n++)
      expect(await talk.say([{ id: `m${n}`, text: `${n} ${long}` }])).toEqual({
        kind: "answered",
      });
    expect(summarized.length).toBeGreaterThan(1);
    expect(only.asked.at(-1)?.[0]?.content).toContain("SUMMARY");
    expect(JSON.stringify(only.asked.at(-1)).length / 2).toBeLessThan(8000);
    await talk.close();
  });
});
