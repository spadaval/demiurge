/**
 * The demo world's model: a canned OpenAI-compatible server, so generation
 * can be seen without a real one (`?demo`). It answers any chat request to
 * `DEMO_PROFILE` with the same continuation, streamed a few words at a time.
 * Asked for a scene's beats, it answers with each paragraph's first sentence,
 * and asked for scenes that could come next, with five. Asked to change a
 * passage to match its beat, it puts the beat in place of the first sentence.
 * Asked to process the Scratchpad, it proposes the records in `PROPOSED`.
 * With `stall`, it stops half-way and never finishes, so a screenshot can
 * catch the segment mid-stream, and with `refuse` it is too busy to answer.
 * Only the demo loads this module.
 */
import type { BackendProfile, Fetch } from "~/llm/types";

export const DEMO_PROFILE: BackendProfile = {
  name: "demo",
  label: "Demo model",
  kind: "generic",
  // Never fetched: .invalid can't resolve.
  baseUrl: "https://demo-model.invalid/v1",
  model: "demo-canned",
  sampler: { temperature: 0.8 },
};

const CONTINUATION = [
  "The light swung across the iron and caught on the seal, a ring of salt-white metal no wider than a coin. Ardelia did not look at it. She had looked at it every night for three hundred years, in the only dream she still had.",
  "",
  "“Then you know what happens if it opens,” Kesh said.",
  "",
  "“I know what happened the last time.” She took her hand from the door. The cold stayed in it.",
].join("\n");

/** Beats for the numbered paragraphs of a request that asks for them. */
function beatsIn(body: unknown): string | null {
  if (typeof body !== "string" || !body.includes("short list of beats"))
    return null;
  const lines = [...body.matchAll(/\[(\d+)\] ([^.?!\\]+[.?!])/g)];
  return lines.map(([, at, text]) => `${at}: ${text}`).join("\n") || null;
}

const IDEAS = [
  "Kesh opens the door while Ardelia sleeps",
  "The harbour bells ring, and nobody is pulling the ropes",
  "Ardelia tells Kesh the price, and lies about who pays it",
  "A stranger arrives already wearing the salt ring",
  "The tide goes out and does not come back",
];

/** Five more scenes, not those it is told were passed over. */
function ideasIn(body: unknown): string | null {
  if (typeof body !== "string" || !body.includes("scenes that could come next"))
    return null;
  const fresh = IDEAS.filter((idea) => !body.includes(idea));
  return (fresh.length > 0 ? fresh : IDEAS.map((i) => `${i}, again`)).join(
    "\n",
  );
}

/** What happens in a passage changed by hand: its first sentence. */
function toldIn(body: unknown): string | null {
  if (
    typeof body !== "string" ||
    !body.includes("answer with the one word SAME")
  )
    return null;
  const { messages } = JSON.parse(body) as { messages: { content: string }[] };
  const now = /The passage now:\n(.+?[.?!])(?=\s|$)/.exec(
    messages.map(({ content }) => content).join("\n\n"),
  );
  return now?.[1] ? `What happens: ${now[1]}` : "SAME";
}

/** The passage it is given, opened with what the plan now says. */
function matchedIn(body: unknown): string | null {
  if (typeof body !== "string") return null;
  const { messages } = JSON.parse(body) as { messages: { content: string }[] };
  const asked =
    /What it says now:\n([^\n]+)[\s\S]*?\n\nThe passage:\n([\s\S]+)/.exec(
      messages.map(({ content }) => content).join("\n\n"),
    );
  return asked?.[1] && asked[2]
    ? asked[2].replace(/^.*?[.?!](?=\s|$)/s, `${asked[1].replace(/\.$/, "")}.`)
    : null;
}

/** What it makes of any ideas on the Scratchpad: new records of most kinds,
 * linked to each other and to the world's, and one change. */
const PROPOSED: readonly [name: string, args: Record<string, unknown>][] = [
  [
    "addActor",
    {
      id: "low-ringers",
      name: "The Low Ringers",
      kind: "organization",
      notes: "The drowned keepers who still ring the harbour bells.",
    },
  ],
  [
    "addActor",
    {
      id: "orrin-pell",
      name: "Orrin Pell",
      kind: "person",
      notes: "The first keeper to go down, and the one who counts the rest.",
    },
  ],
  [
    "addMembership",
    { id: "orrin-low-ringers", member: "orrin-pell", group: "low-ringers" },
  ],
  [
    "addEntity",
    {
      id: "bell-stair",
      name: "The Bell Stair",
      kind: "place",
      notes: "Ninety steps under the harbour, dry at the bottom.",
    },
  ],
  [
    "addDrive",
    {
      id: "orrin-relief",
      actorId: "orrin-pell",
      want: "To be relieved by a living keeper",
      stakes: "",
      method: "",
    },
  ],
  [
    "addFact",
    {
      id: "bells-rung-below",
      text: "The harbour bells are rung from below, not by the tide.",
      about: ["actor:low-ringers", "entity:bell-stair"],
    },
  ],
  [
    "addFact",
    {
      id: "ardelia-counted",
      text: "The Low Ringers have counted Ardelia among them for three hundred years.",
      about: ["actor:low-ringers", "actor:ardelia"],
    },
  ],
  [
    "addEvent",
    {
      id: "first-ringing",
      label: "The first ringing",
      summary: "The bells ring at low water with nobody at the ropes.",
    },
  ],
  [
    "updateObject",
    {
      id: "sealed-door",
      notes:
        "Iron, and it remembers the hand that sealed it. It opens onto the Bell Stair.",
    },
  ],
];

/** Its answer to Process, whole rather than streamed: the calls, then done. */
function processed(body: unknown): unknown {
  if (
    typeof body !== "string" ||
    !body.includes("Turn the chosen Scratchpad ideas")
  )
    return null;
  const { messages } = JSON.parse(body) as { messages: { role: string }[] };
  const done = messages.some(({ role }) => role === "tool");
  return {
    model: DEMO_PROFILE.model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: done ? "These are the records the ideas need." : "",
          ...(done
            ? {}
            : {
                tool_calls: PROPOSED.map(([name, args], i) => ({
                  id: `call-${i}`,
                  type: "function",
                  function: { name, arguments: JSON.stringify(args) },
                })),
              }),
        },
        finish_reason: done ? "stop" : "tool_calls",
      },
    ],
  };
}

const encoder = new TextEncoder();

const event = (data: unknown) =>
  encoder.encode(`data: ${JSON.stringify(data)}\n\n`);

/** Holds a request until the writer stops it. */
const stopped = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () =>
      reject(new DOMException("Stopped.", "AbortError")),
    );
  });

export function demoFetch(options: {
  stall: boolean;
  refuse?: boolean;
}): Fetch {
  return async (url, init) => {
    if (!url.startsWith(DEMO_PROFILE.baseUrl)) {
      return new Response("The demo model only answers the demo profile.", {
        status: 404,
      });
    }
    if (options.refuse)
      return Response.json(
        {
          error: { message: "The demo model is overloaded. Try again later." },
        },
        { status: 503 },
      );
    const proposal = processed(init.body);
    if (proposal !== null)
      return options.stall ? stopped(init.signal) : Response.json(proposal);
    const answer =
      beatsIn(init.body) ??
      ideasIn(init.body) ??
      toldIn(init.body) ??
      matchedIn(init.body) ??
      CONTINUATION;
    const words = answer.match(/\S+\s*|\s+/g) ?? [];
    const until = options.stall ? Math.floor(words.length / 2) : words.length;
    const signal = init.signal;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const wait = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));
        for (let i = 0; i < until; i += 2) {
          if (signal?.aborted) return controller.close();
          const content = words.slice(i, i + 2).join("");
          controller.enqueue(
            event({
              model: DEMO_PROFILE.model,
              choices: [{ index: 0, delta: { content } }],
            }),
          );
          await wait(45);
        }
        if (options.stall) {
          // Stays open until the writer stops it.
          signal?.addEventListener("abort", () => controller.close());
          return;
        }
        controller.enqueue(
          event({
            model: DEMO_PROFILE.model,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          }),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    return new Response(body, {
      headers: { "Content-Type": "text/event-stream" },
    });
  };
}
