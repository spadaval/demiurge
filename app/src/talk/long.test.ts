/**
 * A discussion several times longer than the model's window. What no longer
 * fits is summed up for the model, and the writer goes on seeing all of it.
 */
import { expect, test } from "bun:test";
import { okAsync, ResultAsync } from "neverthrow";
import { transcript } from "../agent/conversation";
import { loadSessionLog } from "../agent/records";
import { type Complete, fitting } from "../agent/runner";
import { checkRequest, inputTokens } from "../llm/client";
import type { ChatMessage, Completion } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import { saveStory } from "../story/store";
import { newStory } from "../story/story";
import { loadTopic } from "./records";
import { createTalk, type TalkModel } from "./talk";

const WINDOW = 32_000;
const model: TalkModel = {
  label: "Local",
  binding: {
    profile: {
      name: "test",
      kind: "generic",
      model: "local",
      baseUrl: "https://example.invalid",
      sampler: {},
      contextTokens: WINDOW,
    },
  },
};
const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();
const contents = (messages: readonly ChatMessage[]) =>
  messages.map(({ content }) => content ?? "").join("\n");

/**
 * A model that knows only what it is sent: it sums up by listing what was
 * decided, and answers a question with the decisions it can still find.
 */
function forgetful() {
  const asked: { summary: boolean; tokens: number; messages: ChatMessage[] }[] =
    [];
  const decided = (text: string) => [
    ...new Set(text.match(/DECIDED \d+: \w+/g) ?? []),
  ];
  const complete: Complete = (_, { body }) => {
    const messages = body.messages as ChatMessage[];
    const summary = body.tools === undefined;
    asked.push({
      summary,
      messages,
      tokens: inputTokens({
        messages,
        ...(summary ? {} : { tools: body.tools as never }),
      }),
    });
    const question = messages.at(-1)?.content ?? "";
    const reading = !summary && question.includes("Look it up.");
    const answer: Completion = {
      text: summary
        ? `The writer decided:\n${decided(contents(messages)).join("\n")}`
        : question.includes("What did we decide?")
          ? decided(contents(messages)).join("; ")
          : reading
            ? ""
            : `Noted. ${"The tide comes in and goes out. ".repeat(160)}`,
      finishReason: reading ? "tool_calls" : "stop",
      toolCalls: reading
        ? [
            {
              id: "call_0",
              type: "function",
              function: { name: "search", arguments: "{}" },
            },
          ]
        : [],
      logprobs: null,
      model: null,
    };
    return okAsync(answer);
  };
  return { asked, complete };
}

test("it goes on after it was summed up, knows what was decided, and the writer sees every message", async () => {
  const storage = createMemoryStorage();
  await value(saveStory(storage, newStory("The lamp goes out."), 1));
  const { asked, complete } = forgetful();
  // Another page each time, as after days away.
  const talk = () => createTalk({ storage, model: () => model, complete });
  const colours = ["green", "red", "amber", "white"];
  const said: string[] = [];
  const turns = 50;
  for (let turn = 1; turn <= turns; turn++) {
    const message = `DECIDED ${turn}: ${colours[turn % 4]}. ${turn % 5 === 0 ? "Look it up." : "Go on."}`;
    said.push(message);
    const outcome = await value(
      turn === 1
        ? talk().start({
            id: "t",
            title: "Lamps",
            scope: { kind: "world" },
            message,
          })
        : talk().send("t", message),
    );
    expect([turn, outcome.status]).toEqual([turn, "done"]);
  }
  const summaries = () => asked.filter(({ summary }) => summary).length;
  expect(summaries()).toBeGreaterThan(3);
  // Nothing was sent that the model has no room for.
  expect(Math.max(...asked.map(({ tokens }) => tokens))).toBeLessThan(WINDOW);

  const { topic, messages } = await value(loadTopic(storage, "t"));
  expect(
    messages.flatMap(({ author, body }) =>
      author.kind === "human" ? [body] : [],
    ),
  ).toEqual(said);
  expect(messages).toHaveLength(turns * 2);
  const all = contents(
    messages.map(({ body }) => ({ role: "user", content: body })),
  );
  // Bytes in two are the tokens the app counts.
  expect(all.length / 2).toBeGreaterThan(WINDOW * 3);

  const everything = said.map((each) => each.split(".")[0]).join("; ");
  await value(talk().send("t", "What did we decide?"));
  const answered = async () =>
    (await value(loadTopic(storage, "t"))).messages.at(-1)?.body;
  expect(await answered()).toBe(everything);
  // The model was sent a summary and the newest messages, not all of them.
  expect(contents(asked.at(-1)?.messages ?? [])).not.toContain(
    "DECIDED 2: amber. Go on.",
  );

  // Every request can be read back as it was sent.
  const log = await value(loadSessionLog(storage, topic.session ?? ""));
  expect(log.steps.map(({ request }) => request.body.messages)).toEqual(
    asked.map(({ messages }) => messages as never),
  );

  // The library's own state isn't needed: it is made again from the records.
  const states = await value(
    storage.agentRecords.listForSession(`${topic.session}/state`),
  );
  expect(states.length).toBeGreaterThan(0);
  for (const { id } of states) await value(storage.agentRecords.delete(id));
  const before = summaries();
  await value(talk().send("t", "What did we decide?"));
  expect(await answered()).toBe(everything);
  expect(summaries()).toBe(before);
});

/** Talk over a new world whose model says `next`, and the requests it had. */
async function scripted(
  next: (sent: ChatMessage[], count: number) => Promise<Partial<Completion>>,
) {
  const storage = createMemoryStorage();
  await value(saveStory(storage, newStory("The lamp goes out."), 1));
  const summed: string[] = [];
  const asked: ChatMessage[][] = [];
  const says = async (
    messages: ChatMessage[],
    summary: boolean,
  ): Promise<Completion> => {
    if (summary) summed.push(contents(messages));
    else asked.push(messages);
    return {
      text: summary ? "SUMMARY" : "",
      finishReason: "stop",
      toolCalls: [],
      logprobs: null,
      model: null,
      ...(summary ? {} : await next(messages, asked.length)),
    };
  };
  // As the app's client, which sends nothing that doesn't fit.
  const complete: Complete = (profile, request) =>
    new ResultAsync(Promise.resolve(checkRequest(profile, request))).andThen(
      () =>
        ResultAsync.fromSafePromise(
          says(
            request.body.messages as ChatMessage[],
            request.body.tools === undefined,
          ),
        ),
    );
  const talk = createTalk({ storage, model: () => model, complete });
  return { storage, talk, summed, asked };
}
const calls = (name: string, args: object): Partial<Completion> => ({
  finishReason: "tool_calls",
  toolCalls: [
    {
      id: "call_0",
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    },
  ],
});
const topic = (message: string) => ({
  id: "t",
  title: "Lamps",
  scope: { kind: "world" as const },
  message,
});

test("messages added to a turn that are summed up before any request had them count as given", async () => {
  // Fill the window with the additions alone, regardless of prompt size.
  const line = "The tide comes in and goes out. ";
  const page = line.repeat(
    Math.ceil(WINDOW / 4 / inputTokens({ prompt: line })),
  );
  const added = [1, 2, 3, 4].map((n) => `ADDED ${n}. ${page}`);
  const { storage, talk, summed, asked } = await scripted(async (_, count) => {
    if (count > 1) return { text: "All read." };
    for (const each of added) await value(talk.add("t", each));
    return calls("search", {});
  });
  const turn = await value(talk.start(topic("Read these.")));
  expect(summed.join("\n")).toContain("ADDED 1.");
  const seen = summed.join("\n") + contents(asked.at(-1) ?? []);
  for (const n of [1, 2, 3, 4]) expect(seen).toContain(`ADDED ${n}.`);
  expect(contents(asked.at(-1) ?? [])).not.toContain("ADDED 1.");
  expect([turn.status, turn.log.topic.pending]).toEqual(["done", undefined]);
  expect(turn.log.messages.at(-1)?.body).toBe("All read.");
  expect(asked).toHaveLength(2);
  const log = await value(
    loadSessionLog(storage, turn.log.topic.session ?? ""),
  );
  expect(log.steps.at(-1)?.joined).toBe(4);
});

test("a call too long to sum up whole is cut in its middle, and not left out", () => {
  const { count, messages } = fitting(
    [
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_0",
            type: "function",
            function: {
              name: "write",
              arguments: `OPENING ${"The tide comes in. ".repeat(4000)} CLOSING`,
            },
          },
        ],
      },
    ],
    "",
    "",
    2000,
  );
  expect(count).toBe(1);
  const cut = transcript(messages);
  expect(inputTokens({ messages })).toBeLessThan(2100);
  for (const part of ["[Co-author calls write]", "OPENING", "[…]", "CLOSING"])
    expect(cut).toContain(part);
});
