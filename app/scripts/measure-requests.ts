/**
 * Measures what stored model requests and agent records take on the server
 * (docs/rebuild/sync.md, "What requests and sessions cost"): days of a heavy
 * year of working with models, over the app's own request builder, talk pages
 * and proposals, with a model that answers from a list of words.
 *
 *     bun run measure:requests
 *
 * It reports each kind of record as the device stores it, and compressed in
 * two ways: each record alone in base64, as a bundle of the log is, and with
 * the lines a session or a document's requests repeat said only once.
 */
import { readFileSync } from "node:fs";
import { okAsync, type ResultAsync } from "neverthrow";
import { toolTurnContent } from "../src/agent/co-author-tools";
import { packetText } from "../src/agent/context";
import { createProposalService } from "../src/agent/proposals";
import { loadSessionLog } from "../src/agent/records";
import type { Complete } from "../src/agent/runner";
import { writingBudget } from "../src/app/generation";
import { buildContext } from "../src/context/builder";
import { gatherBibleContext, gatherWorldContext } from "../src/context/gather";
import { createRequestStore } from "../src/context/requests";
import type { BackendProfile, ToolCall } from "../src/llm/types";
import { isLinked, isLocalAgentRecord } from "../src/storage/change-log";
import { createMemoryStorage } from "../src/storage/memory";
import type { JsonValue, StorageAdapter } from "../src/storage/types";
import { saveStory } from "../src/story/store";
import { parseStory } from "../src/story/story";
import { prepareWiki } from "../src/story/wiki";
import { createTalk } from "../src/talk/talk";
import { createTimelineStore } from "../src/time/store";
import { createWorldStore } from "../src/world/store";
import { SAMPLE_DAYS, sum, YEAR_DAYS } from "./measure-history/browser";

/** A heavy day with models, beside the 2,000 words `measure:history` types. */
const DAY = {
  /** Requests for prose, retries included, … */
  generations: 40,
  /** … of which this many were edited before they were sent. */
  edited: 8,
  /** Discussions, one of the whole world and the rest of a scene. */
  topics: 4,
  /** What the writer says in each. */
  turns: 5,
  /** Rounds of tool calls before each answer, of two calls each. */
  rounds: 2,
  /** Texts processed into suggested changes to the World. */
  proposals: 2,
};
const SCENE_WORDS = 2000;
const PARAGRAPH_WORDS = 80;

const profile: BackendProfile = {
  name: "planner",
  kind: "openrouter",
  baseUrl: "https://example.invalid/v1",
  model: "measured",
  sampler: { temperature: 0.7 },
  // The largest writing request the app then builds is about 28,000 tokens.
  contextTokens: 32_000,
};

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> => {
  const settled = await result;
  if (settled.isErr()) throw new Error(JSON.stringify(settled.error));
  return settled.value;
};

const words = readFileSync(
  new URL("../../docs/philosophy.md", import.meta.url),
  "utf8",
)
  .split(/[^\p{L}'’]+/u)
  .filter(Boolean);

function writer(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (count: number) =>
    Array.from(
      { length: count },
      () => words[Math.floor(next() * words.length)] ?? "",
    ).join(" ");
  const upTo = (count: number) => Math.floor(next() * count);
  return { next, pick, upTo };
}

/** The world on day `day`: a scene for each day, and a full World section. */
async function world(day: number, w: ReturnType<typeof writer>) {
  const storage = createMemoryStorage();
  const actors = Array.from({ length: 100 }, (_, i) => ({
    id: `a${i}`,
    kind: "person",
    name: w.pick(2),
    notes: w.pick(60),
  }));
  const events = Array.from({ length: day }, (_, i) => ({
    id: `e${i}`,
    label: w.pick(4),
    summary: w.pick(25),
  }));
  const parsed = parseStory(
    JSON.stringify({
      version: 1,
      premise: w.pick(40),
      actors,
      drives: actors.slice(0, 40).map(({ id }, i) => ({
        id: `d${i}`,
        actorId: id,
        want: w.pick(8),
        stakes: w.pick(8),
        method: w.pick(8),
        origins: [],
        relations: [],
        turns: [],
      })),
      facts: Array.from({ length: day }, (_, i) => ({
        id: `f${i}`,
        text: w.pick(15),
        about: [{ id: `a${w.upTo(100)}`, kind: "actor" }],
      })),
      readerQuestions: Array.from({ length: 30 }, (_, i) => ({
        id: `r${i}`,
        question: w.pick(10),
      })),
      scenes: events.map((event, i) => ({
        id: `s${i}`,
        title: w.pick(4),
        documentId: `scene-${i}`,
        chapter: `Chapter ${Math.floor(i / 8)}`,
        summary: w.pick(30),
        actors: [...new Set([w.upTo(100), w.upTo(100), w.upTo(100)])].map(
          (n) => `a${n}`,
        ),
        depicts: [event.id],
        pressures: [`d${w.upTo(40)}`],
      })),
      openQuestions: Array.from({ length: 20 }, (_, i) => ({
        id: `o${i}`,
        question: w.pick(12),
        about: [],
        candidates: [],
        conflict: false,
        leftOpen: "",
      })),
      causes: [],
      deliberateGaps: [],
      timeline: {
        version: 1,
        constraints: [],
        correspondences: [],
        events,
        follows: [],
        frames: [],
        placements: [],
        positions: [],
        reveals: [],
        worldUnit: "day",
      },
    }),
  );
  if (parsed.isErr()) throw new Error(JSON.stringify(parsed.error));
  await value(saveStory(storage, parsed.value, 1));
  await value(
    storage.batch(
      events.map((_, i) => ({
        kind: "saveDocument" as const,
        record: {
          id: `scene-${i}`,
          title: `Scene ${i}`,
          content: Array.from(
            { length: SCENE_WORDS / PARAGRAPH_WORDS },
            (_, p) => ({
              type: "p",
              id: `b${i}x${p}`,
              children: [{ text: w.pick(PARAGRAPH_WORDS) }],
            }),
          ) as unknown as JsonValue,
          updatedAt: 1,
        },
      })),
    ),
  );
  await value(prepareWiki(storage, 1));
  return storage;
}

const call = (name: string, args: object, id: string): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

async function generate(
  storage: StorageAdapter,
  day: number,
  w: ReturnType<typeof writer>,
) {
  const requests = createRequestStore(storage);
  const documentId = `scene-${day - 1}`;
  const { content } = await value(storage.documents.load(documentId));
  const articles = createWorldStore(storage, {
    renameDocument: () => okAsync(undefined) as never,
  });
  const timeline = createTimelineStore(storage, articles);
  for (let i = 0; i < DAY.generations; i++) {
    const { entries, position, about, earlier } = await value(
      gatherWorldContext(articles, timeline, documentId, storage),
    );
    const packet = await value(gatherBibleContext(storage, documentId));
    const after = `b${day - 1}x${w.upTo(SCENE_WORDS / PARAGRAPH_WORDS)}`;
    const built = buildContext({
      documentId,
      // The app checks a document before it gets here; these are paragraphs.
      content: content as never,
      cursor: { blockId: after, offset: 0 },
      entries,
      position,
      ...(about ? { about } : {}),
      ...(earlier ? { earlier } : {}),
      pins: [],
      bible: packet && {
        packet,
        selection: { pinned: [], excluded: [] },
      },
      instruction: w.pick(20),
      profile,
      layout: "chat",
      stream: true,
      budget: writingBudget(profile),
    });
    if (built.isErr()) throw new Error(JSON.stringify(built.error));
    const saved = await value(requests.save(built.value, after));
    if (i < DAY.edited)
      await value(requests.revise(saved.id, built.value.request));
  }
}

async function discuss(
  storage: StorageAdapter,
  day: number,
  w: ReturnType<typeof writer>,
  { topics, turns }: { topics: number; turns: number } = DAY,
) {
  let calls = 0;
  const complete: Complete = () => {
    const answers = calls % (DAY.rounds + 1) === DAY.rounds;
    calls++;
    return okAsync({
      text: w.pick(answers ? 250 : 20),
      logprobs: null,
      toolCalls: answers
        ? []
        : [
            call("read", { refs: [`actor:a${w.upTo(100)}`] }, `c${calls}`),
            call("search", { text: w.pick(1) }, `d${calls}`),
          ],
      finishReason: answers ? "stop" : "tool_calls",
      model: "measured",
    });
  };
  const talk = createTalk({
    storage,
    model: () => ({ binding: { profile }, label: "Planner" }),
    complete,
  });
  for (let t = 0; t < topics; t++) {
    const { log } = await value(
      talk.start({
        id: `topic-${t}`,
        title: w.pick(5),
        scope:
          t === 0
            ? { kind: "world" }
            : { kind: "scene", scene: `s${w.upTo(day)}` },
        message: w.pick(40),
      }),
    );
    for (let i = 1; i < turns; i++)
      await value(talk.send(log.topic.id, w.pick(40)));
  }
}

async function propose(
  storage: StorageAdapter,
  day: number,
  w: ReturnType<typeof writer>,
) {
  for (let i = 0; i < DAY.proposals; i++) {
    let step = 0;
    const complete: Complete = () => {
      step++;
      const id = `${i}x${step}`;
      return okAsync({
        text: step > 3 ? w.pick(40) : "",
        logprobs: null,
        toolCalls:
          step > 3
            ? []
            : step < 3
              ? [
                  call("show", { ref: `scene:s${w.upTo(day)}` }, `q${id}`),
                  call("show", { ref: `actor:a${w.upTo(100)}` }, `r${id}`),
                ]
              : Array.from({ length: 6 }, (_, n) =>
                  call(
                    "addActor",
                    {
                      id: `new${i}x${n}`,
                      kind: "person",
                      name: w.pick(2),
                      notes: w.pick(40),
                    },
                    `m${id}x${n}`,
                  ),
                ),
        finishReason: step > 3 ? "stop" : "tool_calls",
        model: "measured",
      });
    };
    const staged = await value(
      createProposalService({
        storage,
        binding: { profile },
        complete,
      }).stage({
        source: { kind: "Scratchpad", text: w.pick(400) },
      }),
    );
    if (staged.state !== "pending")
      throw new Error(`the proposal ${staged.state}: ${staged.reason}`);
  }
}

interface Size {
  readonly records: number;
  /** Bytes of JSON on the device. */
  readonly stored: number;
  /** Base64 of each record compressed alone; 0 for one that isn't sent. */
  readonly alone: number;
  /** The same, with each line said once in its session or document. */
  readonly once: number;
}
type Day = Record<string, Size>;

const sent = (json: string) =>
  Buffer.from(Bun.gzipSync(Buffer.from(json))).toString("base64").length;

/**
 * `value` with every long line that `known` has replaced by its number there.
 * New ones are added, so the records before it are all it takes to read it.
 */
function sayOnce(value: unknown, known: Map<string, number>): unknown {
  if (typeof value === "string")
    return value.length < 40
      ? value
      : value.split("\n").map((line) => {
          if (line.length < 40) return line;
          const at = known.get(line);
          if (at === undefined) known.set(line, known.size);
          return at ?? line;
        });
  if (Array.isArray(value)) return value.map((item) => sayOnce(item, known));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, sayOnce(item, known)]),
  );
}

async function measureDay(day: number): Promise<Day> {
  const w = writer(day);
  const storage = await world(day, w);
  await generate(storage, day, w);
  await discuss(storage, day, w);
  await propose(storage, day, w);
  const sizes: Record<string, Size> = {};
  const groups = new Map<string, Map<string, number>>();
  const count = (
    kind: string,
    group: string,
    record: unknown,
    stays = false,
  ) => {
    const known = groups.get(group) ?? new Map<string, number>();
    groups.set(group, known);
    const json = JSON.stringify(record);
    const was = sizes[kind] ?? { records: 0, stored: 0, alone: 0, once: 0 };
    sizes[kind] = {
      records: was.records + 1,
      stored: was.stored + Buffer.byteLength(json),
      alone: was.alone + (stays ? 0 : sent(json)),
      once:
        was.once + (stays ? 0 : sent(JSON.stringify(sayOnce(record, known)))),
    };
  };
  const { requests, agentRecords } = await value(storage.dump());
  for (const record of requests)
    count("request", `document:${record.documentId}`, record);
  for (const record of agentRecords)
    if (isLinked("agentRecords", record.id))
      count(
        record.kind,
        record.sessionId,
        record,
        isLocalAgentRecord("agentRecords", record.id),
      );
  return sizes;
}

/** Turns of the one long discussion. */
const LONG_TURNS = 120;

/** What each model call of one long discussion sends, from first to last. */
async function measureLong() {
  const day = 150;
  const w = writer(day);
  const storage = await world(day, w);
  await discuss(storage, day, w, { topics: 1, turns: LONG_TURNS });
  const records = await value(
    storage.agentRecords.listForSession("talk-topic-0"),
  );
  const state = await value(
    storage.agentRecords.listForSession("talk-topic-0/state"),
  );
  const { steps, session } = await value(
    loadSessionLog(storage, "talk-topic-0"),
  );
  const said = session.runs.flatMap(({ message, context }) => [
    message,
    packetText(context),
  ]);
  const answers = steps.flatMap((step) => [
    ...(step.response.ok ? [step.response.completion.text] : []),
    ...step.calls.map(({ result }) => toolTurnContent(result)),
  ]);
  const wire = (kind: string) =>
    records
      .filter((record) => record.kind === kind)
      .map((record) => sent(JSON.stringify(record)) * 0.75);
  const sizes = wire("step");
  const part = Math.floor(sizes.length / 4);
  return {
    turns: LONG_TURNS,
    calls: steps.filter(({ summary }) => !summary).length,
    summaries: steps.filter(({ summary }) => summary).length,
    /** As the app counts tokens, two bytes to one. */
    windows:
      Buffer.byteLength([...said, ...answers].join("")) /
      2 /
      (profile.contextTokens ?? 1),
    firstQuarter: sum(sizes.slice(0, part)) / part,
    lastQuarter: sum(sizes.slice(-part)) / part,
    largest: Math.max(...sizes),
    run: sum(wire("run")) / LONG_TURNS,
    all: sum(records.map((record) => sent(JSON.stringify(record)) * 0.75)),
    // What a step was when it held its whole request.
    whole: sum(steps.map((step) => sent(JSON.stringify(step)) * 0.75)),
    device: Buffer.byteLength(JSON.stringify([...records, ...state])),
    state: Buffer.byteLength(JSON.stringify(state)),
  };
}

const [only] = process.argv.slice(2);
if (only === "long") {
  console.log(JSON.stringify(await measureLong()));
} else if (only !== undefined) {
  console.log(JSON.stringify(await measureDay(Number(only))));
} else {
  // Each in a process of its own, so that they run at the same time.
  const apart = async (part: string) => {
    const child = Bun.spawn(["bun", import.meta.path, part], {
      stderr: "inherit",
    });
    const said = await new Response(child.stdout).text();
    if ((await child.exited) !== 0) throw new Error(`${part} failed`);
    return JSON.parse(said);
  };
  const long: Awaited<ReturnType<typeof measureLong>> = await apart("long");
  const days = await Promise.all(
    SAMPLE_DAYS.map((day): Promise<Day> => apart(String(day))),
  );
  const kb = (bytes: number) => `${(bytes / 1000).toFixed(0)} KB`;
  const mb = (bytes: number) => `${(bytes / 1e6).toFixed(0)} MB`;
  const line = (name: string, size: Size, show: (bytes: number) => string) =>
    console.log(
      `  ${name}: ${Math.round(size.records)} records, ${show(size.stored)} on the device; sent ${show(size.alone)} each compressed alone, ${show(size.once)} with repeats said once`,
    );
  const total = (sizes: readonly Size[], times = 1): Size => ({
    records: sum(sizes.map((s) => s.records)) * times,
    stored: sum(sizes.map((s) => s.stored)) * times,
    alone: sum(sizes.map((s) => s.alone)) * times,
    once: sum(sizes.map((s) => s.once)) * times,
  });
  days.forEach((sizes, i) => {
    console.log(`day ${SAMPLE_DAYS[i]}:`);
    for (const [kind, size] of Object.entries(sizes)) line(kind, size, kb);
  });
  console.log("a year:");
  const perYear = YEAR_DAYS / days.length;
  for (const kind of Object.keys(days[0] ?? {}))
    line(
      kind,
      total(
        days.flatMap((d) => d[kind] ?? []),
        perYear,
      ),
      mb,
    );
  line(
    "all",
    total(
      days.flatMap((d) => Object.values(d)),
      perYear,
    ),
    mb,
  );
  const fine = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`;
  console.log(`one discussion of ${long.turns} turns, as sent, compressed:
  ${long.windows.toFixed(1)} times the model's window; ${long.calls} model calls, ${long.summaries} summaries
  a model call: ${fine(long.firstQuarter)} in the first quarter, ${fine(long.lastQuarter)} in the last, ${fine(long.largest)} at most
  a message with its context: ${fine(long.run)}
  all of it: ${kb(long.all)}; with each request whole it would be ${kb(long.whole)}
  on the device: ${kb(long.device)}, of which ${kb(long.state)} is the library's own state`);
}
