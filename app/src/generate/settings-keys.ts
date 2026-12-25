/**
 * Where a world's model settings are in the key-value store, and the only
 * writes to them. In a world that syncs, what another device last said takes
 * the place of settings that aren't marked as changed here
 * (`shared-settings.ts`), so a change and its mark are one step that no store
 * can take apart. `settings-keys.test.ts` fails for code that names these keys
 * anywhere else.
 */
import type { KeyValueStore } from "~/workspace/tabs";

// They keep the old product name, as every other key does. The last two are
// where builds before provider catalogs kept the other roles' profiles.
const NAMES = {
  models: "backend-profile",
  defaults: "agent-defaults",
  oldAgent: "backend-profile:agent",
  oldIdeas: "backend-profile:ideas",
} as const;
export type SettingsName = keyof typeof NAMES;

const keyOf = (worldId: string, name: string) =>
  `worldcrafter:${worldId}:${name}`;
const markOf = (worldId: string) => keyOf(worldId, `${NAMES.models}:changed`);

export const readSettings = (
  keyValue: KeyValueStore,
  worldId: string,
  name: SettingsName,
): string | null => keyValue.getItem(keyOf(worldId, NAMES[name]));

/** Writes what was changed on this device. Throws if the browser refuses. */
export function changeSettings(
  keyValue: KeyValueStore,
  worldId: string,
  name: SettingsName,
  text: string,
): void {
  // First: marked without a change does no harm, and a change without the
  // mark would be undone by the next sync.
  keyValue.setItem(markOf(worldId), "true");
  keyValue.setItem(keyOf(worldId, NAMES[name]), text);
}

/** Writes what the world's records say. Throws if the browser refuses. */
export function adoptSettings(
  keyValue: KeyValueStore,
  worldId: string,
  name: SettingsName,
  text: string,
): void {
  keyValue.setItem(keyOf(worldId, NAMES[name]), text);
}

/** Whether any were changed here since the records last had them. It outlasts
 * the page. */
export const settingsChanged = (
  keyValue: KeyValueStore,
  worldId: string,
): boolean => keyValue.getItem(markOf(worldId)) === "true";

/** The world's records have them as they are now. */
export function settingsRecorded(
  keyValue: KeyValueStore,
  worldId: string,
): void {
  try {
    keyValue.setItem(markOf(worldId), "null");
  } catch {
    // Still marked, so they are compared with the records once more.
  }
}
