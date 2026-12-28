/**
 * What a writer last chose and typed in Simulate, for each scene's page. It is
 * kept for the world as a tab's place is, so a reload or another page loses
 * none of it. It is no part of the story, and isn't synced.
 */
import { createStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

/** The scene on the page, or the one that comes after it. */
export type SimulationMode = "scene" | "next";

/** When the scene opens, as the writer says it. */
export interface WhenChosen {
  /** `new` where the story has no event to go by. */
  readonly how: "at" | "after" | "new";
  /** Blank until one is chosen. */
  readonly eventId: string;
}

export interface SimulationSetup {
  /** Null until the writer changes who the app chose. */
  readonly actors: readonly string[] | null;
  /** Told to the characters. */
  readonly situation: string;
  /** Told to the Director alone. */
  readonly directorNotes: string;
  readonly when: WhenChosen | null;
}

export const NO_SETUP: SimulationSetup = {
  actors: null,
  situation: "",
  directorNotes: "",
  when: null,
};

interface Kept {
  readonly open: SimulationMode | null;
  readonly scene?: SimulationSetup;
  readonly next?: SimulationSetup;
}
type ByDocument = Readonly<Record<string, Kept>>;

/** Pages it is kept for: the last ones used. */
const PAGES = 40;

const keyFor = (worldId: string) => `worldcrafter:${worldId}:simulate`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown) => (typeof value === "string" ? value : "");

function readSetup(value: unknown): SimulationSetup | undefined {
  if (!isObject(value)) return undefined;
  const { actors, when } = value;
  const how = isObject(when) ? when.how : null;
  return {
    actors: Array.isArray(actors)
      ? actors.filter((id) => typeof id === "string")
      : null,
    situation: text(value.situation),
    directorNotes: text(value.directorNotes),
    when:
      isObject(when) && (how === "at" || how === "after" || how === "new")
        ? { how, eventId: text(when.eventId) }
        : null,
  };
}

/** What is stored, or nothing where it isn't what this wrote. */
function readAll(stored: string | null): ByDocument {
  let value: unknown = null;
  try {
    value = JSON.parse(stored ?? "null");
  } catch {
    return {};
  }
  if (!isObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([id, kept]) => {
      if (!isObject(kept)) return [];
      const { open } = kept;
      const [scene, next] = [readSetup(kept.scene), readSetup(kept.next)];
      return [
        [
          id,
          {
            open: open === "scene" || open === "next" ? open : null,
            ...(scene ? { scene } : {}),
            ...(next ? { next } : {}),
          },
        ],
      ];
    }),
  );
}

export function createSimulationSetups(
  keyValue: KeyValueStore,
  worldId: string,
) {
  const state = createStore(readAll(keyValue.getItem(keyFor(worldId))));
  const change = (documentId: string, part: Partial<Kept>) => {
    const { [documentId]: before, ...others } = state.get();
    state.set(
      Object.fromEntries([
        ...Object.entries(others).slice(1 - PAGES),
        [documentId, { open: null, ...before, ...part }],
      ]),
    );
    try {
      keyValue.setItem(keyFor(worldId), JSON.stringify(state.get()));
    } catch (cause) {
      // It stays on the page. Only a reload would lose it.
      console.warn(`Could not keep what Simulate has in ${worldId}`, cause);
    }
  };
  const of = (documentId: string, mode: SimulationMode): SimulationSetup =>
    state.get()[documentId]?.[mode] ?? NO_SETUP;
  return {
    state,
    of,
    set: (
      documentId: string,
      mode: SimulationMode,
      part: Partial<SimulationSetup>,
    ) => change(documentId, { [mode]: { ...of(documentId, mode), ...part } }),
    opened: (documentId: string): SimulationMode | null =>
      state.get()[documentId]?.open ?? null,
    open: (documentId: string, open: SimulationMode | null) =>
      change(documentId, { open }),
  };
}

export type SimulationSetups = ReturnType<typeof createSimulationSetups>;
