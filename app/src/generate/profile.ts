/**
 * A world's backend profile: where its generations go (base URL, API key,
 * model) and with what sampler. It is configuration of this browser, not
 * part of the world: like the open tabs (`workspace/tabs.ts`) it lives in a
 * key-value store (localStorage) per world, outside documents and outside
 * the world store. The API key is kept only here; the LLM client keeps it
 * out of stored requests, and so out of provenance. A proxied profile keeps
 * none: the Worker adds it from its secrets (`worker/proxy.ts`).
 *
 * A primary profile per world, with optional overrides per job. Requests carry the profile's `name`, a
 * stable identifier minted when it is first saved; what the writer calls it
 * is its `label`, which they can change freely. A request made before the
 * profile moved to another server is retargeted when it is sent again
 * (`Generator.regenerate`), since `checkRequest` sends a profile's key only
 * to that profile's own URL.
 */

import { err, ok, type Result } from "neverthrow";
import type {
  BackendKind,
  BackendProfile,
  JsonValue,
  Sampler,
} from "~/llm/types";
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

export const BACKEND_KINDS: readonly { kind: BackendKind; label: string }[] = [
  { kind: "llamacpp", label: "llama.cpp" },
  { kind: "openrouter", label: "OpenRouter" },
  { kind: "generic", label: "Other" },
];

export interface ProfileStore extends Store<BackendProfile | null> {
  /** Saves the world's profile; Err with the reason if the browser refused. */
  save(profile: BackendProfile): Result<void, string>;
  clear(): Result<void, string>;
}

// Keeps the old product name: renaming it would strand existing data.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:backend-profile`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isKind = (value: unknown): value is BackendKind =>
  BACKEND_KINDS.some((entry) => entry.kind === value);

/** A stored profile, or null if it isn't one. */
export function parseProfile(value: unknown): BackendProfile | null {
  if (!isRecord(value)) return null;
  const { name, label, kind, baseUrl, apiKey, model, sampler, proxied } = value;
  if (
    typeof name !== "string" ||
    (label !== undefined && typeof label !== "string") ||
    !isKind(kind) ||
    typeof baseUrl !== "string" ||
    (apiKey !== undefined && typeof apiKey !== "string") ||
    (model !== undefined && typeof model !== "string") ||
    (proxied !== undefined && typeof proxied !== "boolean") ||
    !isRecord(sampler)
  ) {
    return null;
  }
  return {
    name,
    ...(label ? { label } : {}),
    ...(value.layout === "completion" ? { layout: "completion" } : {}),
    ...(typeof value.contextTokens === "number" &&
    validLimit(value.contextTokens)
      ? { contextTokens: value.contextTokens }
      : {}),
    ...(typeof value.guidance === "string" ? { guidance: value.guidance } : {}),
    kind,
    baseUrl,
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    // Read back from JSON, so every value is a JSON value.
    sampler: sampler as Sampler,
    ...(proxied ? { proxied } : {}),
  };
}

const validLimit = (tokens: number) =>
  Number.isInteger(tokens) && tokens >= 1024 && tokens <= 10_000_000;
export type ModelRole = "prose" | "agent" | "ideas";
export function createProfileStore(
  keyValue: KeyValueStore,
  worldId: string,
  role: ModelRole = "prose",
): ProfileStore {
  const key = keyFor(worldId) + (role === "prose" ? "" : `:${role}`);
  let stored: unknown = null;
  try {
    stored = JSON.parse(keyValue.getItem(key) ?? "null");
  } catch {
    // Unreadable counts as not set up; the writer sets it up again.
  }
  const store = createStore(parseProfile(stored));
  function persist(profile: BackendProfile | null): Result<void, string> {
    try {
      keyValue.setItem(key, JSON.stringify(profile));
    } catch (cause) {
      return err(
        `The browser refused to store the model settings (${cause instanceof Error ? cause.message : String(cause)}).`,
      );
    }
    store.set(profile);
    return ok(undefined);
  }
  return {
    get: store.get,
    subscribe: store.subscribe,
    save: persist,
    clear: () => persist(null),
  };
}

export interface FallbackProfileStore extends ProfileStore {
  usesFallback(): boolean;
}

export function withFallback(
  override: ProfileStore,
  base: ProfileStore,
): FallbackProfileStore {
  return {
    ...override,
    usesFallback: () => override.get() === null,
    get: () => override.get() ?? base.get(),
    subscribe(listener) {
      const off = [override.subscribe(listener), base.subscribe(listener)];
      return () => {
        for (const unsubscribe of off) unsubscribe();
      };
    },
  };
}

/** The profile form's fields, as typed. */
export interface ProfileForm {
  /** The profile's label. */
  readonly name: string;
  readonly kind: BackendKind;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  /** The sampler as a JSON object. */
  readonly sampler: string;
  /** Send through the app's Worker, which holds the key. */
  readonly proxied: boolean;
  readonly layout?: "chat" | "completion";
  readonly contextTokens?: string;
  readonly guidance?: string;
}

export const DEFAULT_SAMPLER: Sampler = { temperature: 0.8, max_tokens: 400 };

export function formOf(profile: BackendProfile | null): ProfileForm {
  return {
    name: profile ? labelOf(profile) : "Local model",
    kind: profile?.kind ?? "llamacpp",
    baseUrl: profile?.baseUrl ?? "http://localhost:8080/v1",
    apiKey: profile?.apiKey ?? "",
    model: profile?.model ?? "",
    sampler: JSON.stringify(profile?.sampler ?? DEFAULT_SAMPLER, null, 2),
    proxied: profile?.proxied ?? false,
    layout: profile?.layout ?? "chat",
    contextTokens: profile?.contextTokens?.toString() ?? "",
    guidance: profile?.guidance ?? "",
  };
}

export const labelOf = (profile: BackendProfile): string =>
  profile.label ?? profile.name;

/**
 * The profile a form describes, or the first problem with it, for the
 * writer. It keeps `existing`'s identifier, or mints one.
 */
export function profileFromForm(
  form: ProfileForm,
  existing: BackendProfile | null,
  newId: () => string = () => `profile-${crypto.randomUUID()}`,
): Result<BackendProfile, string> {
  const label = form.name.trim();
  if (!label) return err("Give the model a name.");
  const baseUrl = form.baseUrl.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return err(
      "The base URL isn't a URL. It looks like http://localhost:8080/v1.",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return err("The base URL must start with http:// or https://.");
  }
  if (form.proxied && url.protocol !== "https:") {
    return err(
      "The app's server forwards only to https:// servers. Reach a home server through a Cloudflare Tunnel.",
    );
  }
  let sampler: JsonValue;
  try {
    sampler = JSON.parse(form.sampler);
  } catch (cause) {
    return err(
      `The sampler isn't valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  if (!isRecord(sampler)) {
    return err(
      'The sampler must be a JSON object, like { "temperature": 0.8 }.',
    );
  }
  // Through the Worker, the key is the Worker's secret: none is kept here.
  const apiKey = form.proxied ? "" : form.apiKey.trim();
  if (url.username || url.password || url.search || url.hash)
    return err(
      "Use a server address without credentials, a query or a fragment.",
    );
  const model = form.model.trim();
  const tokens = form.contextTokens?.trim()
    ? Number(form.contextTokens)
    : undefined;
  if (
    tokens !== undefined &&
    sampler.max_tokens !== undefined &&
    (typeof sampler.max_tokens !== "number" ||
      !Number.isInteger(sampler.max_tokens) ||
      sampler.max_tokens < 1)
  )
    return err("Use a positive whole number for max_tokens.");
  if (
    tokens !== undefined &&
    (!validLimit(tokens) || tokens <= Number(sampler.max_tokens ?? 400) + 256)
  ) {
    return err(
      "Enter a context size of at least 1,024 tokens with room for the output and prompt.",
    );
  }
  return ok({
    name: existing?.name ?? newId(),
    label,
    ...(tokens !== undefined ? { contextTokens: tokens } : {}),
    ...(form.layout === "completion" ? { layout: form.layout } : {}),
    ...(form.guidance?.trim() ? { guidance: form.guidance.trim() } : {}),
    kind: form.kind,
    baseUrl,
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    sampler: sampler as Sampler,
    ...(form.proxied ? { proxied: true } : {}),
  });
}
