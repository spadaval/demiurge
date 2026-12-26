/**
 * Discussions the last build that kept sessions whole left behind, in every
 * state it could leave one in (`fixtures/earlier-discussions.md`): they open
 * as they were, and going on with one takes its whole session up.
 */
import { beforeEach, expect, test } from "bun:test";
import { okAsync, type ResultAsync } from "neverthrow";
import { loadSessionLog } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { ChatMessage, Completion } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { importWorld } from "../storage/world-file";
import { loadStory } from "../story/store";
import { loadTopic } from "./records";
import { createTalk, type TalkModel, topicSessionId } from "./talk";

const world = new TextDecoder().decode(
  Bun.gunzipSync(
    await Bun.file(
      new URL("fixtures/earlier-discussions.json.gz", import.meta.url),
    ).bytes(),
  ),
);
const model: TalkModel = {
  label: "Local",
  binding: {
    profile: {
      name: "test",
      kind: "generic",
      model: "local",
      baseUrl: "https://example.invalid",
      sampler: {},
    },
  },
};
const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();

let storage: StorageAdapter;
let requests: ChatMessage[][];
let answers: Completion[];
beforeEach(async () => {
  storage = createMemoryStorage();
  await value(importWorld(storage, world));
  requests = [];
  answers = [];
});
const complete: Complete = (_, request) => {
  requests.push(request.body.messages as ChatMessage[]);
  return okAsync(
    answers.shift() ?? {
      text: "Here it is.",
      finishReason: "stop",
      toolCalls: [],
      logprobs: null,
      model: null,
    },
  );
};
const talk = () => createTalk({ storage, model: () => model, complete });
const old = (id: string) => value(loadSessionLog(storage, topicSessionId(id)));
const said = async (id: string) =>
  (await value(loadTopic(storage, id))).messages.map(({ body }) => body);
const actor = async (id: string) =>
  (await value(loadStory(storage))).actors.find((each) => each.id === id);
const contents = (messages: readonly ChatMessage[] = []) =>
  messages.map(({ content }) => content ?? "");

test("an answered one opens whole, and its next message has all that was said and done", async () => {
  const view = await value(talk().load("answered"));
  expect(view.stop).toBeNull();
  expect(view.messages.map(({ calls }) => calls.length)).toEqual([0, 2, 0, 0]);
  const before = await old("answered");
  expect(before.steps).toHaveLength(3);
  expect(before.session.whole).toBe(true);

  const turn = await value(talk().send("answered", "And now?"));
  expect(turn.status).toBe("done");
  expect(await said("answered")).toHaveLength(6);
  expect(turn.log.topic.session).toStartWith("talk-answered-");
  // The same conversation, calls and results included, then the question.
  expect(requests).toHaveLength(1);
  const sent = requests[0] ?? [];
  expect(sent.slice(1, -1)).toEqual(before.session.messages.slice(1));
  expect(sent.at(-1)?.content).toContain("And now?");
  expect(await old("answered")).toEqual(before);

  // From here on it is one session.
  const next = await value(talk().send("answered", "And then?"));
  expect(next.log.topic.session).toBe(turn.log.topic.session);
  expect(requests[1]?.slice(0, sent.length)).toEqual(sent);
});

test("one with calls to tools that are gone goes on, told what they are now", async () => {
  await value(
    storage.batch(
      (await value(storage.agentRecords.listForSession("talk-answered"))).map(
        (record) => ({
          kind: "saveAgentRecord" as const,
          record: JSON.parse(
            JSON.stringify(record).replaceAll(
              '"name":"write"',
              '"name":"addActor"',
            ),
          ),
        }),
      ),
    ),
  );
  const saved = (await old("answered")).session.systemPrompt;
  expect((await value(talk().load("answered"))).messages).toHaveLength(4);
  await value(talk().send("answered", "And now?"));
  expect(JSON.stringify(requests[0])).toContain('"name":"addActor"');
  // The fixture predates the shorter default. Its own instructions still
  // teach write even though the history contains an old addActor call.
  expect(requests[0]?.[0]?.content).toBe(saved);
  expect(saved).toContain("write creates and changes");
});

test("one whose model call failed after an edit is answered, and the edit isn't made again", async () => {
  const tom = await actor("tom");
  expect((await value(talk().load("failed"))).stop).toEqual({
    reason: "model_error",
    error: "Overloaded",
  });
  expect((await value(talk().resume("failed"))).status).toBe("done");
  expect(requests).toHaveLength(1);
  expect(contents(requests[0]).at(-1)).toContain("actor:tom");
  expect(await said("failed")).toEqual(["Add Tom.", "Here it is."]);
  expect(await actor("tom")).toEqual(tom as NonNullable<typeof tom>);
});

test("one closed between two edits keeps the first, and says the second wasn't made", async () => {
  const una = await actor("una");
  expect((await value(talk().load("closed"))).stop?.reason).toBe("unanswered");
  await value(talk().resume("closed"));
  const [first, second] = (requests[0] ?? []).filter(
    ({ role }) => role === "tool",
  );
  expect(first?.content).toContain("Created actor:una");
  expect(second?.content).toBe("This call did not run.");
  expect(await actor("una")).toEqual(una as NonNullable<typeof una>);
  expect(await actor("vic")).toBeUndefined();
  expect((await value(loadTopic(storage, "closed"))).topic.pending).toBe(
    undefined,
  );
});

for (const id of ["stopped", "older"])
  test(`the question of the ${id} one is answered once`, async () => {
    expect((await value(talk().load(id))).stop).not.toBeNull();
    await value(talk().resume(id));
    expect(requests).toHaveLength(1);
    expect(
      contents(requests[0]).filter((text) =>
        text.includes("# The writer says"),
      ),
    ).toHaveLength(1);
    expect(await said(id)).toHaveLength(2);
    await value(talk().resume(id));
    expect(requests).toHaveLength(1);
  });

test("one that a removal ended goes on, and says its subject is in Trash", async () => {
  const view = await value(talk().load("removed"));
  expect(view.messages[1]?.endedByRemoval).toBe(true);
  await value(talk().send("removed", "Bring Ivo back?"));
  expect(contents(requests[0]).at(-1)).toContain("Ivo (actor:ivo) is in Trash");
  expect(await said("removed")).toHaveLength(4);
});
