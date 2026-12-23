/**
 * Optional loopback edition. Pi runs the providers' OAuth interactions on
 * this machine. Its default credential store lives only for this process.
 * The browser talks to the same origin as the static build.
 */

import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  type Api,
  type AssistantMessage,
  type Context,
  createModels,
  type Message,
  type Model,
  type Models,
} from "@earendil-works/pi-ai";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";
import { buildRequest, checkRequest } from "../src/llm/client";
import { isRecord } from "../src/llm/parse";
import type { ChatMessage, JsonObject, ToolDefinition } from "../src/llm/types";

export const origin = "http://127.0.0.1:4732";
const providers = { openai: openaiProvider, xai: xaiProvider };
const failed = (message: string, status = 400) =>
  Response.json({ error: { message } }, { status });
const text = (value: string) => ({ type: "text" as const, text: value });

function context(body: JsonObject, model: Model<Api>): Context {
  // checkRequest has already validated chat messages and tool pairings.
  const calls = new Map<string, string>();
  const messages: Message[] = (body.messages as ChatMessage[]).map(
    (m): Message => {
      const timestamp = Date.now();
      if (m.role === "tool")
        return {
          role: "toolResult",
          toolName: calls.get(m.tool_call_id) ?? "",
          toolCallId: m.tool_call_id,
          content: [text(m.content)],
          isError: false,
          timestamp,
        };
      if (m.role !== "assistant")
        return { role: m.role, content: m.content, timestamp };
      const content: AssistantMessage["content"] = m.content
        ? [text(m.content)]
        : [];
      if ("tool_calls" in m)
        for (const call of m.tool_calls) {
          calls.set(call.id, call.function.name);
          const args: unknown = JSON.parse(call.function.arguments);
          if (!isRecord(args)) throw new TypeError("Invalid arguments");
          content.push({
            type: "toolCall",
            id: call.id,
            name: call.function.name,
            arguments: args as JsonObject,
          });
        }
      return {
        role: "assistant",
        content,
        model: model.id,
        provider: model.provider,
        api: model.api,
        stopReason: "tool_calls" in m ? "toolUse" : "stop",
        timestamp,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      };
    },
  );
  const tools = ((body.tools ?? []) as ToolDefinition[]).map(
    ({ function: f }) => ({
      name: f.name,
      description: f.description ?? "",
      parameters: f.parameters ?? { type: "object", properties: {} },
    }),
  );
  const leading = messages[0];
  if (leading?.role === "system" && typeof leading.content === "string") {
    return {
      systemPrompt: leading.content,
      messages: messages.slice(1),
      ...(tools.length ? { tools } : {}),
    };
  }
  return { messages, ...(tools.length ? { tools } : {}) };
}

function result(message: AssistantMessage) {
  const content = message.content
    .flatMap((c) => (c.type === "text" ? [c.text] : []))
    .join("");
  const calls = message.content.flatMap((c) =>
    c.type === "toolCall"
      ? [
          {
            type: "function",
            id: c.id,
            function: { name: c.name, arguments: JSON.stringify(c.arguments) },
          },
        ]
      : [],
  );
  return {
    content,
    calls,
    finish_reason: calls.length
      ? "tool_calls"
      : message.stopReason === "length"
        ? "length"
        : "stop",
  };
}

export async function inference(
  req: Request,
  models: Pick<Models, "getModel" | "streamSimple">,
) {
  const url = new URL(req.url);
  if (
    url.origin !== origin ||
    req.method !== "POST" ||
    req.headers.get("origin") !== origin ||
    req.headers.has("authorization") ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return failed("Use the local Demiurge app without an API key.", 403);
  const provider = /^\/pi\/(openai|xai)\/v1\/chat\/completions$/.exec(
    url.pathname,
  )?.[1];
  if (!provider) return failed("This edition accepts chat requests only.", 404);
  const parsed: unknown = await req.json().catch(() => null);
  if (!isRecord(parsed) || typeof parsed.model !== "string")
    return failed("Select a model.");
  const model = models.getModel(provider, parsed.model);
  if (!model)
    return failed(
      "Unknown model or provider. Check the models printed at login.",
      404,
    );
  const profile = {
    name: provider,
    kind: "generic" as const,
    baseUrl: `${origin}/pi/${provider}/v1`,
    sampler: {},
  };
  const body = parsed as JsonObject;
  const checked = checkRequest(profile, {
    ...buildRequest(profile, { kind: "chat", messages: [] }, { stream: false }),
    body,
  });
  if (checked.isErr()) return failed(checked.error.message);
  let ctx: Context;
  try {
    ctx = context(body, model);
  } catch {
    return failed("Invalid tool arguments.");
  }
  const maxTokens =
    typeof body.max_tokens === "number" ? body.max_tokens : model.maxTokens;
  if (
    !Number.isInteger(maxTokens) ||
    maxTokens < 1 ||
    maxTokens > model.maxTokens
  )
    return failed("Check the model output limit.");
  const stream = models.streamSimple(model, ctx, {
    signal: req.signal,
    maxTokens,
    ...(typeof body.temperature === "number"
      ? { temperature: body.temperature }
      : {}),
    ...(body.tool_choice === "none" ? { toolChoice: body.tool_choice } : {}),
  });
  const refusal =
    "Subscription request failed. Check model access, usage limits and sign-in.";
  if (!body.stream) {
    const final = await stream.result();
    if (final.stopReason === "error" || final.stopReason === "aborted")
      return failed(refusal, 502);
    const { content, calls, finish_reason } = result(final);
    return Response.json({
      model: model.id,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content,
            ...(calls.length ? { tool_calls: calls } : {}),
          },
          finish_reason,
        },
      ],
    });
  }
  const encoder = new TextEncoder();
  async function* events() {
    const frame = (delta: unknown, finish_reason: string | null = null) =>
      encoder.encode(
        "data: " +
          JSON.stringify({
            model: model?.id,
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          "\n\n",
      );
    for await (const event of stream) {
      if (event.type === "text_delta") yield frame({ content: event.delta });
      if (event.type === "error")
        yield encoder.encode(
          `data: ${JSON.stringify({ error: { message: refusal } })}\n\n`,
        );
      if (event.type === "done") {
        const { calls, finish_reason } = result(event.message);
        yield frame(
          calls.length
            ? { tool_calls: calls.map((c, index) => ({ ...c, index })) }
            : {},
          finish_reason,
        );
        yield encoder.encode("data: [DONE]\n\n");
      }
    }
  }
  const source = events();
  const chunks = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const item = await source.next();
      if (item.done) controller.close();
      else controller.enqueue(item.value);
    },
    async cancel() {
      await source.return(undefined);
    },
  });
  return new Response(chunks, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
    },
  });
}

async function main() {
  const dist = join(import.meta.dir, "../dist");
  const files = new Set(
    new Bun.Glob("**/*").scanSync({ cwd: dist, onlyFiles: true }),
  );
  const requested = new Set(process.argv.slice(2));
  if (
    !files.has("sw.js") ||
    !requested.size ||
    [...requested].some((p) => !Object.hasOwn(providers, p))
  ) {
    console.error(
      "Run bun run build, then bun run subscriptions openai xai (omit either provider if unused).",
    );
    process.exitCode = 1;
    return;
  }
  const models = createModels({
    authContext: { env: async () => undefined, fileExists: async () => false },
  });
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    for (const name of requested) {
      models.setProvider(providers[name as keyof typeof providers]());
      await models.login(name, "oauth", {
        prompt: (p) => terminal.question(`${p.message} `, { signal: p.signal }),
        notify: (event) => {
          if (event.type === "auth_url") console.log(event.url);
          else if (event.type === "device_code")
            console.log(event.verificationUri, event.userCode);
          else if ("message" in event) console.log(event.message);
        },
      });
      console.log(
        name,
        models
          .getModels(name)
          .map((m) => m.id)
          .join(", "),
      );
    }
  } finally {
    terminal.close();
  }
  Bun.serve({
    hostname: "127.0.0.1",
    port: 4732,
    idleTimeout: 255,
    maxRequestBodySize: 2_000_000,
    fetch(req) {
      if (req.headers.get("host") !== new URL(origin).host)
        return new Response(null, { status: 403 });
      const path = new URL(req.url).pathname;
      if (path.startsWith("/pi/")) return inference(req, models);
      const file = path === "/" ? "index.html" : path.slice(1);
      if (req.method !== "GET" || !files.has(file))
        return new Response(null, { status: 404 });
      return new Response(Bun.file(join(dist, file)), {
        headers: { "X-Frame-Options": "DENY", "Cache-Control": "no-cache" },
      });
    },
  });
  console.log("Open", origin);
}
if (import.meta.main) await main();
