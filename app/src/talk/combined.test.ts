/**
 * A discussion on two devices. An agent session never leaves the device that
 * started it, so a reply on the other, or after both replied while apart,
 * goes on in a session of its own (decision 10 of mission worldcrafter-ezlm).
 */
import { expect, test } from "bun:test";
import { errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { loadSessionLog, stepRecordId } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { Completion } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { saveStory } from "../story/store";
import { newStory } from "../story/story";
import { readingBodies, sendBodies } from "../sync/bodies";
import {
  fetchLog,
  listWorlds,
  openWorld,
  syncWorld,
  turnOn,
} from "../sync/client";
import { createFetchTransport } from "../sync/transport";
import { inProcessWorker, memoryBucket } from "../worker/testing";
import {
  loadTopic,
  messageRecordId,
  saveTalk,
  TALK_RECORD_VERSION,
  type TalkMessage,
  type TopicScope,
} from "./records";
import { createTalk, type TalkModel, topicSessionId } from "./talk";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}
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
const answer = (text: string): Completion => ({
  text,
  finishReason: "stop",
  toolCalls: [],
  logprobs: null,
  model: null,
});
const id = "lamp";
const bodies = async (storage: StorageAdapter) =>
  (await value(loadTopic(storage, id))).messages.map(({ body }) => body);

/** A discussion with one turn, on the device it began on and on another. */
async function together(scope: TopicScope = { kind: "world" }) {
  const bucket = memoryBucket();
  const worker = inProcessWorker(undefined, { bucket });
  const transport = createFetchTransport({ fetch: worker.fetch });
  const here = { storage: createMemoryStorage(), transport };
  const there = { storage: createMemoryStorage(), transport };
  await value(saveStory(here.storage, newStory("The lamp goes out."), 1));
  /** What the model was sent, and what it says next. */
  const sent: string[][] = [];
  let next: Complete = () => okAsync(answer("answer"));
  const complete: Complete = (profile, request, options) => {
    const { messages } = request.body as unknown as {
      messages: { role: string; content: string }[];
    };
    sent.push(
      messages.flatMap(({ role, content }) =>
        role === "system" ? [] : [content],
      ),
    );
    return next(profile, request, options);
  };
  const talkOn = (storage: StorageAdapter) =>
    createTalk({ storage, model: () => model, complete });
  const talk = talkOn(here.storage);
  await value(
    talk.start({
      id,
      title: "The lamp",
      scope,
      message: "Why leave?",
    }),
  );
  await value(turnOn({ ...here, name: "World" }));
  const [listed] = await value(listWorlds(transport));
  await value(openWorld({ ...there, world: listed?.world ?? "" }));
  await value(fetchLog(there));

  /** The other device asks and is answered, in its own session, and syncs. */
  const replyThere = async () => {
    const { topic } = await value(loadTopic(there.storage, id));
    const say = (index: number, body: string): TalkMessage => ({
      version: TALK_RECORD_VERSION,
      id: messageRecordId(id, index),
      topic: id,
      index,
      author:
        body === "there answer"
          ? {
              kind: "model",
              profile: "Local",
              model: "local",
              session: "elsewhere",
              requestId: null,
              trace: [],
            }
          : { kind: "human" },
      body,
      calls: [],
      createdAt: 5,
    });
    const messages = topic.messages + 2;
    await value(
      saveTalk(
        there.storage,
        { ...topic, session: "elsewhere", messages, answered: 1 },
        [say(messages - 1, "there question"), say(messages, "there answer")],
      ),
    );
    await value(syncWorld(there));
  };
  return {
    bucket,
    here,
    there,
    talk,
    talkThere: talkOn(there.storage),
    sent,
    replyThere,
    answers: (complete: Complete) => {
      next = complete;
    },
    session: async () =>
      value(loadSessionLog(here.storage, topicSessionId(id))),
  };
}

test("the next reply starts a session that has read what both said", async () => {
  const { here, there, talk, sent, replyThere, session } = await together();
  await value(talk.send(id, "here question"));
  await replyThere();
  await value(syncWorld(here));
  const { topic } = await value(loadTopic(here.storage, id));
  expect(topic).toMatchObject({ session: null, answered: 0, messages: 6 });
  const old = await session();
  const said = [
    "Why leave?",
    "answer",
    "there question",
    "there answer",
    "here question",
    "answer",
  ];
  const shown = await value(talk.nextTurn(id));
  expect(shown.history.map(({ content }) => content)).toEqual(said);

  const turn = await value(talk.send(id, "and now?"));
  expect(turn.status).toBe("done");
  expect(sent.at(-1)?.slice(0, 6)).toEqual(said);
  expect(sent.at(-1)?.at(-1)).toContain("and now?");
  expect(await bodies(here.storage)).toEqual([...said, "and now?", "answer"]);
  expect(turn.log.topic.session).toStartWith(`${topicSessionId(id)}-`);
  // The session it had is as it was.
  expect(await session()).toEqual(old);
  // The one after goes on in the new session.
  const { log } = await value(talk.send(id, "more"));
  expect(log.topic.session).toBe(turn.log.topic.session);
  expect(log.topic.answered).toBe(2);
  await value(syncWorld(here));
  await value(syncWorld(there));
  expect(await bodies(there.storage)).toEqual(await bodies(here.storage));
});

test("an answer on its way while the discussion is combined isn't written; asking again answers it", async () => {
  const { here, talk, sent, replyThere, answers } = await together();
  let arrived = (_: Completion) => {};
  const asked = new Promise<void>((resolve) => {
    answers(
      () =>
        new ResultAsync(
          new Promise((settle) => {
            arrived = (completion) => settle(okAsync(completion));
            resolve();
          }),
        ),
    );
  });
  const turn = talk.send(id, "here question");
  await asked;
  await replyThere();
  await value(syncWorld(here));
  arrived(answer("too late"));
  const ended = await value(turn);
  expect(ended.stop).toMatchObject({ reason: "unanswered" });
  expect(ended.log.topic).toMatchObject({
    session: null,
    answered: 0,
    pending: { run: 1, messageId: messageRecordId(id, 5) },
  });
  const said = [
    "Why leave?",
    "answer",
    "there question",
    "there answer",
    "here question",
  ];
  expect(await bodies(here.storage)).toEqual(said);

  answers(() => okAsync(answer("in full view")));
  const again = await value(talk.resume(id));
  expect(again).toMatchObject({ status: "done", stop: null });
  expect(await bodies(here.storage)).toEqual([...said, "in full view"]);
  // The question is asked once, after all that was said before it.
  expect(sent.at(-1)?.slice(0, 4)).toEqual(said.slice(0, 4));
  expect(
    sent.at(-1)?.filter((content) => /\bhere question/.test(content)),
  ).toHaveLength(1);
});

test("a reply on the device that didn't start it goes on with what was said", async () => {
  const { here, there, talk, talkThere, sent, session } = await together();
  const old = await session();
  const said = ["Why leave?", "answer"];
  // The preview says what sending does.
  const shown = await value(talkThere.nextTurn(id));
  expect(shown.history.map(({ content }) => content)).toEqual(said);

  const turn = await value(talkThere.send(id, "there question"));
  expect(turn).toMatchObject({ status: "done", stop: null });
  expect(turn.log.topic).toMatchObject({ messages: 4, answered: 1 });
  const theirs = turn.log.topic.session;
  expect(theirs).toStartWith(`${topicSessionId(id)}-`);
  expect(sent.at(-1)?.slice(0, 2)).toEqual(said);
  expect(sent.at(-1)?.at(-1)).toContain("there question");
  // The next one goes on in the same session.
  const more = await value(talkThere.send(id, "there more"));
  expect(more.log.topic.session).toBe(theirs);

  // Back on the first device it is that one's turn to start a session.
  await value(syncWorld(there));
  await value(syncWorld(here));
  const back = await value(talk.send(id, "here again"));
  expect(back.status).toBe("done");
  expect(back.log.topic.session).not.toBe(theirs);
  const all = [...said, "there question", "answer", "there more", "answer"];
  expect(sent.at(-1)?.slice(0, 6)).toEqual(all);
  expect(await session()).toEqual(old);
  await value(syncWorld(here));
  await value(syncWorld(there));
  expect(await bodies(there.storage)).toEqual([...all, "here again", "answer"]);
  expect(await bodies(here.storage)).toEqual(await bodies(there.storage));
});

test("both devices reply while apart, each in its own session, and nothing said is lost", async () => {
  const { here, there, talk, talkThere, sent, bucket } = await together();
  await value(talk.send(id, "here question"));
  await value(talkThere.send(id, "there question"));
  await value(syncWorld(there));
  await value(syncWorld(here));
  await value(syncWorld(there));
  const said = [
    "Why leave?",
    "answer",
    "there question",
    "answer",
    "here question",
    "answer",
  ];
  expect(await bodies(here.storage)).toEqual(said);
  expect(await bodies(there.storage)).toEqual(said);
  // Whoever answered, and wherever, each device can open what was sent.
  for (const device of [here, there])
    await value(sendBodies({ ...device, name: "a device" }));
  const steps = new Set<string>();
  for (const device of [here, there]) {
    const reading = readingBodies(device, ({ kind }) => kind);
    const { messages } = await value(loadTopic(device.storage, id));
    for (const { author } of messages) {
      if (author.kind !== "model" || !author.session) continue;
      const log = await value(loadSessionLog(reading, author.session));
      const found = log.steps.map(({ session, index }) =>
        stepRecordId(session, index),
      );
      expect(found).toContain(author.requestId ?? "");
      for (const step of found) steps.add(step);
    }
  }
  expect(steps.size).toBe(3);
  // No two devices sent the same one.
  const keys = [...bucket.held.keys()].map((name) => name.split("/")[3]);
  expect(new Set(keys).size).toBe(keys.length);
  // Either can go on, having read all of it.
  expect((await value(talkThere.send(id, "and now?"))).status).toBe("done");
  expect(sent.at(-1)?.slice(0, 6)).toEqual(said);
});

test("both reply about different things while apart: each message keeps its subject, and an unanswered turn its messages", async () => {
  const { here, there, talk, talkThere, sent, answers } = await together();
  const pad = (excerpt: string): TopicScope => ({
    kind: "scratchpad",
    choice: "selection",
    excerpt,
  });
  await value(talkThere.send(id, "there?", { about: pad("THERE") }));
  // Here a message is added to the turn, and then the model can't be reached.
  let calls = 0;
  answers(() =>
    calls++ > 0
      ? errAsync({ kind: "http", url: "", status: 500, message: "down" })
      : new ResultAsync(
          (async () => {
            await value(talk.add(id, "and here?", pad("ADDED")));
            return ok(answer("half"));
          })(),
        ),
  );
  const stopped = await value(talk.send(id, "here?", { about: pad("HERE") }));
  expect(stopped.status).toBe("stopped");
  await value(syncWorld(there));
  await value(syncWorld(here));
  await value(syncWorld(there));
  for (const { storage } of [here, there]) {
    const { messages } = await value(loadTopic(storage, id));
    expect(messages.map(({ body, about }) => [body, about])).toEqual([
      ["Why leave?", undefined],
      ["answer", undefined],
      ["there?", pad("THERE")],
      ["answer", undefined],
      ["here?", pad("HERE")],
      ["and here?", pad("ADDED")],
    ]);
  }
  // Tried again, the model is told all of it, each with its own context.
  answers(() => okAsync(answer("whole")));
  expect((await value(talk.resume(id))).status).toBe("done");
  const said = sent.at(-1) ?? [];
  expect(said.slice(0, 4)).toEqual([
    "(About the whole story)\n\nWhy leave?",
    "answer",
    "(About chosen Scratchpad excerpt)\n\nthere?",
    "answer",
  ]);
  expect(said[4]).toMatch(/HERE[\s\S]*# The writer says\n\nhere\?$/);
  expect(said[5]).toMatch(/ADDED[\s\S]*while you work\n\nand here\?$/);
  expect(said).toHaveLength(6);
});

test("a question left unanswered on one device is answered on the other", async () => {
  const { here, there, talk, talkThere, sent, answers } = await together();
  answers(() =>
    errAsync({ kind: "http", url: "", status: 500, message: "down" }),
  );
  expect((await value(talk.send(id, "here question"))).status).toBe("stopped");
  await value(syncWorld(here));
  await value(syncWorld(there));
  const view = await value(talkThere.load(id));
  expect(view.stop).toMatchObject({ reason: "unanswered" });

  answers(() => okAsync(answer("answered there")));
  const turn = await value(talkThere.resume(id));
  expect(turn).toMatchObject({ status: "done", stop: null });
  expect(
    sent.at(-1)?.filter((content) => /\bhere question/.test(content)),
  ).toHaveLength(1);
  await value(syncWorld(there));
  await value(syncWorld(here));
  expect(await bodies(here.storage)).toEqual([
    "Why leave?",
    "answer",
    "here question",
    "answered there",
  ]);
  expect((await value(talk.load(id))).stop).toBeNull();
});

test("a Scratchpad discussion shows on the other device what a reply sends along", async () => {
  const { talkThere } = await together({
    kind: "scratchpad",
    choice: "selection",
    excerpt: "The lamp.",
  });
  const view = await value(talkThere.load(id));
  expect(view.scratchpad?.history.map(({ content }) => content)).toEqual([
    "Why leave?",
    "answer",
  ]);
  expect((await value(talkThere.send(id, "And then?"))).status).toBe("done");
});
