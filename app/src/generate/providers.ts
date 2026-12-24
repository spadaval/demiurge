/** Provider secrets live once per world. Each role keeps a list of models,
 * most recently selected first. Only the resolved profile reaches a request.
 * In a world that syncs, `shared-settings.ts` carries them to other devices. */
import { err, ok, type Result } from "neverthrow";
import type { BackendProfile } from "~/llm/types";
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import {
  DEFAULT_SAMPLER,
  labelOf,
  type ModelRole,
  type ProfileStore,
  parseProfile,
} from "./profile";

export const ROLES = ["prose", "agent", "ideas"] as const;
export type Provider = Pick<
  BackendProfile,
  "name" | "label" | "kind" | "baseUrl" | "apiKey" | "proxied" | "model"
> & { extraModels?: readonly string[] };
export type Assignment = Pick<
  BackendProfile,
  "sampler" | "model" | "layout" | "contextTokens"
> & { provider: string };
export type RoleSettings = {
  name: string;
  guidance: string;
  models: readonly Assignment[];
  /** Keep the per-provider settings when a writer switches this role off. */
  disabled?: boolean;
};
export type Catalog = {
  providers: readonly Provider[];
  roles: Record<ModelRole, RoleSettings>;
};

export interface ProviderStore extends Store<Catalog> {
  save(next: Catalog): Result<void, string>;
  /** Whether `save` ran since these settings were last in the world's records
   * (`shared-settings.ts`). It outlasts the page. */
  changed(): boolean;
  /** The world's records have them as they are now. */
  recorded(): void;
  /** Puts another device's settings in place of these. */
  adopt(next: Catalog): Result<void, string>;
  profiles: Record<ModelRole, ProfileStore>;
}

export function connection(profile: BackendProfile): Provider {
  const { name, kind, baseUrl, model, apiKey, proxied } = profile;
  return {
    name,
    label: labelOf(profile),
    kind,
    baseUrl,
    ...(model ? { model } : {}),
    ...(proxied ? { proxied: true } : apiKey ? { apiKey } : {}),
  };
}

export function assignment(
  provider: string,
  profile: BackendProfile,
): Assignment {
  const { sampler, model, layout, contextTokens } = profile;
  return {
    provider,
    sampler,
    ...(model ? { model } : {}),
    ...(layout ? { layout } : {}),
    ...(contextTokens ? { contextTokens } : {}),
  };
}

export function initialModel(provider: string): Assignment {
  return { provider, sampler: DEFAULT_SAMPLER };
}

export function activeModel(role: RoleSettings) {
  return role.disabled ? undefined : role.models[0];
}

export function resolveProfile(
  catalog: Catalog,
  role: ModelRole,
  choice = activeModel(catalog.roles[role]),
): BackendProfile | null {
  if (!choice) return null;
  const { provider, ...model } = choice;
  const source = catalog.providers.find((p) => p.name === provider);
  if (!source) return null;
  const { name, guidance } = catalog.roles[role];
  const { extraModels: _ids, ...backend } = source;
  return { ...backend, ...model, name, ...(guidance ? { guidance } : {}) };
}

/** The first entry follows the provider default, including a server
 * that chooses its own model. Older catalogs only have role overrides. */
export function modelIds(provider: Provider): string[] {
  return [provider.model ?? "", ...(provider.extraModels ?? [])];
}

function includeOverrides(catalog: Catalog): Catalog {
  const providers = catalog.providers.map((provider) => {
    const ids = new Set(modelIds(provider));
    for (const role of ROLES) {
      const choice = catalog.roles[role].models.find(
        (m) => m.provider === provider.name,
      );
      if (choice?.model) ids.add(choice.model);
    }
    return ids.size > 1
      ? { ...provider, extraModels: [...ids].slice(1) }
      : provider;
  });
  return { ...catalog, providers };
}

/** Keep remembered choices on edit. Only the first connection starts active. */
export function updateProvider(
  catalog: Catalog,
  provider: Provider,
  roles: readonly ModelRole[] = catalog.providers.length === 0
    ? ROLES
    : ROLES.filter((role) =>
        catalog.roles[role].models.some((m) => m.provider === provider.name),
      ),
): Catalog {
  const providers = [...catalog.providers];
  const index = providers.findIndex((p) => p.name === provider.name);
  if (index < 0) providers.push(provider);
  else providers[index] = provider;
  const next = { ...catalog.roles };
  for (const role of ROLES) {
    const current = next[role];
    // A removed model can also be remembered by a role that is Off or
    // using another provider. Keep its sampling settings on the default.
    const remembered = current.models.find((m) => m.provider === provider.name);
    if (
      remembered?.model &&
      !modelIds(provider).includes(remembered.model) &&
      roles.includes(role)
    ) {
      const { model, ...fallback } = remembered;
      next[role] = {
        ...current,
        models: current.models.map((m) => (m === remembered ? fallback : m)),
      };
    }
    const has = !!remembered;
    if (has === roles.includes(role)) continue;
    next[role] = {
      ...current,
      ...(catalog.providers.length === 0 ? { disabled: false } : {}),
      models: has
        ? current.models.filter((m) => m.provider !== provider.name)
        : [...current.models, initialModel(provider.name)],
    };
  }
  return { providers, roles: next };
}

export function selectModel(
  catalog: Catalog,
  role: ModelRole,
  model: Assignment,
  guidance: string,
): Catalog {
  const current = catalog.roles[role];
  return includeOverrides({
    ...catalog,
    roles: {
      ...catalog.roles,
      [role]: {
        ...current,
        guidance,
        disabled: false,
        models: [
          model,
          ...current.models.filter((m) => m.provider !== model.provider),
        ],
      },
    },
  });
}

function read(keyValue: KeyValueStore, key: string): unknown {
  try {
    return JSON.parse(keyValue.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseCatalog(value: unknown): Catalog | null {
  if (!record(value) || !Array.isArray(value.providers) || !record(value.roles))
    return null;
  const providers: Provider[] = [];
  for (const raw of value.providers) {
    const p = record(raw) && parseProfile({ ...raw, sampler: {} });
    if (!p || providers.some((s) => s.name === p.name)) return null;
    const provider = connection(p);
    if (record(raw) && Array.isArray(raw.extraModels)) {
      const ids = new Set<string>();
      for (const value of raw.extraModels) {
        if (
          typeof value === "string" &&
          value.trim() &&
          value.trim() !== p.model
        )
          ids.add(value.trim());
      }
      if (ids.size) provider.extraModels = [...ids];
    }
    providers.push(provider);
  }
  const roles = {} as Catalog["roles"];
  for (const role of ROLES) {
    const data = value.roles[role];
    if (
      !record(data) ||
      typeof data.name !== "string" ||
      typeof data.guidance !== "string" ||
      !Array.isArray(data.models)
    )
      return null;
    const models: Assignment[] = [];
    for (const raw of data.models) {
      if (!record(raw)) return null;
      const provider = providers.find((p) => p.name === raw.provider);
      if (!provider || models.some((m) => m.provider === provider.name))
        return null;
      const p = parseProfile({ ...provider, model: undefined, ...raw });
      if (!p) return null;
      models.push(assignment(provider.name, p));
    }
    roles[role] = {
      name: data.name,
      guidance: data.guidance,
      models,
      ...(typeof data.disabled === "boolean"
        ? { disabled: data.disabled }
        : {}),
    };
  }
  return includeOverrides({ providers, roles });
}

/** Turn the old implicit Writing fallback into explicit assignments. Never
 * combine accounts just because their URLs match. Keep stable request IDs. */
function legacyCatalog(
  primary: BackendProfile | null,
  agent: BackendProfile | null,
  ideas: BackendProfile | null,
): Catalog {
  const providers: Provider[] = [];
  const roles = {} as Catalog["roles"];
  for (const role of ROLES) {
    const own = role === "prose" ? primary : role === "agent" ? agent : ideas;
    const profile = own ?? primary;
    const name =
      own?.name ??
      (primary && role === "ideas" ? `ideas-${primary.name}` : primary?.name) ??
      `profile-${crypto.randomUUID()}`;
    const settings: RoleSettings = {
      name,
      guidance: role === "agent" ? "" : (profile?.guidance ?? ""),
      models: [],
    };
    if (profile) {
      const provider = own ? role : "prose";
      if (own)
        providers.push(
          connection({ ...own, name: provider, label: labelOf(own) }),
        );
      const model = assignment(provider, profile);
      if (role === "agent") {
        delete model.layout;
      }
      delete model.model;
      settings.models = [model];
    }
    roles[role] = settings;
  }
  return { providers, roles };
}

export function createProviderStore(
  keyValue: KeyValueStore,
  worldId: string,
): ProviderStore {
  const key = `worldcrafter:${worldId}:backend-profile`;
  const changedKey = `${key}:changed`;
  const raw = read(keyValue, key);
  const catalog =
    parseCatalog(raw) ??
    legacyCatalog(
      parseProfile(raw),
      parseProfile(read(keyValue, `${key}:agent`)),
      parseProfile(read(keyValue, `${key}:ideas`)),
    );
  const state = createStore(catalog);
  const profiles = {
    prose: createStore(resolveProfile(catalog, "prose")),
    agent: createStore(resolveProfile(catalog, "agent")),
    ideas: createStore(resolveProfile(catalog, "ideas")),
  };
  const store = (next: Catalog, own: boolean): Result<void, string> => {
    try {
      // First: marked without a change does no harm, and a change without
      // the mark would give way to what another device last said.
      if (own) keyValue.setItem(changedKey, "true");
      keyValue.setItem(key, JSON.stringify(next));
    } catch (cause) {
      return err(
        `The browser refused to store the model settings (${cause instanceof Error ? cause.message : String(cause)}).`,
      );
    }
    state.set({ ...next });
    for (const role of ROLES) profiles[role].set(resolveProfile(next, role));
    // Retire old copies of credentials only after the complete catalog is durable.
    try {
      for (const suffix of [":agent", ":ideas"]) {
        if (
          keyValue.getItem(key + suffix) !== null &&
          keyValue.getItem(key + suffix) !== "null"
        )
          keyValue.setItem(key + suffix, "null");
      }
    } catch {
      return err(
        "Settings saved, but the browser could not clear the old provider credentials.",
      );
    }
    return ok(undefined);
  };
  return {
    get: state.get,
    subscribe: state.subscribe,
    profiles,
    save: (next) => store(next, true),
    adopt: (next) => store(next, false),
    changed: () => read(keyValue, changedKey) === true,
    recorded() {
      try {
        keyValue.setItem(changedKey, "null");
      } catch {
        // Still marked, so they are compared with the records once more.
      }
    },
  };
}
