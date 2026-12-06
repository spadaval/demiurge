import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { defaultLayers, LAYERS, type LayerId } from "./model";

/**
 * Which layers are on. Workspace UI state, like the open tabs: persisted per
 * world in a key-value store, never in the world.
 *
 * Every layer but Subtext is on or off for the whole workspace, once the
 * writer has turned one on or off; until then each scene shows its defaults
 * (`defaultLayers`: Speakers where speakers are marked). Subtext is opted
 * into per scene, until its inference has proved accurate, so turning it on
 * in one scene leaves it off in the others.
 */
export interface LayerState {
  /** The global layers the writer has chosen, or null before they choose. */
  readonly on: ReadonlySet<LayerId> | null;
  readonly subtextScenes: ReadonlySet<string>;
}

/** The scene a toggle is made in. */
export interface ToggledIn {
  readonly documentId: string;
  /** Whether the scene has speakers marked, which sets its defaults. */
  readonly hasSpeakers: boolean;
}

export interface LayerStore extends Store<LayerState> {
  /**
   * Toggles `layer` as the scene shows it; for Subtext, only in that scene.
   * The first toggle of a global layer turns the scene's defaults into the
   * writer's choice for every scene.
   */
  toggle(layer: LayerId, scene: ToggledIn): void;
}

// Keeps the old product name: renaming it would strand existing data.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:layers`;

const isLayer = (value: unknown): value is LayerId =>
  typeof value === "string" && (LAYERS as readonly string[]).includes(value);

export function loadLayerState(
  store: KeyValueStore,
  worldId: string,
): LayerState {
  const fallback: LayerState = { on: null, subtextScenes: new Set() };
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return fallback;
  }
  if (typeof parsed !== "object" || parsed === null) return fallback;
  const { on, subtextScenes } = parsed as Record<string, unknown>;
  return {
    on: Array.isArray(on)
      ? new Set(on.filter(isLayer).filter((layer) => layer !== "subtext"))
      : null,
    subtextScenes: new Set(
      Array.isArray(subtextScenes)
        ? subtextScenes.filter((id): id is string => typeof id === "string")
        : [],
    ),
  };
}

export function createLayerStore(
  keyValue: KeyValueStore,
  worldId: string,
): LayerStore {
  const store = createStore(loadLayerState(keyValue, worldId));
  const save = (state: LayerState) => {
    try {
      keyValue.setItem(
        keyFor(worldId),
        JSON.stringify({
          ...(state.on === null ? {} : { on: [...state.on] }),
          subtextScenes: [...state.subtextScenes],
        }),
      );
    } catch (cause) {
      // Losing layer state loses no writing.
      console.warn(`Could not save layer state for world ${worldId}`, cause);
    }
  };
  return {
    ...store,
    toggle(layer, { documentId, hasSpeakers }) {
      const { on, subtextScenes } = store.get();
      const flip = <T>(set: ReadonlySet<T>, item: T) => {
        const next = new Set(set);
        if (!next.delete(item)) next.add(item);
        return next;
      };
      const next: LayerState =
        layer === "subtext"
          ? { on, subtextScenes: flip(subtextScenes, documentId) }
          : {
              on: flip(on ?? defaultLayers(hasSpeakers), layer),
              subtextScenes,
            };
      store.set(next);
      save(next);
    },
  };
}
