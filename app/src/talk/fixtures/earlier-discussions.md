# Discussions from before `worldcrafter-2tw1`

`earlier-discussions.json.gz` is a world exported by the last build that kept
an agent session whole and sent it whole with every step (`c84bbb1a`). Its
discussions are in every state that build could leave one in, and
`earlier.test.ts` opens them and goes on with each.

It was made by that build's own code, so don't make it again with a later one.
If another state is ever needed, unpack that commit (`git archive c84bbb1a
app`), run `bun install` there, save this as `src/talk/make-earlier.ts`, and
run it with `bun`; it prints the file.

```ts
import { errAsync, okAsync } from "neverthrow";
import type { Complete } from "../agent/runner";
import type { Completion } from "../llm/types";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import { exportWorld } from "../storage/world-file";
import { saveStory } from "../story/store";
import { newStory } from "../story/story";
import { loadTopic, topicRecord } from "./records";
import { createTalk, type TalkModel } from "./talk";

const storage = createMemoryStorage();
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
type Call = [name: string, args: object];
const answer = (text: string, ...calls: Call[]): Completion => ({
  text,
  finishReason: calls.length ? "tool_calls" : "stop",
  toolCalls: calls.map(([name, args], index) => ({
    id: `call_${index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  })),
  logprobs: null,
  model: null,
});
const overloaded = () =>
  errAsync({
    kind: "http" as const,
    url: "https://example.invalid",
    status: 503,
    message: "Overloaded",
  });
let clock = 1000;
/** Talk whose model gives `answers` in turn, and is overloaded after them. */
const talk = (...answers: Completion[]) => {
  const complete: Complete = () => {
    const next = answers.shift();
    return next ? okAsync(next) : overloaded();
  };
  return createTalk({ storage, model: () => model, complete, now: () => ++clock });
};
const actor = (id: string, name: string): Call => [
  "write",
  { actors: [{ ref: `actor:${id}`, name, kind: "person" }] },
];
const about = (id: string, message: string) => ({
  id,
  title: id,
  scope: { kind: "world" } as const,
  message,
});

const story = newStory("The lamp goes out.");
(
  await saveStory(
    storage,
    {
      ...story,
      actors: [
        { id: "mara", name: "Mara", kind: "person", notes: "Keeps the light." },
        { id: "ivo", name: "Ivo", kind: "person", notes: "Rows the boat." },
      ],
    },
    1,
  )
)._unsafeUnwrap();

// Two turns, both answered, with calls.
const answered = talk(
  answer("I'll look.", ["read", { refs: ["actor:mara"] }], actor("nell", "Nell")),
  answer("Nell is in."),
  answer("Because of the tide."),
);
(await answered.start(about("answered", "Add Nell.")))._unsafeUnwrap();
(await answered.send("answered", "Why does Mara stay?"))._unsafeUnwrap();

// The second model call failed, after an edit.
(await talk(answer("", actor("tom", "Tom"))).start(about("failed", "Add Tom.")))._unsafeUnwrap();

// The page closed between two edits of one answer.
const { batch } = storage;
let answers = 0;
storage.batch = (writes) => {
  const ran = batch(writes);
  return writes.some((w) => w.kind === "saveStoryRecord") && ++answers === 1
    ? ran.andThen(() => errAsync(failure({ operation: "save" }, "The page closed")))
    : ran;
};
const closed = await talk(answer("", actor("una", "Una"), actor("vic", "Vic"))).start(
  about("closed", "Add Una and Vic."),
);
if (closed.isOk()) throw new Error("expected an interruption");
storage.batch = batch;

// The writer stopped it before the first answer.
const controller = new AbortController();
(
  await createTalk({
    storage,
    model: () => model,
    now: () => ++clock,
    complete: () => {
      controller.abort();
      return errAsync({ kind: "aborted", url: "", message: "Stopped" });
    },
  }).start(about("stopped", "Who rows?"), { signal: controller.signal })
)._unsafeUnwrap();

// Removing its subject ended the turn.
(
  await talk(answer("", ["remove", { refs: ["actor:ivo"] }])).start({
    ...about("removed", "Take Ivo out."),
    scope: { kind: "record", ref: "actor:ivo" },
  })
)._unsafeUnwrap();

// From before a topic named its unanswered question.
(await talk().start(about("older", "Who keeps the light?")))._unsafeUnwrap();
const older = (await loadTopic(storage, "older"))._unsafeUnwrap().topic;
const { pending: _, ...unnamed } = older;
(await storage.talkRecords.save(topicRecord(unnamed)))._unsafeUnwrap();
const session = (await storage.agentRecords.load("talk-older/session"))._unsafeUnwrap();
const data = structuredClone(session.data) as Record<string, any>;
delete data.mode;
delete data.executionId;
delete data.toolSources;
delete data.runs[0].messageId;
(await storage.agentRecords.save({ ...session, data }))._unsafeUnwrap();

const file = (await exportWorld(storage))._unsafeUnwrap();
console.log(typeof file === "string" ? file : JSON.stringify(file));
```
