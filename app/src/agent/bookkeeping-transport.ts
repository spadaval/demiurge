/**
 * Bridges Pi Agent Core's `StreamFn` to Demiurge's own LLM client
 * (`app/src/llm/client.ts`).
 *
 * Going through `buildRequest` + `send` guarantees that:
 * - Generic OpenAI-compatible base URLs, API keys and OpenRouter headers work
 *   the same way as generation and Talk.
 * - Proxied profiles (`profile.proxied === true`) ALWAYS travel through the
 *   app's Worker (`/api/llm/chat/completions` with `X-Demiurge-Upstream` and
 *   no client API key) and never send directly to the upstream URL.
 *
 * Only type-only imports from Pi live here; the runtime helpers are passed in
 * by `bookkeeping.ts` after lazy-loading Pi in the browser.
 */

import type { StreamFn } from "@earendil-works/pi-agent-core";
import type {
  Api,
  AssistantMessage,
  AssistantMessageEventStream,
  Message,
  Model,
  JsonObject as PiJsonObject,
  ToolCall as PiToolCall,
  SimpleStreamOptions,
  TextContent,
  Tool,
  TranscriptContext,
  Usage,
} from "@earendil-works/pi-ai";
import { buildRequest, send } from "../llm/client";
import { parseToolArguments } from "../llm/parse";
import type {
  BackendProfile,
  ChatMessage,
  Fetch,
  JsonObject,
  Sampler,
  StreamDelta,
  ToolCall,
  ToolDefinition,
} from "../llm/types";

/** Runtime helpers provided by the lazily loaded `@earendil-works/pi-ai` module. */
export interface PiAiTransportHelpers {
  readonly createAssistantMessageEventStream: () => AssistantMessageEventStream;
  readonly getCurrentSystemPrompt: (
    messages: readonly { role: string }[],
  ) => string;
  readonly getCurrentTools: (messages: readonly { role: string }[]) => Tool[];
}

export interface LlmStreamFnOptions {
  readonly fetch?: Fetch;
  /** Cap completion output tokens for bounded bookkeeping runs. */
  readonly maxOutputTokens?: number;
  /** Whether to request SSE streaming. Defaults to `true`. */
  readonly stream?: boolean;
}

const DEFAULT_MAX_OUTPUT_TOKENS = 1_200;

const ZERO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  },
};

/**
 * Builds a Pi `Model` descriptor representing `profile`. Because our custom
 * `StreamFn` routes every call through `app/src/llm/client.ts`, this model
 * never triggers Pi's built-in provider SDKs directly.
 */
export function modelForProfile(
  profile: BackendProfile,
  maxOutputTokens: number = DEFAULT_MAX_OUTPUT_TOKENS,
): Model<"openai-completions"> {
  const configuredMax =
    typeof profile.sampler.max_tokens === "number" &&
    profile.sampler.max_tokens > 0
      ? Math.min(profile.sampler.max_tokens, maxOutputTokens)
      : maxOutputTokens;
  return {
    id: profile.model?.trim() || profile.name || "default",
    name: profile.label ?? profile.model ?? profile.name,
    api: "openai-completions",
    provider: profile.kind === "openrouter" ? "openrouter" : "openai",
    baseUrl: profile.baseUrl.replace(/\/+$/, ""),
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: profile.contextTokens ?? 32_000,
    maxTokens: configuredMax,
  };
}

function textFromParts(
  content: string | readonly { type: string; text?: string }[],
): string {
  if (typeof content === "string") return content;
  return content
    .map((part) =>
      part.type === "text" && typeof part.text === "string" ? part.text : "",
    )
    .join("");
}

/** Converts a Pi `TranscriptContext` into OpenAI-compatible chat messages + tools. */
export function transcriptToChatInput(
  context: TranscriptContext,
  helpers: Pick<
    PiAiTransportHelpers,
    "getCurrentSystemPrompt" | "getCurrentTools"
  >,
): { messages: ChatMessage[]; tools: ToolDefinition[] } {
  const messages: ChatMessage[] = [];
  const systemPrompt = helpers.getCurrentSystemPrompt(context.messages).trim();
  if (systemPrompt !== "") {
    messages.push({ role: "system", content: systemPrompt });
  }

  for (const message of context.messages) {
    convertMessage(message, messages);
  }

  const tools: ToolDefinition[] = helpers
    .getCurrentTools(context.messages)
    .map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as JsonObject,
      },
    }));

  return { messages, tools };
}

function convertMessage(message: Message, out: ChatMessage[]): void {
  switch (message.role) {
    case "system":
      return;
    case "user":
      out.push({
        role: "user",
        content: textFromParts(message.content),
      });
      return;
    case "assistant": {
      const text = message.content
        .filter((part): part is TextContent => part.type === "text")
        .map((part) => part.text)
        .join("");
      const toolCalls: ToolCall[] = message.content
        .filter((part): part is PiToolCall => part.type === "toolCall")
        .map((part) => ({
          id: part.id,
          type: "function",
          function: {
            name: part.name,
            arguments: JSON.stringify(part.arguments ?? {}),
          },
        }));
      if (toolCalls.length > 0) {
        out.push({
          role: "assistant",
          content: text === "" ? null : text,
          tool_calls: toolCalls,
        });
      } else {
        out.push({
          role: "assistant",
          content: text,
        });
      }
      return;
    }
    case "toolResult":
      out.push({
        role: "tool",
        tool_call_id: message.toolCallId,
        content: textFromParts(message.content),
      });
      return;
  }
}

function boundedSampler(
  profile: BackendProfile,
  maxOutputTokens: number,
  options?: SimpleStreamOptions,
): Sampler {
  const cap =
    options?.maxTokens !== undefined && options.maxTokens > 0
      ? Math.min(options.maxTokens, maxOutputTokens)
      : maxOutputTokens;
  const profileMax =
    typeof profile.sampler.max_tokens === "number" &&
    profile.sampler.max_tokens > 0
      ? Math.min(profile.sampler.max_tokens, cap)
      : cap;
  return {
    ...(profile.sampler.temperature === undefined ? { temperature: 0.2 } : {}),
    ...(options?.temperature !== undefined
      ? { temperature: options.temperature }
      : {}),
    max_tokens: profileMax,
  };
}

function toPiToolCall(call: ToolCall): PiToolCall {
  const parsed = parseToolArguments(call);
  if (parsed.isOk()) {
    return {
      type: "toolCall",
      id: call.id,
      name: call.function.name,
      arguments: parsed.value as PiJsonObject,
    };
  }
  return {
    type: "toolCall",
    id: call.id,
    name: call.function.name,
    arguments: {},
    argumentsError: parsed.error.message,
  };
}

/**
 * Creates a Pi `StreamFn` backed by `app/src/llm/client.ts`.
 *
 * Follows Pi's `StreamFn` contract: never throws or rejects on model/network
 * failures; encodes failures into the returned `AssistantMessageEventStream`
 * as an `"error"` event with `stopReason: "error" | "aborted"`.
 */
export function createLlmStreamFn(
  profile: BackendProfile,
  helpers: PiAiTransportHelpers,
  options: LlmStreamFnOptions = {},
): StreamFn {
  const maxOutputTokens = options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const shouldStream = options.stream ?? true;

  return (
    model: Model<Api>,
    context: TranscriptContext,
    streamOptions?: SimpleStreamOptions,
  ): AssistantMessageEventStream => {
    const stream = helpers.createAssistantMessageEventStream();
    const startedAt = Date.now();

    const makeMessage = (
      content: AssistantMessage["content"],
      stopReason: AssistantMessage["stopReason"],
      extra: { errorMessage?: string; responseModel?: string } = {},
    ): AssistantMessage => ({
      role: "assistant",
      content,
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        ...ZERO_USAGE,
        cost: { ...ZERO_USAGE.cost },
      },
      stopReason,
      timestamp: startedAt,
      ...(extra.errorMessage !== undefined
        ? { errorMessage: extra.errorMessage }
        : {}),
      ...(extra.responseModel !== undefined
        ? { responseModel: extra.responseModel }
        : {}),
    });

    void (async () => {
      const { messages, tools } = transcriptToChatInput(context, helpers);
      const request = buildRequest(
        profile,
        {
          kind: "chat",
          messages,
          ...(tools.length > 0 ? { tools } : {}),
        },
        {
          stream: shouldStream,
          sampler: boundedSampler(profile, maxOutputTokens, streamOptions),
        },
      );

      const liveContent: AssistantMessage["content"] = [];
      let textIndex = -1;
      const partial = makeMessage(liveContent, "pending");
      stream.push({ type: "start", partial });

      const onDelta = (delta: StreamDelta) => {
        if (delta.text === "") return;
        if (textIndex === -1) {
          textIndex = liveContent.length;
          liveContent.push({ type: "text", text: "" });
          stream.push({
            type: "text_start",
            contentIndex: textIndex,
            partial,
          });
        }
        const block = liveContent[textIndex];
        if (block && block.type === "text") {
          block.text += delta.text;
          stream.push({
            type: "text_delta",
            contentIndex: textIndex,
            delta: delta.text,
            partial,
          });
        }
      };

      const result = await send(profile, request, {
        ...(streamOptions?.signal ? { signal: streamOptions.signal } : {}),
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(shouldStream ? { onDelta } : {}),
      });

      if (result.isErr()) {
        const reason = result.error.kind === "aborted" ? "aborted" : "error";
        const failed = makeMessage([...liveContent], reason, {
          errorMessage: result.error.message,
        });
        stream.push({ type: "error", reason, error: failed });
        stream.end(failed);
        return;
      }

      const completion = result.value;
      if (textIndex !== -1) {
        const block = liveContent[textIndex];
        const finalText =
          block && block.type === "text" ? block.text : completion.text;
        stream.push({
          type: "text_end",
          contentIndex: textIndex,
          content: finalText,
          partial,
        });
      } else if (completion.text !== "") {
        const idx = liveContent.length;
        liveContent.push({ type: "text", text: completion.text });
        stream.push({ type: "text_start", contentIndex: idx, partial });
        stream.push({
          type: "text_delta",
          contentIndex: idx,
          delta: completion.text,
          partial,
        });
        stream.push({
          type: "text_end",
          contentIndex: idx,
          content: completion.text,
          partial,
        });
      }

      for (const call of completion.toolCalls) {
        const piCall = toPiToolCall(call);
        const idx = liveContent.length;
        liveContent.push(piCall);
        stream.push({ type: "toolcall_start", contentIndex: idx, partial });
        stream.push({
          type: "toolcall_end",
          contentIndex: idx,
          toolCall: piCall,
          partial,
        });
      }

      const stopReason: "stop" | "length" | "toolUse" =
        completion.finishReason === "length"
          ? "length"
          : completion.toolCalls.length > 0 ||
              completion.finishReason === "tool_calls"
            ? "toolUse"
            : "stop";

      const finished = makeMessage([...liveContent], stopReason, {
        ...(completion.model !== null
          ? { responseModel: completion.model }
          : {}),
      });
      stream.push({ type: "done", reason: stopReason, message: finished });
      stream.end(finished);
    })();

    return stream;
  };
}
