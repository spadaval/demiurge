import { err, ok, type Result } from "neverthrow";
import { useId, useState } from "react";
import { outputLimitProblem } from "~/llm/client";
import type { BackendKind, JsonValue } from "~/llm/types";

interface SamplerField {
  key: string;
  label: string;
  min: number;
  max?: number;
  whole?: true;
  /** Another name the server takes for the same value. */
  alias?: string;
}

const COMMON: readonly SamplerField[] = [
  { key: "temperature", label: "Temperature", min: 0 },
  { key: "top_p", label: "Top P", min: 0, max: 1 },
  { key: "top_k", label: "Top K", min: 0, whole: true },
  { key: "min_p", label: "Min P", min: 0, max: 1 },
];
const REPETITION = { label: "Repetition penalty", min: 0, max: 2 };
const XTC: readonly SamplerField[] = [
  { key: "xtc_probability", label: "XTC probability", min: 0, max: 1 },
  { key: "xtc_threshold", label: "XTC threshold", min: 0, max: 1 },
];
const DRY: readonly SamplerField[] = [
  { key: "dry_multiplier", label: "DRY multiplier", min: 0 },
  { key: "dry_base", label: "DRY base", min: 0 },
  {
    key: "dry_allowed_length",
    label: "DRY allowed length",
    min: 0,
    whole: true,
  },
  { key: "dry_penalty_last_n", label: "DRY range", min: -1, whole: true },
];

/** The fields shown at once, by the kind of server that reads them. */
const mainFields = (kind: BackendKind): readonly SamplerField[] => [
  ...COMMON,
  kind === "llamacpp"
    ? { ...REPETITION, key: "repeat_penalty", alias: "repetition_penalty" }
    : { ...REPETITION, key: "repetition_penalty" },
];
const fieldsFor = (kind: BackendKind): readonly SamplerField[] =>
  kind === "llamacpp"
    ? [...mainFields(kind), ...XTC, ...DRY]
    : mainFields(kind);

/**
 * What was typed: each field's text by its key, and the JSON of the rest.
 * The keys stand side by side because Settings saves each of them alone, so
 * one bad value doesn't hold up the others.
 */
export interface SamplerDraft {
  [field: `sampler.${string}`]: string;
  extra?: string;
}
const typedIn = (key: string) => `sampler.${key}` as const;

/** A saved sampler as the form shows it. */
function split(base: string, kind: BackendKind) {
  const { max_tokens: _, ...extra } = JSON.parse(base) as Record<
    string,
    JsonValue
  >;
  const saved: Record<string, JsonValue> = {};
  for (const { key, alias } of fieldsFor(kind)) {
    // With both names saved, the server's own one stands and the other goes.
    const value =
      extra[key] ?? (alias === undefined ? undefined : extra[alias]);
    delete extra[key];
    if (alias !== undefined) delete extra[alias];
    if (value !== undefined) saved[key] = value;
  }
  return { saved, extra: JSON.stringify(extra, null, 2) };
}

const isNumber = (field: SamplerField, text: string) => {
  const value = Number(text);
  return (
    Number.isFinite(value) &&
    value >= field.min &&
    value <= (field.max ?? Number.POSITIVE_INFINITY) &&
    (!field.whole || Number.isInteger(value))
  );
};

const rangeOf = ({ min, max, whole }: SamplerField) =>
  `${whole ? "whole number" : "number"} ${
    max === undefined ? `of ${min} or more` : `from ${min} to ${max}`
  }`;

/**
 * `base`, a saved sampler, with what was typed into the fields for `kind`.
 * A field that wasn't touched keeps its saved value whatever it is, so one
 * saved before the field had a range never stops another from saving.
 */
export function samplerText(
  base: string,
  draft: SamplerDraft,
  kind: BackendKind,
): Result<string, string> {
  const fields = fieldsFor(kind);
  const { saved, extra: rest } = split(base, kind);
  const values = { ...saved };
  for (const field of fields) {
    const text = draft[typedIn(field.key)]?.trim();
    if (text === undefined) continue;
    if (text === "") delete values[field.key];
    else if (isNumber(field, text)) values[field.key] = Number(text);
    else return err(`Use a ${rangeOf(field)} for ${field.label}.`);
  }
  let extra: unknown;
  try {
    extra = JSON.parse(
      draft.extra === undefined ? rest : draft.extra.trim() || "{}",
    );
  } catch {
    return err("Additional parameters must be valid JSON.");
  }
  if (!extra || typeof extra !== "object" || Array.isArray(extra))
    return err("Additional parameters must be a JSON object.");
  for (const { key, alias, label } of fields) {
    const name = [key, alias].find((n) => n !== undefined && n in extra);
    if (name) return err(`Use the ${label} field for ${name}.`);
  }
  const limit = outputLimitProblem(extra);
  if (limit) return err(limit);
  return ok(JSON.stringify({ ...extra, ...values }));
}

interface SamplerProps {
  base: string;
  kind: BackendKind;
  draft: SamplerDraft;
  change: (patch: SamplerDraft) => void;
}

function NumberFields({
  fields,
  base,
  kind,
  draft,
  change,
}: SamplerProps & { fields: readonly SamplerField[] }) {
  const id = useId();
  const { saved } = split(base, kind);
  return fields.map(({ key, label, min }) => (
    <div className="settings-field" key={key}>
      <label className="settings-label" htmlFor={id + key}>
        {label}
      </label>
      <input
        id={id + key}
        // A phone's number keys may have no minus sign.
        inputMode={min < 0 ? "text" : "decimal"}
        value={draft[typedIn(key)] ?? String(saved[key] ?? "")}
        placeholder="Server default"
        onChange={(e) => change({ [typedIn(key)]: e.target.value })}
      />
    </div>
  ));
}

/** The samplers every server of this kind reads. */
export const SamplerFields = (props: SamplerProps) => (
  <NumberFields {...props} fields={mainFields(props.kind)} />
);

/** XTC and DRY where the server has them, and JSON for everything else. */
export function MoreSamplers(props: SamplerProps) {
  const { base, kind, draft, change } = props;
  const id = useId();
  const { saved, extra } = split(base, kind);
  // Values already in use are in view; after that the writer decides.
  const [open, setOpen] = useState(() =>
    [...XTC, ...DRY].some(({ key }) => key in saved),
  );
  return (
    <>
      {kind === "llamacpp" && (
        <details
          className="settings-wide"
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>XTC and DRY</summary>
          <div className="settings-fields">
            <NumberFields {...props} fields={XTC} />
            <p className="settings-hint settings-wide">
              XTC sometimes skips the likeliest words, for less predictable
              prose. It is off at probability 0 or a threshold above 0.5.
            </p>
            <NumberFields {...props} fields={DRY} />
            <p className="settings-hint settings-wide">
              DRY discourages repeating a phrase longer than the allowed length.
              It is off at multiplier 0. Range is how many tokens back it looks.
            </p>
          </div>
        </details>
      )}
      <details className="settings-wide">
        <summary>Additional parameters</summary>
        <label className="settings-label" htmlFor={`${id}extra`}>
          Sampler JSON
        </label>
        <textarea
          id={`${id}extra`}
          className="settings-code"
          rows={5}
          spellCheck={false}
          value={draft.extra ?? extra}
          onChange={(e) => change({ extra: e.target.value })}
        />
        <span className="settings-hint">
          Anything else the server reads, such as seed, sent with each request.
        </span>
      </details>
    </>
  );
}
