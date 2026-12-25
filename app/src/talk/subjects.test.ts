/**
 * One conversation about several things: each message can say what it is
 * about, and is sent with the context of that
 * (`docs/rebuild/talk-pages.md`, "What a message is about").
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { packetText } from "../agent/context";
import { loadSessionLog } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { ChatMessage, Completion } from "../llm/types";
import { freshWorld } from "../storage/fresh-world";
import type { StorageAdapter, StoredTalkRecord } from "../storage/types";
import documents from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, saveStory } from "../story/store";
import { parseStory } from "../story/story";
import { fromBackup, versionsOf } from "../test/versions";
import { makeMain } from "../undo/world";
import {
  createSubjectReader,
  listTopics,
  loadTopic,
  messageRecordId,
  readMessage,
  subjectOf,
  type Topic,
  type TopicScope,
} from "./records";
import { type TopicTarget, topicsOn } from "./scope";
import { createTalk, type TalkModel } from "./talk";

const fixture = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();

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

const world: TopicScope = { kind: "world" };
const arrival: TopicScope = { kind: "scene", scene: "arrival" };
const chapter: TopicScope = {
  kind: "chapter",
  chapter: fixture.chapters[0]?.id ?? "",
};
const pad: TopicScope = {
  kind: "scratchpad",
  choice: "selection",
  excerpt: "An idea:\nthe lamp is a lie.",
};
const passage: TopicScope = {
  kind: "passage",
  scene: "arrival",
  documentId: "doc-arrival",
  blockId: "b_arr2",
  quote: "One barrel left.",
};

let storage: StorageAdapter;
let requests: ChatMessage[][];
let next: Complete;
const complete: Complete = (profile, request, options) => {
  requests.push(request.body.messages as ChatMessage[]);
  return next(profile, request, options);
};
const talk = (on = storage) =>
  createTalk({ storage: on, model: () => model, complete });
/** The last request's messages of the writer's, whole. */
const asked = () =>
  (requests.at(-1) ?? []).flatMap(({ role, content }) =>
    role === "user" ? [String(content)] : [],
  );
const start = (run = {}) =>
  value(
    talk().start(
      { id: "t", title: "The lamp", scope: world, message: "Who keeps it?" },
      run,
    ),
  );
const down: Complete = () =>
  errAsync({ kind: "http", url: "", status: 500, message: "down" });

beforeEach(async () => {
  storage = await freshWorld();
  await value(saveStory(storage, fixture, 1));
  await value(
    storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    ),
  );
  requests = [];
  next = () => okAsync(answer("Mara."));
});

describe("one conversation about two pages", () => {
  test("each message is sent with the context of its own subject, and earlier ones keep theirs", async () => {
    await start({ about: arrival });
    const first = asked();
    expect(first).toHaveLength(1);
    expect(first[0]).toContain("# Context: scene:arrival");
    expect(first[0]).toContain("Ivo rows in at dusk.");
    expect(first[0]).toContain(
      "This message is about Scene 1 Arrival. The conversation as a whole is about the story as a whole.",
    );

    // The first page changes before the second message.
    await value(
      executeStoryCommand(storage, {
        type: "updateScene",
        id: "arrival",
        summary: "Ivo swims in.",
      }),
    );
    const { log } = await value(
      talk().send("t", "And here?", { about: chapter }),
    );
    expect(asked()[0]).toBe(first[0] as string);
    expect(asked()[1]).toContain(
      `# Context: ${chapter.kind === "chapter" ? `chapter:${chapter.chapter}` : ""}`,
    );
    expect(asked()[1]).toContain("Ivo swims in.");

    // One without a subject is about the conversation's.
    await value(talk().send("t", "Overall?"));
    expect(asked().slice(0, 1)).toEqual(first);
    expect(asked()[2]).toStartWith("# Context: the whole story");
    expect(asked()[2]).not.toContain("This message is about");

    const { topic, messages } = await value(loadTopic(storage, "t"));
    expect(messages.map((message) => subjectOf(topic, message))).toEqual([
      arrival,
      world,
      chapter,
      world,
      world,
      world,
    ]);
    expect(messages.filter((message) => "about" in message)).toHaveLength(2);
    // What an older build checks says nothing of it.
    expect(topic).toMatchObject({ version: 1, scope: world });
    // No text was taken for the writer's edit of the context.
    const { session } = await value(
      loadSessionLog(storage, log.topic.session ?? ""),
    );
    expect(session.runs.map(({ editedContext }) => editedContext)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a stopped turn goes again with its own subject's context, here or on another device", async () => {
    next = down;
    await start({ about: pad });
    const { topic } = await value(loadTopic(storage, "t"));
    // Older builds refuse any other scope here, and send the text.
    expect(topic.pending?.context.packet.scope).toEqual({ kind: "world" });
    expect(topic.pending?.context.text).toContain("the lamp is a lie.");
    const sent = asked()[0] as string;
    expect(sent).toContain("the lamp is a lie.");

    next = () => okAsync(answer("Mara."));
    const elsewhere = await fromBackup(storage);
    for (const { id } of await value(elsewhere.agentRecords.list()))
      await value(elsewhere.agentRecords.delete(id));
    for (const device of [storage, elsewhere]) {
      expect((await value(talk(device).resume("t"))).status).toBe("done");
      expect(asked()).toEqual([sent]);
    }
  });

  test("a message that joins a turn brings its context when that is new to the turn", async () => {
    next = (...call) => {
      if (requests.length > 1) return down(...call);
      const service = talk();
      return new ResultAsync(
        (async () => {
          await value(service.add("t", "Shorter."));
          // Sent right after another, and still in order.
          await Promise.all([
            value(service.add("t", "Like this?", pad)),
            value(service.add("t", "Or that?", pad)),
          ]);
          return okAsync(answer("Mara."));
        })(),
      );
    };
    await start({ about: arrival });
    const bodies = async () =>
      (await value(loadTopic(storage, "t"))).messages.map(({ body }) => body);
    expect(await bodies()).toEqual([
      "Who keeps it?",
      "Shorter.",
      "Like this?",
      "Or that?",
    ]);
    const contexts = () =>
      asked().map((text) => /^# Context: (.*)$/m.exec(text)?.[1] ?? null);
    const expected = [
      "scene:arrival",
      "the whole story",
      "chosen Scratchpad excerpt",
      null,
    ];
    expect(contexts()).toEqual(expected);
    expect(asked()[2]).toEndWith(
      "# The writer adds, while you work\n\nLike this?",
    );
    // Without the session, as on another device, it is put together again.
    for (const { id } of await value(storage.agentRecords.list()))
      if (!id.startsWith("story-identities/"))
        await value(storage.agentRecords.delete(id));
    next = () => okAsync(answer("Ivo."));
    await value(talk().resume("t"));
    expect(contexts()).toEqual(expected);
  });

  test("a new session is told what each earlier message was about", async () => {
    await start();
    await value(talk().send("t", "And here?", { about: arrival }));
    for (const { id } of await value(storage.agentRecords.list()))
      if (!id.startsWith("story-identities/"))
        await value(storage.agentRecords.delete(id));
    await value(talk().send("t", "Why?"));
    expect(asked().slice(0, 2)).toEqual([
      "(About the whole story)\n\nWho keeps it?",
      "(About scene:arrival)\n\nAnd here?",
    ]);
  });

  test("a message about a passage quotes it, and says when its words have changed", async () => {
    await start({ about: passage });
    expect(asked()[0]).toContain(
      "The passage it is about:\n\n> One barrel left.",
    );
    await value(
      talk().send("t", "And this?", {
        about: { ...passage, quote: "Two barrels left." },
      }),
    );
    expect(asked()[1]).toContain(
      "The passage this message quotes now says something else",
    );
    expect(asked()[1]).not.toContain("Two barrels left.");
  });

  test("a passage without words is refused, and nothing is stored", async () => {
    await start();
    const before = asked().length;
    const sent = await talk().send("t", "And here?", {
      about: { ...passage, quote: " \n" },
    });
    expect(sent._unsafeUnwrapErr()).toEqual({
      kind: "invalid_scope",
      message: "The passage has no words.",
    });
    expect(asked()).toHaveLength(before);
    const { messages } = await value(loadTopic(storage, "t"));
    expect(messages.some(({ body }) => body === "And here?")).toBe(false);
  });

  test("a message about something in Trash still goes, and says so", async () => {
    await start();
    await value(
      executeStoryCommand(storage, {
        type: "removeScene",
        id: "arrival",
      }),
    );
    await value(talk().send("t", "And here?", { about: arrival }));
    expect(asked()[1]).toContain("# Context: scene:arrival");
    expect(asked()[1]).toContain("(scene:arrival) is in Trash");
  });

  test("a Scratchpad conversation can turn to a page, and back to another excerpt", async () => {
    await value(
      talk().start({ id: "p", title: "An idea", scope: pad, message: "Good?" }),
    );
    await value(talk().send("p", "Does it fit here?", { about: arrival }));
    await value(
      talk().send("p", "And this?", {
        about: { ...pad, excerpt: "Or the light is." },
      }),
    );
    await value(talk().send("p", "So?"));
    expect(
      asked().map((text) => [
        text.includes("the lamp is a lie."),
        text.includes("Ivo rows in at dusk."),
        text.includes("Or the light is."),
      ]),
    ).toEqual([
      [true, false, false],
      [false, true, false],
      [false, false, true],
      [true, false, false],
    ]);
  });

  test("what the next turn would send follows the subject, and an edit of it is sent", async () => {
    await start();
    const { packet } = await value(talk().nextTurn("t", undefined, arrival));
    expect(packet.scope).toEqual({ kind: "scene", scene: "arrival" });
    const context = { packet, text: "Only this." };
    const wrong = await talk().send("t", "Here?", { edits: { context } });
    expect(wrong._unsafeUnwrapErr()).toMatchObject({ kind: "invalid_scope" });
    await value(
      talk().send("t", "Here?", { about: arrival, edits: { context } }),
    );
    expect(asked()[1]).toBe("Only this.\n\n# The writer says\n\nHere?");
    expect(packetText(packet)).toContain("This message is about");
  });

  test("a subject with no words, or equal to the conversation's, isn't stored", async () => {
    const empty = await talk().start(
      { id: "e", title: "Empty", scope: world, message: "Hm?" },
      { about: { ...pad, excerpt: " " } },
    );
    expect(empty._unsafeUnwrapErr()).toMatchObject({ kind: "invalid_scope" });
    expect(await value(listTopics(storage))).toEqual([]);
    await start({ about: { kind: "world" } });
    const { messages } = await value(loadTopic(storage, "t"));
    expect(messages[0]).not.toHaveProperty("about");
  });
});

test("a conversation is listed on every page it was about", async () => {
  await start();
  for (const about of [passage, chapter, pad, passage])
    await value(talk().send("t", "And here?", { about }));
  await value(
    talk().start({
      id: "own",
      title: "Arrival",
      scope: arrival,
      message: "Too soon?",
    }),
  );
  let topics = await value(listTopics(storage));
  const read = createSubjectReader(storage);
  let subjects = await value(read(topics));
  const on = (target: TopicTarget) =>
    topicsOn(topics, subjects, target)
      .map(({ id }) => id)
      .sort();
  expect(on({ kind: "world" })).toEqual(["t"]);
  expect(on({ kind: "scene", scene: "arrival" })).toEqual(["own", "t"]);
  expect(on({ kind: "scene", scene: "storm-night" })).toEqual([]);
  expect(on(chapter as TopicTarget)).toEqual(["t"]);
  expect(on({ kind: "scratchpad" })).toEqual(["t"]);
  expect(on({ kind: "record", ref: "actor:mara" })).toEqual([]);

  // Only what has changed is read again.
  const { listForTopic, listOfKind } = storage.talkRecords;
  const again: string[] = [];
  storage.talkRecords.listForTopic = (id) => {
    again.push(id);
    return listForTopic(id);
  };
  storage.talkRecords.listOfKind = (kind) => {
    again.push(kind);
    return listOfKind(kind);
  };
  expect(await value(read(topics))).toEqual(subjects);
  expect(again).toEqual([]);
  await value(
    talk().send("own", "And her?", {
      about: { kind: "record", ref: "actor:mara" },
    }),
  );
  topics = await value(listTopics(storage));
  again.length = 0;
  subjects = await value(read(topics));
  expect(again).toEqual(["own"]);
  expect(on({ kind: "record", ref: "actor:mara" })).toEqual(["own"]);
  expect(on({ kind: "scene", scene: "arrival" })).toEqual(["own", "t"]);
  // Many at once are read in one go, to the same end.
  expect(
    await value(
      createSubjectReader(storage)([
        ...topics,
        ...Array.from({ length: 30 }, (_, at) => ({
          ...(topics[0] as Topic),
          id: `gone-${at}`,
        })),
      ]),
    ),
  ).toEqual(subjects);
});

describe("the subject is kept", () => {
  const abouts = async (from: StorageAdapter, id = "t") =>
    (await value(loadTopic(from, id))).messages.map(({ about }) => about);

  test("by a backup, and by going back to an earlier moment", async () => {
    const versions = versionsOf(storage);
    await start({ about: arrival });
    const then = await versions.now();
    await value(talk().send("t", "And here?", { about: pad }));
    const all = [arrival, undefined, pad, undefined];
    expect(await abouts(storage)).toEqual(all);
    expect(await abouts(await fromBackup(storage))).toEqual(all);

    // Restoring takes back no conversation. A version from then has only what
    // was said by then, and goes on by itself.
    await versions.restore(then);
    expect(await abouts(storage)).toEqual(all);
    const version = await versions.start("Earlier", then);
    await versions.open(version);
    expect(await abouts(storage)).toEqual([arrival, undefined]);
    await value(talk().send("t", "Again?", { about: chapter }));
    const again = [arrival, undefined, chapter, undefined];
    expect(await abouts(storage)).toEqual(again);
    await versions.open("main");
    expect(await abouts(storage)).toEqual(all);

    // Main gains what was said there, beside its own.
    await value(makeMain(storage, version));
    const kept = [];
    for (const { id } of await value(listTopics(storage)))
      kept.push(await abouts(storage, id));
    expect(kept).toHaveLength(2);
    expect(kept).toContainEqual(all);
    expect(kept).toContainEqual(again);
  });

  test("a later build's kind of subject doesn't stop a message from being read", async () => {
    await start({ about: arrival });
    const id = messageRecordId("t", 1);
    const record = await value(storage.talkRecords.load(id));
    const later: StoredTalkRecord = {
      ...record,
      data: { ...(record.data as object), about: { kind: "map", map: "m" } },
    };
    const read = readMessage(later)._unsafeUnwrap();
    expect(read).toMatchObject({ body: "Who keeps it?" });
    expect(read).not.toHaveProperty("about");
    await value(
      storage.batch([{ kind: "saveTalkRecord" as const, record: later }]),
    );
    const topics = await value(listTopics(storage));
    expect((await value(createSubjectReader(storage)(topics))).size).toBe(0);
  });
});
