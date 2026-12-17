import { err, ok, type Result } from "neverthrow";
import { useId } from "react";
import type { JsonValue } from "~/llm/types";

export interface SamplerDraft {
  temperature?: string;
  maxTokens?: string;
  extra?: string;
}

function split(base: string) {
  const { temperature, max_tokens, ...extra } = JSON.parse(base) as Record<
    string,
    JsonValue
  >;
  return {
    temperature: String(temperature ?? ""),
    maxTokens: String(max_tokens ?? ""),
    extra: JSON.stringify(extra, null, 2),
  };
}

/** True when any sampler field in `draft` differs from its saved `base` value. */
export function hasSamplerDraft(base: string, draft: SamplerDraft): boolean {
  const values = split(base);
  return (
    (draft.temperature !== undefined &&
      draft.temperature !== values.temperature) ||
    (draft.maxTokens !== undefined && draft.maxTokens !== values.maxTokens) ||
    (draft.extra !== undefined && draft.extra !== values.extra)
  );
}

export function samplerText(
  base: string,
  draft: SamplerDraft,
): Result<string, string> {
  const values = split(base);
  const temp = (draft.temperature ?? values.temperature).trim();
  const max = (draft.maxTokens ?? values.maxTokens).trim();
  if (temp && (!Number.isFinite(Number(temp)) || Number(temp) < 0))
    return err("Use a number of 0 or more for temperature.");
  if (max && (!Number.isSafeInteger(Number(max)) || Number(max) < 1))
    return err("Use a positive whole number for max output tokens.");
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
  if ("temperature" in extra || "max_tokens" in extra)
    return err(
      "Use the Temperature and Max output fields for temperature and max_tokens.",
    );
  return ok(
    JSON.stringify({
      ...extra,
      ...(temp ? { temperature: Number(temp) } : {}),
      ...(max ? { max_tokens: Number(max) } : {}),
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
  return (
    <>
      <div className="settings-field">
        <label className="settings-label" htmlFor={`${id}temp`}>
          Temperature
        </label>
        <input
          id={`${id}temp`}
          inputMode="decimal"
          value={draft.temperature ?? values.temperature}
          placeholder="Server default"
          onChange={(e) => change({ temperature: e.target.value })}
        />
      </div>
      <div className="settings-field">
        <label className="settings-label" htmlFor={`${id}max`}>
          Max output tokens
        </label>
        <input
          id={`${id}max`}
          inputMode="numeric"
          value={draft.maxTokens ?? values.maxTokens}
          placeholder="Server default"
          onChange={(e) => change({ maxTokens: e.target.value })}
        />
      </div>
      <details className="settings-wide settings-parameters">
        <summary>Additional parameters</summary>
        <label className="settings-label" htmlFor={`${id}extra`}>
          Sampler JSON
        </label>
        <textarea
          id={`${id}extra`}
          className="settings-code"
          rows={5}
          spellCheck={false}
          value={draft.extra ?? values.extra}
          onChange={(e) => change({ extra: e.target.value })}
        />
        <span className="settings-hint">
          Extra fields sent with each request, such as top_p or min_p.
        </span>
      </details>
    </>
  );
}
