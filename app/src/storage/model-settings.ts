/**
 * The record that carries a synced world's model settings to other devices,
 * API keys included, and how they are kept out of files. `MODEL_SETTINGS_KEY`
 * says where it is and why there.
 */
import { isModelSettings, MODEL_SETTINGS_KEY } from "./change-log";
import type { JsonValue, StoredAgentRecord, WorldRecords } from "./types";
import type { WorldHistory } from "./versions";

export const modelSettingsRecord = (
  data: JsonValue,
  updatedAt: number,
): StoredAgentRecord => ({
  id: MODEL_SETTINGS_KEY,
  sessionId: "model-settings",
  kind: "model-settings",
  data,
  updatedAt,
});

const strip = <
  T extends { readonly agentRecords: readonly StoredAgentRecord[] },
>(
  state: T,
): T => ({
  ...state,
  agentRecords: state.agentRecords.filter(
    ({ id }) => id !== MODEL_SETTINGS_KEY,
  ),
});

/** A world for a file, which never holds a provider connection or a key. */
export function withoutModelSettings(
  records: WorldRecords,
  history: WorldHistory | null,
): { readonly records: WorldRecords; readonly history: WorldHistory | null } {
  const log = <T extends Omit<WorldHistory["log"], "line">>(from: T): T => ({
    ...from,
    entries: from.entries.map((entry) =>
      entry.records.some((r) => isModelSettings(r.collection, r.key))
        ? {
            ...entry,
            records: entry.records.filter(
              (r) => !isModelSettings(r.collection, r.key),
            ),
          }
        : entry,
    ),
    starts: from.starts.map((start) => ({
      ...start,
      state: strip(start.state),
    })),
  });
  return {
    records: strip(records),
    history: history && {
      ...history,
      log: log(history.log),
      others: history.others.map(log),
      parked: history.parked.map((each) => ({
        ...each,
        state: strip(each.state),
      })),
    },
  };
}
