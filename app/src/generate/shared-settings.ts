/**
 * Carries a synced world's model settings between devices: its providers with
 * their API keys, each role's models, guidance and samplers, and the agent's
 * instructions and step limit.
 *
 * Each device goes on reading its own copy in the key-value store, so a world
 * that doesn't sync never has these in its records. While a world syncs, the
 * same settings are also one record of it (`storage/model-settings.ts`), always
 * whole. A change made here is written there before a sync, and what a sync
 * brought is taken over after it.
 */
import {
  type AgentDefaultsStore,
  readAgentDefaults,
  replaceAgentDefaults,
} from "~/agent/defaults";
import { canonicalJson } from "~/storage/canonical";
import { MODEL_SETTINGS_KEY } from "~/storage/change-log";
import { modelSettingsRecord } from "~/storage/model-settings";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { MAIN } from "~/storage/versions";
import type { KeyValueStore } from "~/workspace/tabs";
import { type ProviderStore, parseCatalog } from "./providers";
import { settingsChanged, settingsRecorded } from "./settings-keys";

export interface SharedSettings {
  /**
   * Writes the settings to the world's records if they were changed here since
   * that was last done. With `first`, also if the records have none yet.
   * Answers whether it wrote.
   */
  put(first?: boolean): Promise<boolean>;
  /**
   * Takes over what the records say, unless something was changed here
   * meanwhile. With `synced`, when the records are known to have what the
   * server has, a world without settings there gets this device's. Answers
   * whether it wrote any, which then have to be sent.
   */
  take(synced: boolean): Promise<boolean>;
  /** Calls `listener` whenever something was changed here. */
  subscribe(listener: () => void): () => void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function createSharedSettings(
  storage: StorageAdapter,
  providers: ProviderStore,
  defaults: Pick<AgentDefaultsStore, "subscribe">,
  keyValue: KeyValueStore,
  worldId: string,
): SharedSettings {
  const local = () => ({
    ...providers.get(),
    agentDefaults: readAgentDefaults(keyValue, worldId),
  });
  const changed = () => settingsChanged(keyValue, worldId);
  const recorded = () => settingsRecorded(keyValue, worldId);
  /** Whether there is anything to spare a writer from setting up again. */
  const isSetUp = ({
    providers,
    roles,
    agentDefaults,
  }: ReturnType<typeof local>) =>
    providers.length > 0 ||
    Object.keys(agentDefaults).length > 0 ||
    Object.values(roles).some((role) => role.guidance);
  /** Null when there is none; undefined when it can't be read or used now. */
  const held = async () => {
    const place = await storage.sync.place();
    // Another version has a copy from when it was made. Only Main syncs.
    if (place.isErr() || place.value.version !== MAIN) return undefined;
    const record = await storage.agentRecords.load(MODEL_SETTINGS_KEY);
    if (record.isOk()) return record.value.data;
    return record.error.kind === "not_found" ? null : undefined;
  };

  // A failed read or write here is tried again with the next sync: what was
  // changed stays marked until it is in the records.
  const put = async (first = false): Promise<boolean> => {
    if (!changed() && !first) return false;
    const there = await held();
    if (there === undefined) return false;
    const now = local();
    if (!changed() && (there !== null || !isSetUp(now))) return false;
    const says = canonicalJson(now);
    if (there !== null && canonicalJson(there) === says) {
      recorded();
      return false;
    }
    const saved = await recordedAs(storage, {
      who: "writer",
      label: "modelSettings",
    }).agentRecords.save(
      modelSettingsRecord(JSON.parse(says) as JsonValue, Date.now()),
    );
    if (saved.isErr()) return false;
    if (canonicalJson(local()) === says) recorded();
    return true;
  };

  return {
    put,
    async take(synced) {
      if (changed()) return false;
      const there = await held();
      if (there === undefined) return false;
      if (there === null) return synced && put(true);
      const catalog = parseCatalog(there);
      // A newer build may write what this one can't read. It keeps its own.
      if (catalog === null || !isObject(there) || changed()) return false;
      const { agentDefaults } = there;
      const now = local();
      if (canonicalJson({ ...catalog, agentDefaults }) === canonicalJson(now))
        return false;
      // First, because Settings reads them again when the providers change.
      const replaced = replaceAgentDefaults(keyValue, worldId, agentDefaults);
      if (replaced.isOk()) providers.adopt(catalog);
      return false;
    },
    subscribe(listener) {
      const heard = () => {
        // Not what was only taken over from the records.
        if (changed()) listener();
      };
      const stops = [providers, defaults].map((s) => s.subscribe(heard));
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
