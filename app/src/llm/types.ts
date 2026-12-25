export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

/**
 * Sampler parameters, sent to the server exactly as given. The named keys are
 * the common OpenAI and llama.cpp ones, for autocomplete only; any other key
 * passes through too. A key set to `undefined` is treated as unset.
 */
export type Sampler = {
  temperature?: number | undefined;
  top_p?: number | undefined;
  top_k?: number | undefined;
  min_p?: number | undefined;
  typical_p?: number | undefined;
  max_tokens?: number | undefined;
  stop?: string[] | undefined;
  seed?: number | undefined;
  presence_penalty?: number | undefined;
  frequency_penalty?: number | undefined;
  repeat_penalty?: number | undefined;
  repeat_last_n?: number | undefined;
  mirostat?: number | undefined;
  mirostat_tau?: number | undefined;
  mirostat_eta?: number | undefined;
  dry_multiplier?: number | undefined;
  dry_base?: number | undefined;
  dry_allowed_length?: number | undefined;
  dry_penalty_last_n?: number | undefined;
  dry_sequence_breakers?: string[] | undefined;
  xtc_probability?: number | undefined;
  xtc_threshold?: number | undefined;
  samplers?: string[] | undefined;
  grammar?: string | undefined;
  /** llama.cpp: top-N token probabilities per generated token. */
  n_probs?: number | undefined;
  /** Chat: boolean. Completions: number of alternatives (legacy OpenAI). */
  logprobs?: boolean | number | undefined;
  top_logprobs?: number | undefined;
  [key: string]: JsonValue | undefined;
};

/** Hint for small per-provider quirks (currently only extra headers). */
export type BackendKind = "llamacpp" | "openrouter" | "generic";

export type BackendProfile = {
  /** Identifies the profile in the requests made with it; never changes. */
  name: string;
  /** What the writer calls it; `name` when absent. */
  label?: string;
  kind: BackendKind;
  /** Base URL including the version segment, e.g. `http://localhost:8080/v1`. */
  baseUrl: string;
  /** Sent to the server with each request; never when `proxied`. */
  apiKey?: string;
  model?: string;
  sampler: Sampler;
  /** Overrides the prose endpoint. Agents always use tool-capable chat. */
  layout?: "completion";
  /** Full context length including output. Unset keeps the legacy budget. */
  contextTokens?: number;
  guidance?: string;
  /**
   * Send requests through the app's Worker (`llm/proxy.ts`), which adds the
   * server's credentials from its own secrets, instead of straight to
   * `baseUrl`. Requests are still addressed and stored with `baseUrl`'s
   * URL: how they travel is not part of them.
   */
  proxied?: boolean;
};

/**
 * Where a profile's requests go and what reads them, as stored with each
 * request: so a later change to the profile can be told from the writer's
 * edits to the request.
 */
export type ProfileTarget = {
  /** Without a trailing slash. */
  baseUrl: string;
  kind: BackendKind;
  model: string | null;
};

/** A tool the model may call, in the OpenAI `tools` shape every backend reads. */
export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description?: string;
    /** JSON Schema for the arguments object. */
    parameters?: JsonObject;
    strict?: boolean;
  };
};

/** `auto` lets the model choose; `required` makes it call one; or name one. */
export type ToolChoice =
  | "auto"
  | "none"
  | "required"
  | { type: "function"; function: { name: string } };

/**
 * A call the model made. `arguments` is the JSON text exactly as the model
 * wrote it, which may not parse: read it with `parseToolArguments`, and send
 * it back unchanged in the assistant turn.
 */
export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

/** A plain text turn. */
export type TextMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

/** The model's turn when it called tools; `content` is null when it wrote none. */
export type ToolCallMessage = {
  role: "assistant";
  content: string | null;
  tool_calls: ToolCall[];
};

/** The result of one call, answering the `ToolCall` whose id it names. */
export type ToolResultMessage = {
  role: "tool";
  tool_call_id: string;
  content: string;
};

export type ChatMessage = TextMessage | ToolCallMessage | ToolResultMessage;

export type LlmInput =
  | {
      kind: "chat";
      messages: ChatMessage[];
      /** Omitted from the request when empty, which some servers refuse. */
      tools?: ToolDefinition[];
      toolChoice?: ToolChoice;
    }
  | { kind: "completion"; prompt: string };

/** The exact request that is (or will be) sent; safe to store and display. */
export type LlmRequest = {
  profile: string;
  endpoint: "chat" | "completion";
  url: string;
  body: JsonObject;
};

export type TokenAlternative = {
  token: string;
  /**
   * The token's UTF-8 bytes, when the server sends them. A character split
   * across tokens shows as U+FFFD in `token`; joining the bytes of
   * consecutive tokens recovers it.
   */
  bytes?: number[];
  /** Present unless the server reported post-sampling probabilities only. */
  logprob?: number;
  /** llama.cpp `post_sampling_probs`: probability in [0, 1]. */
  prob?: number;
};

export type TokenLogprob = TokenAlternative & {
  top: TokenAlternative[];
};

/** A streamed piece of a tool call. */
export type ToolCallDelta = {
  /** The call's position in `Completion.toolCalls`. */
  index: number;
  /** Sent with the call's first piece. */
  id?: string;
  name?: string;
  /** The next piece of the arguments text; may be empty. */
  arguments: string;
};

export type StreamDelta = {
  text: string;
  logprobs: TokenLogprob[];
  toolCalls: ToolCallDelta[];
};

export type Completion = {
  text: string;
  /** `null` when the server sent no logprobs. */
  logprobs: TokenLogprob[] | null;
  /** In the order the model made them; empty when it called none. */
  toolCalls: ToolCall[];
  finishReason: string | null;
  model: string | null;
};

/**
 * A tool call whose arguments are not a JSON object. The model made the
 * mistake, so `message` is written to be sent back to it as the call's result.
 */
export type ToolArgumentsError = {
  kind: "invalid_arguments";
  call: ToolCall;
  message: string;
};

/**
 * Refused before sending: the request doesn't fit its endpoint, or isn't
 * addressed to the profile whose credentials would be sent with it.
 */
export type InvalidRequestError = {
  kind: "invalid_request";
  url: string;
  message: string;
  /** Set when a shorter request could be sent. */
  tooLong?: true;
};

export type LlmError =
  | InvalidRequestError
  | { kind: "http"; url: string; status: number; message: string }
  | { kind: "network"; url: string; message: string; cause: unknown }
  | { kind: "aborted"; url: string; message: string }
  /** The server reported an error inside a 200 response (e.g. mid-stream). */
  | { kind: "server"; url: string; message: string }
  /** The response body or an SSE event was not what the protocol promises. */
  | { kind: "malformed"; url: string; message: string }
  /** The caller's `onDelta` threw; the stream was cancelled. */
  | { kind: "callback"; url: string; message: string; cause: unknown };

/** What sending needs of `fetch`; the global `fetch` is one. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
