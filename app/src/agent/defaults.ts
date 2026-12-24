/**
 * What a new story agent session starts with, per backend profile and role:
 * a system prompt, a model and a sampler the writer saved as that profile's
 * default from the agent slip ("Profile default"), and the step limit, set
 * in Settings. An edit scoped to "This session" goes on the session record
 * instead (`AgentRunner.configure`).
 *
 * Like the profile itself (`generate/profile.ts`), this is configuration of
 * this browser, kept per world in a key-value store (localStorage), keyed by
 * the profile's stable `name`, so relabelling the profile keeps its defaults.
 * In a world that syncs, `generate/shared-settings.ts` carries it to other
 * devices.
 */

import { err, ok, type Result } from "neverthrow";
import {
  adoptSettings,
  changeSettings,
  readSettings,
} from "../generate/settings-keys";
import { withoutOutputLimit } from "../llm/client";
import type { Sampler } from "../llm/types";
import type { KeyValueStore } from "../workspace/tabs";
import { AGENT_ROLES, type AgentRole } from "./profiles";
import { defaultSystemPrompt } from "./prompt";

/** A role's saved defaults; a field that is absent was never saved. */
export type RoleDefaults = {
  systemPrompt?: string;
  model?: string;
  sampler?: Sampler;
  /** How many model calls one run may make (`SessionSpec.maxSteps`). */
  maxSteps?: number;
};

/** Changes to a role's defaults; `model: null` goes back to the profile's. */
export type DefaultChanges = {
  systemPrompt?: string;
  model?: string | null;
  sampler?: Sampler;
  maxSteps?: number;
};

/** What a new session of `role` with a profile starts with. */
export type SessionDefaults = {
  systemPrompt: string;
  /** In place of the profile's model; none when nothing was saved. */
  model?: string;
  /** Laid over the role binding's sampler; none when nothing was saved. */
  sampler?: Sampler;
  /** The runner's `DEFAULT_MAX_STEPS` when nothing was saved. */
  maxSteps?: number;
};

/** The step limits Settings accepts for a run. */
export const MAX_STEPS_RANGE = { min: 1, max: 100 } as const;

export const isMaxSteps = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= MAX_STEPS_RANGE.min &&
  value <= MAX_STEPS_RANGE.max;

export interface AgentDefaultsStore {
  /** The saved defaults, with the built-in system prompt for what isn't. */
  get(profile: string, role: AgentRole): SessionDefaults;
  /**
   * Saves `changes` over what is saved for the profile and role. Err with
   * the reason if the browser refused.
   */
  save(
    profile: string,
    role: AgentRole,
    changes: DefaultChanges,
  ): Result<void, string>;
  /** Calls `listener` after every save, so that a world that syncs sends it. */
  subscribe(listener: () => void): () => void;
}

type Saved = Record<string, Partial<Record<AgentRole, RoleDefaults>>>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One role's stored defaults, keeping only the fields in the right shape. */
function roleDefaults(value: unknown): RoleDefaults {
  if (!isObject(value)) return {};
  const { systemPrompt, model, maxSteps } = value;
  // Read back from JSON, so every value is a JSON value.
  const saved = isObject(value.sampler) ? (value.sampler as Sampler) : {};
  const sampler = withoutOutputLimit(saved);
  // A sampler that held only a limit was never saved, as far as Talk goes.
  const onlyLimit =
    Object.keys(sampler).length === 0 && Object.keys(saved).length > 0;
  return {
    ...(typeof systemPrompt === "string" ? { systemPrompt } : {}),
    ...(typeof model === "string" ? { model } : {}),
    ...(isObject(value.sampler) && !onlyLimit ? { sampler } : {}),
    ...(isMaxSteps(maxSteps) ? { maxSteps } : {}),
  };
}

function parse(text: string | null): Saved {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "null");
  } catch {
    // Unreadable counts as nothing saved; the built-in defaults apply.
    return {};
  }
  if (!isObject(value)) return {};
  const saved: Saved = {};
  for (const [profile, roles] of Object.entries(value)) {
    if (!isObject(roles)) continue;
    const entry: Partial<Record<AgentRole, RoleDefaults>> = {};
    for (const role of AGENT_ROLES) {
      if (roles[role] !== undefined) entry[role] = roleDefaults(roles[role]);
    }
    saved[profile] = entry;
  }
  return saved;
}

/** All that is saved for a world, for its other devices
 * (`generate/shared-settings.ts`). */
export const readAgentDefaults = (keyValue: KeyValueStore, worldId: string) =>
  parse(readSettings(keyValue, worldId, "defaults"));

/** Puts what another device saved in place of what is saved here. */
export function replaceAgentDefaults(
  keyValue: KeyValueStore,
  worldId: string,
  saved: unknown,
): Result<void, string> {
  return write(
    adoptSettings,
    keyValue,
    worldId,
    parse(JSON.stringify(saved ?? {})),
  );
}

function write(
  put: typeof changeSettings,
  keyValue: KeyValueStore,
  worldId: string,
  saved: Saved,
): Result<void, string> {
  try {
    put(keyValue, worldId, "defaults", JSON.stringify(saved));
  } catch (cause) {
    return err(
      `The browser refused to store the default (${cause instanceof Error ? cause.message : String(cause)}).`,
    );
  }
  return ok(undefined);
}

export function createAgentDefaultsStore(
  keyValue: KeyValueStore,
  worldId: string,
): AgentDefaultsStore {
  const listeners = new Set<() => void>();
  return {
    get(profile, role) {
      const saved = readAgentDefaults(keyValue, worldId)[profile]?.[role] ?? {};
      return {
        systemPrompt: saved.systemPrompt ?? defaultSystemPrompt(role),
        ...(saved.model === undefined ? {} : { model: saved.model }),
        ...(saved.sampler === undefined ? {} : { sampler: saved.sampler }),
        ...(saved.maxSteps === undefined ? {} : { maxSteps: saved.maxSteps }),
      };
    },
    save(profile, role, changes) {
      if (changes.maxSteps !== undefined && !isMaxSteps(changes.maxSteps)) {
        return err(
          `The step limit must be a whole number from ${MAX_STEPS_RANGE.min} to ${MAX_STEPS_RANGE.max}.`,
        );
      }
      const saved = readAgentDefaults(keyValue, worldId);
      const roles = saved[profile] ?? {};
      const { model, ...rest } = changes;
      const next: RoleDefaults = { ...roles[role], ...rest };
      if (model === null) delete next.model;
      else if (model !== undefined) next.model = model;
      roles[role] = next;
      saved[profile] = roles;
      return write(changeSettings, keyValue, worldId, saved).andTee(() => {
        for (const listener of [...listeners]) listener();
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
