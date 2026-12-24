/**
 * The demo world's model: a canned OpenAI-compatible server, so generation
 * can be seen without a real one (`?demo`). It answers any chat request to
 * `DEMO_PROFILE` with the same continuation, streamed a few words at a time.
 * Asked for a scene's beats, it answers with each paragraph's first sentence,
 * and asked for scenes that could come next, with five. Asked to change a
 * passage to match its beat, it puts the beat in place of the first sentence.
 * With `stall`, it stops half-way and never finishes, so a screenshot can
 * catch the segment mid-stream. Only the demo loads this module.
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

const encoder = new TextEncoder();

const event = (data: unknown) =>
  encoder.encode(`data: ${JSON.stringify(data)}\n\n`);

export function demoFetch(options: { stall: boolean }): Fetch {
  return async (url, init) => {
    if (!url.startsWith(DEMO_PROFILE.baseUrl)) {
      return new Response("The demo model only answers the demo profile.", {
        status: 404,
      });
    }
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
