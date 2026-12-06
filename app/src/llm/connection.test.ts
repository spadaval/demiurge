import { afterAll, describe, expect, test } from "bun:test";
import { inProcessWorker } from "../worker/testing";
import {
  type ConnectionResult,
  describeConnection,
  testConnection,
} from "./connection";
import type { BackendProfile } from "./types";

/** What the fake server answers at its chat endpoint. */
let answer: (request: Request) => Response = () =>
  new Response("no answer set", { status: 500 });
const seen: { path: string; authorization: string | null; body: unknown }[] =
  [];

/** A fake OpenAI-compatible server, serving chat completions under `/v1`. */
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    seen.push({
      path,
      authorization: request.headers.get("authorization"),
      body: await request.json().catch(() => null),
    });
    if (path !== "/v1/chat/completions") {
      return new Response("Not Found", { status: 404 });
    }
    return answer(request);
  },
});
afterAll(() => server.stop(true));

const base = `http://localhost:${server.port}/v1`;

const profile = (changes: Partial<BackendProfile> = {}): BackendProfile => ({
  name: "p",
  kind: "generic",
  baseUrl: base,
  apiKey: "right-key",
  model: "small",
  sampler: { temperature: 0.7 },
  ...changes,
});

const completion = {
  model: "small",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: "OK" },
      finish_reason: "stop",
    },
  ],
};

/** Answers like a server that checks its key and knows one model. */
const realistic = (request: Request): Response => {
  if (request.headers.get("authorization") !== "Bearer right-key") {
    return Response.json(
      { error: { message: "Incorrect API key provided" } },
      { status: 401 },
    );
  }
  return Response.json(completion);
};

async function run(
  p: BackendProfile,
  respond: (request: Request) => Response = realistic,
): Promise<ConnectionResult> {
  answer = respond;
  seen.length = 0;
  return testConnection(p);
}

describe("Test connection, directly", () => {
  test("a working profile connects, and says which model answered", async () => {
    const result = await run(profile());
    expect(result).toEqual({ kind: "ok", model: "small" });
    expect(describeConnection(result, profile())).toBe(
      `Connected. small answered from ${base}.`,
    );
    // It sent what generation sends: the profile's key, model and sampler.
    expect(seen[0]).toMatchObject({
      path: "/v1/chat/completions",
      authorization: "Bearer right-key",
      body: { model: "small", temperature: 0.7, stream: false },
    });
  });

  test("a port nothing listens on is unreachable", async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response() });
    const port = closed.port;
    closed.stop(true);
    const p = profile({ baseUrl: `http://localhost:${port}/v1` });
    const result = await run(p);
    expect(result.kind).toBe("unreachable");
    expect(describeConnection(result, p)).toContain("CORS");
  });

  test("a base URL without its version finds no endpoint, which reads as a wrong URL", async () => {
    const p = profile({ baseUrl: `http://localhost:${server.port}` });
    const result = await run(p);
    expect(seen[0]?.path).toBe("/chat/completions");
    expect(result.kind).toBe("unreachable");
    expect(describeConnection(result, p)).toStartWith(
      "Couldn't reach a model server",
    );
  });

  test("something that isn't a model server answering is a wrong URL", async () => {
    const result = await run(profile(), () => new Response("<html></html>"));
    expect(result.kind).toBe("unreachable");
  });

  test("a wrong key is an auth failure", async () => {
    const p = profile({ apiKey: "wrong-key" });
    const result = await run(p);
    expect(result).toMatchObject({ kind: "auth" });
    expect(describeConnection(result, p)).toStartWith(
      "The server refused the key. Check the API key.",
    );
    expect(describeConnection(result, p)).toContain(
      "Incorrect API key provided",
    );
  });

  test("a model the server doesn't have is a missing model", async () => {
    const p = profile({ model: "huge" });
    const result = await run(p, () =>
      Response.json(
        { error: { message: "The model `huge` does not exist" } },
        { status: 404 },
      ),
    );
    expect(result.kind).toBe("model");
    expect(describeConnection(result, p)).toStartWith(
      "The server answered, but the model isn't available",
    );
  });

  test("OpenRouter's refusal of an unknown model ID is a missing model", async () => {
    const result = await run(profile(), () =>
      Response.json(
        { error: { message: "nobody/huge is not a valid model ID" } },
        { status: 400 },
      ),
    );
    expect(result.kind).toBe("model");
  });

  test("llama.cpp still loading its model is an unloaded model", async () => {
    const result = await run(profile(), () =>
      Response.json(
        {
          error: {
            code: 503,
            message: "Loading model",
            type: "unavailable_error",
          },
        },
        { status: 503 },
      ),
    );
    expect(result.kind).toBe("model");
  });

  test("any other error is said as the server said it", async () => {
    const p = profile();
    const result = await run(p, () =>
      Response.json({ error: { message: "rate limited" } }, { status: 429 }),
    );
    expect(result.kind).toBe("other");
    expect(describeConnection(result, p)).toContain("rate limited");
  });
});

describe("Test connection, through the app's server", () => {
  const upstreams = JSON.stringify([
    { baseUrl: "https://llm.test/v1", apiKeySecret: "LLM_KEY" },
  ]);
  const proxied = profile({
    baseUrl: "https://llm.test/v1",
    proxied: true,
  });
  /** The in-process Worker, forwarding to `respond` as the upstream. */
  const worker = (respond: (request: Request) => Response) =>
    inProcessWorker(undefined, {
      vars: { LLM_UPSTREAMS: upstreams, LLM_KEY: "worker-key" },
      fetchUpstream: async (request) => respond(request),
    });

  test("it goes through the Worker, which adds its own key", async () => {
    const keys: (string | null)[] = [];
    const { fetch } = worker((request) => {
      keys.push(request.headers.get("authorization"));
      return Response.json(completion);
    });
    const { apiKey: _, ...keyless } = proxied;
    expect(await testConnection(keyless, { fetch })).toEqual({
      kind: "ok",
      model: "small",
    });
    expect(keys).toEqual(["Bearer worker-key"]);
  });

  test("a base URL the Worker doesn't forward to reads as a wrong URL", async () => {
    const { fetch } = worker(() => Response.json(completion));
    const p = { ...proxied, baseUrl: "https://elsewhere.test/v1" };
    const result = await testConnection(p, { fetch });
    expect(result.kind).toBe("unreachable");
    expect(describeConnection(result, p)).toContain(
      "that the app's server lists it",
    );
  });

  test("an upstream the Worker can't reach is unreachable", async () => {
    const { fetch } = worker(() => {
      throw new Error("connection refused");
    });
    expect((await testConnection(proxied, { fetch })).kind).toBe("unreachable");
  });

  test("the upstream refusing the Worker's key is an auth failure", async () => {
    const { fetch } = worker(() =>
      Response.json({ error: { message: "bad key" } }, { status: 401 }),
    );
    const result = await testConnection(proxied, { fetch });
    expect(result.kind).toBe("auth");
    expect(describeConnection(result, proxied)).toContain(
      "the app's server holds the key",
    );
  });

  test("a missing model upstream is a missing model", async () => {
    const { fetch } = worker(() =>
      Response.json(
        { error: { message: "The model `small` does not exist" } },
        { status: 404 },
      ),
    );
    expect((await testConnection(proxied, { fetch })).kind).toBe("model");
  });
});
