/**
 * A discussion several times longer than the model's window. What no longer
 * fits is summed up for the model, and the writer goes on seeing all of it.
 */
import { expect, test } from "bun:test";
import { okAsync, type ResultAsync } from "neverthrow";
import { loadSessionLog } from "../agent/records";
import type { Complete } from "../agent/runner";
import { inputTokens } from "../llm/client";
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
