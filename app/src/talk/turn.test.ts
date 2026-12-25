/**
 * What a discussion's turn stands: the page closing anywhere in it, a message
 * the writer sends while it runs, and things going to Trash. Every edit is
 * made once, and one Undo takes back all that a message led to.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { loadSessionLog } from "../agent/records";
import { type Complete, runOrigin } from "../agent/runner";
import { scriptInPlace } from "../agent/script-in-place";
import type { ChatMessage, Completion } from "../llm/types";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import type { StoryCommand } from "../story/commands";
import documents from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, loadStory, saveStory } from "../story/store";
import { parseStory } from "../story/story";
import { agentRecords, closePage } from "../test/interrupt";
import { undoChange } from "../undo/undo";
import { loadTopic, type TopicScope } from "./records";
import { createTalk, type TalkModel } from "./talk";

const fixture = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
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
type Call = { name: string; args: object };
const answer = (text: string, ...calls: Call[]): Completion => ({
  text,
  finishReason: calls.length > 0 ? "tool_calls" : "stop",
  toolCalls: calls.map(({ name, args }, index) => ({
    id: `call_${index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  })),
  logprobs: null,
  model: null,
});
const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();
const person = (id: string, name: string): Call => ({
  name: "write",
  args: { actors: [{ ref: `actor:${id}`, name, kind: "person" }] },
});

async function lighthouse(): Promise<StorageAdapter> {
  const storage = createMemoryStorage();
  await value(saveStory(storage, fixture, 1));
  await value(
    storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    ),
  );
  return storage;
}

let storage: StorageAdapter;
let requests: ChatMessage[][];
beforeEach(async () => {
  storage = await lighthouse();
  requests = [];
});
/** Talk whose model says `next` of what it was sent. */
const talk = (
  next: (sent: ChatMessage[]) => Completion | Promise<Completion>,
) => {
  const complete: Complete = (_, request) => {
    const sent = request.body.messages as ChatMessage[];
    requests.push(sent);
    return ResultAsync.fromSafePromise(Promise.resolve(next(sent)));
  };
  return createTalk({
    storage,
    model: () => model,
    complete,
    scripts: scriptInPlace,
  });
};
/** The answers, one after another. */
const saying = (...answers: Completion[]) =>
  talk(() => answers.shift() ?? answer("Yes."));
const last = () => requests.at(-1)?.at(-1)?.content ?? "";
const bodies = async (id = "t") =>
  (await value(loadTopic(storage, id))).messages.map(({ body }) => body);
const world = (message: string) => ({
  id: "t",
  title: "The lamp",
  scope: { kind: "world" } as TopicScope,
  message,
});
const command = (each: StoryCommand) =>
  value(executeStoryCommand(storage, each));

describe("the page closes", () => {
  const add = (text: string): Call => ({
    name: "editProse",
    args: {
      ref: "scene:arrival",
      request: "put her in the first scene",
      insert: [{ after: null, text }],
    },
  });
  const QUESTION = "Add Nell, and put her in the first scene.";
  const ADDED = "Una too, and put her in the first scene.";
  /** Two edits, then a script with two more, then an answer. */
  const next = (sent: ChatMessage[]): Completion => {
    const asked = sent.filter((each) => "tool_calls" in each).length;
    if (asked === 0)
      return answer(
        "I'll add her.",
        { name: "read", args: { refs: ["scene:arrival"] } },
        person("nell", "Nell"),
        add("Nell waved."),
      );
    if (asked === 1)
      return answer("", {
        name: "run",
        args: {
          code: `await write(${JSON.stringify(person("una", "Una").args)});
await editProse(${JSON.stringify(add("Una rowed.").args)});`,
        },
      });
    return answer("Both are in.");
  };
  const text = async () =>
    JSON.stringify(
      (await value(storage.documents.load("doc-arrival"))).content,
    );
  const times = (whole: string, part: string) => whole.split(part).length - 1;
  const people = async () =>
    (await value(loadStory(storage))).actors
      .map(({ id }) => id)
      .filter((id) => id === "nell" || id === "una");

  /**
   * One turn on a page that closes at its batch `at`, counted from 1: that
   * one is stored or not, and nothing after it is. Gives how many there were.
   */
  async function onePage(at: number, stored: boolean): Promise<number> {
    let batches = 0;
    const closed = () => errAsync(failure({ operation: "save" }, "Closed"));
    const page: StorageAdapter = {
      ...storage,
      batch: (writes, origin) => {
        batches++;
        if (batches < at) return storage.batch(writes, origin);
        return batches === at && stored
          ? storage.batch(writes, origin).andThen(closed)
          : closed();
      },
    };
    let added = false;
    const talk = createTalk({
      storage: page,
      model: () => model,
      scripts: scriptInPlace,
      complete: (_, request) => {
        const sent = request.body.messages as ChatMessage[];
        requests.push(sent);
        return new ResultAsync(
          (async () => {
            if (!added) {
              added = true;
              await talk.add("t", ADDED);
            }
            return okAsync(next(sent));
          })(),
        );
      },
    });
    await talk.start(world(QUESTION));
    return batches;
  }

  test.each([
    ["stored", true],
    ["lost", false],
  ])(
    "at any save of a turn, that one %s, and the turn is finished with each edit made once",
    async (kept, stored) => {
      const before = await text();
      const all = await onePage(Number.POSITIVE_INFINITY, true);
      expect(requests).toHaveLength(3);
      expect(all).toBeGreaterThan(15);
      for (let at = 1; at <= all; at++) {
        const where = `batch ${at} of ${all}, ${kept}`;
        storage = await lighthouse();
        requests = [];
        await onePage(at, stored);
        const asked = requests.length;
        // Another page opens the same world.
        const reopened = talk(next);
        const view = await reopened.load("t");
        if (view.isErr()) await value(reopened.start(world(QUESTION)));
        else await value(reopened.resume("t"));
        const { topic, messages } = await value(loadTopic(storage, "t"));
        expect([where, topic.pending]).toEqual([where, undefined]);
        const said = messages.map(({ body }) => body);
        expect([where, said[0], said.at(-1)]).toEqual([
          where,
          QUESTION,
          "I'll add her.\n\nBoth are in.",
        ]);
        expect(times(said.join("\n"), ADDED)).toBe(said.length - 2);
        // What the writer added reached the model, once.
        const sent = requests.at(-1)?.map(({ content }) => content ?? "");
        expect([where, times(sent?.join("\n") ?? "", ADDED)]).toEqual([
          where,
          said.length - 2,
        ]);
        expect([where, await people()]).toEqual([where, ["nell", "una"]]);
        for (const line of ["Nell waved.", "Una rowed."])
          expect([where, times(await text(), line)]).toEqual([where, 1]);
        // Only an answer that was never stored is asked for again.
        expect([where, requests.length <= Math.max(3, asked) + 1]).toEqual([
          where,
          true,
        ]);
        // Both pages' edits are one change.
        const { session } = topic;
        if (session === null) throw new Error("no session");
        await value(undoChange(storage, runOrigin(session, 1).change ?? ""));
        expect([where, await people()]).toEqual([where, []]);
        expect([where, await text()]).toEqual([where, before]);
        expect(await bodies()).toEqual(said);
      }
    },
    60_000,
  );

  test("an edit is saved in one write with the step that made it", async () => {
    const kinds: string[][] = [];
    const { batch } = storage;
    storage.batch = (writes, origin) => {
      if (writes.some(({ kind }) => /^save(Story|Document)/.test(kind)))
        kinds.push(
          writes.flatMap((write) =>
            write.kind === "saveAgentRecord" &&
            write.record.kind !== "story-identity"
              ? [write.record.kind]
              : [],
          ),
        );
      return batch(writes, origin);
    };
    await value(talk(next).start(world(QUESTION)));
    // Two edits, and the script's two as one.
    expect(kinds).toEqual(Array(3).fill(["step", "conversation"]));
  });
});

/**
 * A model that answers each message by its number among those it was sent, so
 * an answer says what it had seen, and one that is said twice shows.
 */
const heard = (sent: readonly ChatMessage[]) =>
  sent.flatMap(({ role, content }) =>
    role === "user"
      ? [
          content
            ?.split(/# The writer (?:says|adds, while you work)\n\n/)
            .at(-1) ?? "",
        ]
      : [],
  );

/** What the context of each message is about; null for one without any. */
const contexts = (sent: readonly ChatMessage[]) =>
  sent.flatMap(({ role, content }) =>
    role === "user"
      ? [/^# Context: (.*)$/m.exec(content ?? "")?.[1] ?? null]
      : [],
  );

describe("a turn is cut off at any save, with a message added to it", () => {
  const FIRST = "Who goes?";
  const REPEATED = "Keep it short.";
  /** Stop, or the page closing with that save stored or lost. */
  const CUTS = ["stop before", "stop after", "close stored", "close lost"];
  type Cut = { at: number; how: string };
  /** What was said before, with the words that are to be said again. */
  const EARLIER = ["Hello?", REPEATED];
  const before = async () => {
    storage = await lighthouse();
    requests = [];
    const service: ReturnType<typeof talk> = talk(async () => {
      if (requests.length === 1) await value(service.add("t", REPEATED));
      return answer(`Earlier ${requests.length}.`);
    });
    await value(service.start(world("Hello?")));
    expect(await bodies()).toEqual([...EARLIER, "Earlier 1.\n\nEarlier 2."]);
    requests = [];
  };
  let answers = 0;
  /**
   * Calls a tool, then answers. Each answer has its own number, and says how
   * many messages it had seen.
   */
  const next = (sent: ChatMessage[]): Completion => {
    answers++;
    const text = `Answer ${answers} to ${heard(sent).length}.`;
    return sent.some(
      (each) => "tool_calls" in each && each.content?.startsWith("Answer"),
    )
      ? answer(text)
      : answer(text, { name: "search", args: { text: "lamp" } });
  };

  /** What the two messages are about, in a conversation about the world. */
  type Subjects = { first?: TopicScope; added?: TopicScope };
  const asking = ({ first }: Subjects) => (first ? { about: first } : {});

  /** One turn, with `adds` sent during model call `during`. */
  async function turn(
    { at, how }: Cut,
    adds: string,
    during: number,
    subjects: Subjects,
  ) {
    const controller = new AbortController();
    const gone = () => errAsync(failure({ operation: "save" }, "Closed"));
    let batches = 0;
    const page: StorageAdapter = {
      ...storage,
      batch: (writes, origin) => {
        batches++;
        const now = batches === at;
        if (how.startsWith("close") && batches > at) return gone();
        if (now && how === "close lost") return gone();
        if (now && how === "stop before") controller.abort();
        const saved = storage.batch(writes, origin);
        if (!now) return saved;
        return how === "close stored"
          ? saved.andThen(gone)
          : saved.map((done) => {
              controller.abort();
              return done;
            });
      },
    };
    const service = createTalk({
      storage: page,
      model: () => model,
      complete: (_, request) => {
        const sent = request.body.messages as ChatMessage[];
        requests.push(sent);
        return new ResultAsync(
          (async () => {
            const said = next(sent);
            if (requests.length === during)
              await service.add("t", adds, subjects.added);
            return okAsync(said);
          })(),
        );
      },
    });
    await service.send("t", FIRST, {
      signal: controller.signal,
      ...asking(subjects),
    });
    return batches;
  }

  const CASES: { adds: string; subjects: Subjects }[] = [
    { adds: "Not Mara.", subjects: {} },
    {
      adds: REPEATED,
      subjects: {
        first: { kind: "scene", scene: "arrival" },
        added: { kind: "record", ref: "actor:mara" },
      },
    },
  ];
  for (const { adds, subjects } of CASES)
    for (const during of [1, 2])
      test(`“${adds}”, during call ${during}`, async () => {
        await before();
        const never = { at: Number.POSITIVE_INFINITY, how: "" };
        const all = await turn(never, adds, during, subjects);
        expect(all).toBeGreaterThan(10);
        /** The kinds of thing that happened, so the test isn't empty. */
        const seen = new Set<string>();
        for (let at = 1; at <= all; at++)
          for (const how of CUTS)
            for (const loads of [false, true]) {
              const where = `${how} save ${at} of ${all}${loads ? ", then a reload" : ""}`;
              const is = (found: unknown, expected: unknown) =>
                expect([where, found]).toEqual([where, expected]);
              answers = 0;
              await before();
              await turn({ at, how }, adds, during, subjects);
              const again = talk(next);
              if (loads) await value(again.load("t"));
              await value(again.resume("t"));
              // The question itself was lost with the page, and is sent again.
              if (!(await bodies()).includes(FIRST))
                await value(again.send("t", FIRST, asking(subjects)));
              const { topic, messages } = await value(loadTopic(storage, "t"));
              is(topic.pending, undefined);
              const human = messages.flatMap(({ author, body }) =>
                author.kind === "human" ? [body] : [],
              );
              const added = human.length > 3;
              seen.add(added ? "added" : "not added");
              is(human, [...EARLIER, FIRST, ...(added ? [adds] : [])]);
              // All of it reached the model as it was sent, once and in order.
              const sent = requests.at(-1) ?? [];
              is(heard(sent), human);
              // Each with the context of what it is about, if that is new.
              if (subjects.first)
                is(contexts(sent).slice(-human.length), [
                  "the whole story",
                  null,
                  "scene:arrival",
                  ...(added ? ["actor:mara"] : []),
                ]);
              // The answer is to all of it, and says nothing twice.
              const answered = messages.at(-1);
              is(answered?.author.kind, "model");
              const said = answered?.body.split("\n\n") ?? [];
              is(said.at(-1)?.endsWith(` to ${human.length}.`), true);
              is(new Set(said).size, said.length);
              // The model knew what it had said, all that the writer sees.
              const turns = sent.map(({ content }) => content);
              for (const part of said.slice(0, -1))
                is(turns.filter((text) => text === part).length, 1);
            }
        expect(seen).toEqual(new Set(["added", "not added"]));
      }, 60_000);

  test("and again while the library's state is made anew", async () => {
    await before();
    // The page closes on the answer, before the library hears of it.
    const steps = closePage(storage, (writes) =>
      agentRecords(writes).some(({ id }) => id.endsWith("/step/000003")),
    );
    await saying(answer("Mara.")).send("t", FIRST);
    expect(steps.closed).toBe(true);
    const { delete: remove } = storage.agentRecords;
    let left = 3;
    storage.agentRecords.delete = (id, origin) =>
      left-- > 0
        ? remove(id, origin)
        : errAsync(failure({ operation: "delete" }, "Closed"));
    const service = saying(answer("Ivo."));
    await value(service.load("t"));
    expect((await service.send("t", "And then?")).isErr()).toBe(true);
    expect(left).toBeLessThan(0);
    storage.agentRecords.delete = remove;
    await value(service.resume("t"));
    expect(
      requests
        .at(-1)
        ?.slice(-3)
        .map(({ content }) => content),
    ).toEqual([
      expect.stringContaining(FIRST),
      "Mara.",
      expect.stringContaining("And then?"),
    ]);
    expect((await bodies()).slice(-4)).toEqual([
      FIRST,
      "Mara.",
      "And then?",
      "Ivo.",
    ]);
  });

  test("as its answer is saved: the next message is sent with that answer", async () => {
    for (let at = 1; at <= 40; at++) {
      const controller = new AbortController();
      storage = await lighthouse();
      requests = [];
      let batches = 0;
      const { batch } = storage;
      storage.batch = (writes, origin) =>
        batch(writes, origin).map((done) => {
          if (++batches === at) controller.abort();
          return done;
        });
      await saying(answer("Mara.")).start(world(FIRST), {
        signal: controller.signal,
      });
      storage.batch = batch;
      const service = saying(answer("Ivo."), answer("Una."));
      if ((await service.load("t")).isErr()) continue;
      const first = await value(service.resume("t"));
      const said = first.log.messages.at(-1)?.body ?? "";
      await value(service.send("t", "And then?"));
      expect([
        at,
        requests
          .at(-1)
          ?.slice(1)
          .map(({ role }) => role),
      ]).toEqual([at, ["user", "assistant", "user"]]);
      expect([at, requests.at(-1)?.[2]?.content]).toEqual([at, said]);
    }
  });
});

describe("the writer adds to a turn", () => {
  test("while the model answers: it gets it with the results of its calls, in order", async () => {
    const service = talk(async (sent) => {
      if (requests.length === 1) {
        await value(service.add("t", "Not Mara."));
        await value(service.add("t", "And be brief."));
        return answer("", { name: "search", args: {} });
      }
      if (requests.length === 3) return answer("He asked to.");
      expect(sent.slice(-2).map(({ content }) => content)).toEqual([
        expect.stringContaining("Not Mara."),
        expect.stringContaining("And be brief."),
      ]);
      return answer("Ivo.");
    });
    const turn = await value(service.start(world("Who goes?")));
    expect(turn.status).toBe("done");
    expect(requests).toHaveLength(2);
    expect(await bodies()).toEqual([
      "Who goes?",
      "Not Mara.",
      "And be brief.",
      "Ivo.",
    ]);
    expect(turn.log.topic.pending).toBeUndefined();
    // The next message is a run of its own.
    await value(service.send("t", "Why him?"));
    const { session } = await value(
      loadSessionLog(storage, turn.log.topic.session ?? ""),
    );
    expect(session.runs.map(({ message }) => message)).toEqual([
      "Who goes?",
      "Why him?",
    ]);
  });

  test("while it gives its last answer: the turn goes on with it", async () => {
    const service = talk(async () => {
      if (requests.length > 1) return answer("Then Ivo.");
      await value(service.add("t", "Not Mara."));
      return answer("Mara.");
    });
    await value(service.start(world("Who goes?")));
    expect(requests).toHaveLength(2);
    expect(last()).toContain("Not Mara.");
    expect(await bodies()).toEqual([
      "Who goes?",
      "Not Mara.",
      "Mara.\n\nThen Ivo.",
    ]);
  });

  test("and stops it: trying again sends both", async () => {
    const controller = new AbortController();
    const service = talk(async () => {
      if (requests.length > 1) return answer("Ivo.");
      await value(service.add("t", "Not Mara."));
      controller.abort();
      return answer("Mara.");
    });
    const stopped = await value(
      service.start(world("Who goes?"), { signal: controller.signal }),
    );
    expect(stopped.status).toBe("cancelled");
    expect(await bodies()).toEqual(["Who goes?", "Not Mara."]);
    await value(service.resume("t"));
    const sent = JSON.stringify(requests.at(-1));
    expect(sent).toContain("Who goes?");
    expect(sent).toContain("Not Mara.");
    expect(await bodies()).toEqual(["Who goes?", "Not Mara.", "Ivo."]);
  });

  test("and another device takes the turn up: one request has both", async () => {
    const controller = new AbortController();
    const service = talk(async () => {
      if (requests.length > 1) return answer("Ivo.");
      await value(service.add("t", "Not Mara."));
      controller.abort();
      return answer("Mara.");
    });
    await value(
      service.start(world("Who goes?"), { signal: controller.signal }),
    );
    // The discussion syncs, and the session stays where it was started.
    for (const { id } of await value(storage.agentRecords.list()))
      if (!id.startsWith("story-identities/"))
        await value(storage.agentRecords.delete(id));
    await value(service.resume("t"));
    expect(requests).toHaveLength(2);
    const sent = JSON.stringify(requests.at(-1));
    expect(sent).toContain("Who goes?");
    expect(sent).toContain("Not Mara.");
    expect(await bodies()).toEqual(["Who goes?", "Not Mara.", "Ivo."]);
  });

  test("with no turn there to take it: nothing is stored", async () => {
    const service = saying(answer("Mara."));
    expect(await value(service.add("t", "Hello?"))).toBeNull();
    await value(service.start(world("Who goes?")));
    expect(await value(service.add("t", "Not Mara."))).toBeNull();
    expect(await bodies()).toEqual(["Who goes?", "Mara."]);
  });
});

describe("things go to Trash", () => {
  test("a person is removed and their scenes put right in one turn", async () => {
    const story = await value(loadStory(storage));
    const scene = story.scenes.find(({ viewpoint }) => viewpoint === "mara");
    if (!scene) throw new Error("no scene of Mara's");
    const service = saying(
      answer("", { name: "remove", args: { refs: ["actor:mara"] } }),
      answer("", {
        name: "write",
        args: {
          scenes: [{ ref: `scene:${scene.id}`, viewpoint: "actor:ivo" }],
        },
      }),
      answer("Ivo has her scenes now."),
    );
    const turn = await value(
      service.start({
        ...world("Take Mara out, and give Ivo her scenes."),
        scope: { kind: "record", ref: "actor:mara" },
      }),
    );
    expect(turn.log.messages[1]).toMatchObject({
      body: "Ivo has her scenes now.",
      calls: [{ ok: true }, { ok: true }],
    });
    const after = await value(loadStory(storage));
    expect(after.trash).toContainEqual({ kind: "actor", id: "mara" });
    expect(after.scenes.find(({ id }) => id === scene.id)?.viewpoint).toBe(
      "ivo",
    );
    // One Undo takes back both.
    await value(
      undoChange(
        storage,
        runOrigin(turn.log.topic.session ?? "", 1).change ?? "",
      ),
    );
    const undone = await value(loadStory(storage));
    expect(undone.trash ?? []).toEqual([]);
    expect(undone.scenes.find(({ id }) => id === scene.id)?.viewpoint).toBe(
      "mara",
    );
  });

  test("between turns: the next message says what went and what came back, once", async () => {
    const service = saying();
    await value(service.start(world("Who goes?")));
    expect(last()).not.toContain("Trash");
    await command({ type: "removeActor", id: "mara" });
    await value(service.send("t", "And now?"));
    expect(last()).toContain("Went to Trash: Mara (actor:mara)");
    await value(service.send("t", "And then?"));
    expect(last()).not.toContain("Mara (actor:mara)");
    await command({ type: "restoreActor", id: "mara" });
    // The writer can read it before sending.
    const next = await value(service.nextTurn("t"));
    expect(JSON.stringify(next.packet)).toContain("No longer in Trash: Mara");
    await value(service.send("t", "Once more?"));
    expect(last()).toContain("No longer in Trash: Mara (actor:mara)");
    expect(await bodies()).toHaveLength(8);
  });

  test("what a conversation is about is in Trash: its messages still go, and say so", async () => {
    const service = saying();
    await value(
      service.start({
        ...world("Who is she?"),
        scope: { kind: "record", ref: "actor:mara" },
      }),
    );
    const about = requests[0]?.at(-1)?.content ?? "";
    await command({ type: "removeActor", id: "mara" });
    await value(service.send("t", "Should she come back?"));
    expect(last()).toContain("Mara (actor:mara) is in Trash");
    expect(last()).toContain("`restore`");
    expect(last()).toContain("Should she come back?");
    expect(last().length).toBeLessThan(about.length);
    await command({ type: "restoreActor", id: "mara" });
    await value(service.send("t", "Good."));
    expect(last()).not.toContain("is in Trash");
    expect(await bodies()).toHaveLength(6);
  });

  test("the passage a conversation quotes was rewritten: its messages still go, and say so", async () => {
    const service = saying();
    await value(
      service.start({
        ...world("Is this kept?"),
        scope: {
          kind: "passage",
          scene: "storm-night",
          documentId: "doc-storm-night",
          blockId: "b_storm1",
          quote: "The wind took the shutters first.",
        },
      }),
    );
    const document = await value(storage.documents.load("doc-storm-night"));
    await value(
      storage.documents.save({
        ...document,
        content: [
          { type: "p", id: "b_storm1", children: [{ text: "Rain first." }] },
        ],
      }),
    );
    await value(service.send("t", "Better?"));
    expect(last()).toContain("now says something else");
    expect(last()).toContain("scene:storm-night");
    expect(last()).toContain("Better?");
    expect(await bodies()).toHaveLength(4);
  });
});
