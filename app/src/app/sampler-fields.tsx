import { err, ok, type Result } from "neverthrow";
import { useId } from "react";
import { outputLimitProblem } from "~/llm/client";
import type { JsonValue } from "~/llm/types";

export interface SamplerDraft {
  temperature?: string;
  extra?: string;
}

function split(base: string) {
  const {
    temperature,
    max_tokens: _,
    ...extra
  } = JSON.parse(base) as Record<string, JsonValue>;
  return {
    temperature: String(temperature ?? ""),
    extra: JSON.stringify(extra, null, 2),
  };
}

/** True when any sampler field in `draft` differs from its saved `base` value. */
export function hasSamplerDraft(base: string, draft: SamplerDraft): boolean {
  const values = split(base);
  return (
    (draft.temperature !== undefined &&
      draft.temperature !== values.temperature) ||
    (draft.extra !== undefined && draft.extra !== values.extra)
  );
}

export function samplerText(
  base: string,
  draft: SamplerDraft,
): Result<string, string> {
  const values = split(base);
  const temp = (draft.temperature ?? values.temperature).trim();
  if (temp && (!Number.isFinite(Number(temp)) || Number(temp) < 0))
    return err("Use a number of 0 or more for temperature.");
  let extra: unknown;
  try {
    extra = JSON.parse(
      draft.extra?.trim() || (draft.extra === undefined ? values.extra : "{}"),
    );
  } catch {
    return err("Additional parameters must be valid JSON.");
  }
  if (!extra || typeof extra !== "object" || Array.isArray(extra))
    return err("Additional parameters must be a JSON object.");
  if ("temperature" in extra)
    return err("Use the Temperature field for temperature.");
  const limit = outputLimitProblem(extra);
  if (limit) return err(limit);
  return ok(
    JSON.stringify({
      ...extra,
      ...(temp ? { temperature: Number(temp) } : {}),
    }),
  );
}

export function SamplerFields({
  base,
  draft,
  change,
}: {
  base: string;
  draft: SamplerDraft;
  change: (patch: SamplerDraft) => void;
}) {
  const id = useId();
  const values = split(base);
  const temperature = draft.temperature ?? values.temperature;
  const warmth = Number(temperature);
  return (
    <>
      <div className="settings-line">
        <label htmlFor={`${id}temp`}>Temperature</label>
        <div className="settings-slider">
          <input
            type="range"
            aria-label="Temperature, from 0 to 2"
            min="0"
            max="2"
            step="0.05"
            // The middle, dimmed, while the server decides.
            value={
              temperature.trim() === "" || !Number.isFinite(warmth)
                ? 1
                : Math.min(2, Math.max(0, warmth))
            }
            data-unset={temperature.trim() === "" ? "" : undefined}
            onChange={(e) => change({ temperature: e.target.value })}
          />
          <input
            id={`${id}temp`}
            inputMode="decimal"
            value={temperature}
            placeholder="Default"
            onChange={(e) => change({ temperature: e.target.value })}
          />
        </div>
      </div>
      <details className="settings-parameters">
        <summary>Additional parameters</summary>
        <div className="field">
          <label htmlFor={`${id}extra`}>Sampler JSON</label>
          <textarea
            id={`${id}extra`}
            className="settings-code"
            rows={5}
            spellCheck={false}
            value={draft.extra ?? values.extra}
            onChange={(e) => change({ extra: e.target.value })}
          />
          <span className="field-hint">
            Sent with each request, such as top_p or min_p.
          </span>
        </div>
      </details>
    </>
  );
}
