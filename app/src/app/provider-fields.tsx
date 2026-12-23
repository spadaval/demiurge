import { Eye, EyeOff, Plus, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { BACKEND_KINDS, type ProfileForm } from "~/generate/profile";
import { normalizeBaseUrl } from "~/llm/proxy";
import type { BackendKind } from "~/llm/types";

export type ModelRow = { key: string; value: string };

interface ProviderPreset {
  readonly label: string;
  readonly baseUrl: string;
  readonly kind: BackendKind;
  readonly model: string;
}

const CUSTOM_PRESET = "custom";
const SUBSCRIPTION_ORIGIN = "http://127.0.0.1:4732";

const BASE_PRESETS: readonly ProviderPreset[] = [
  {
    label: "Local",
    baseUrl: "http://localhost:8080/v1",
    kind: "llamacpp",
    model: "",
  },
  {
    label: "Featherless",
    baseUrl: "https://api.featherless.ai/v1",
    kind: "generic",
    model: "TheDrummer/Artemis-31B-v1.2",
  },
  {
    label: "NanoGPT",
    baseUrl: "https://api.nano-gpt.com/api/v1",
    kind: "generic",
    model: "deepseek/deepseek-v4.1-flash-1214-uncensored",
  },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    kind: "openrouter",
    model: "",
  },
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    kind: "generic",
    model: "",
  },
  {
    label: "xAI",
    baseUrl: "https://api.x.ai/v1",
    kind: "generic",
    model: "",
  },
];

const SUBSCRIPTION_PRESETS: readonly ProviderPreset[] = [
  {
    label: "ChatGPT subscription",
    baseUrl: "http://127.0.0.1:4732/pi/openai/v1",
    kind: "generic",
    model: "gpt-6.1-terra",
  },
  {
    label: "Grok subscription",
    baseUrl: "http://127.0.0.1:4732/pi/xai/v1",
    kind: "generic",
    model: "grok-4.6",
  },
];

const ROUTES: readonly { readonly proxied: boolean; readonly label: string }[] =
  [
    { proxied: false, label: "Directly" },
    { proxied: true, label: "Through this app's server" },
  ];

/**
 * Reusable provider connection fields for creating or editing a saved
 * connection. Rendered inside a parent `<fieldset>` so read-only mode disables
 * every control here.
 */
export function ProviderFields({
  form,
  extraModels,
  setModels,
  change,
}: {
  form: ProfileForm;
  extraModels: readonly ModelRow[];
  setModels: (models: ModelRow[]) => void;
  change: (patch: Partial<ProfileForm>) => void;
}) {
  const id = useId();
  const lastModel = useRef<HTMLInputElement>(null);
  const adding = useRef(false);
  useLayoutEffect(() => {
    if (adding.current) lastModel.current?.focus();
    adding.current = false;
  });
  const [showKey, setShowKey] = useState(false);
  // Tracks an explicit "Custom" selection for the current URL so choosing
  // Custom doesn't snap back to a matching preset.
  const [customForUrl, setCustomForUrl] = useState<string | null>(null);

  const presets: readonly ProviderPreset[] =
    globalThis.location?.origin === SUBSCRIPTION_ORIGIN
      ? [...BASE_PRESETS, ...SUBSCRIPTION_PRESETS]
      : BASE_PRESETS;

  const normalizedUrl = normalizeBaseUrl(form.baseUrl);
  const matchedPreset = presets.find(
    (preset) =>
      normalizeBaseUrl(preset.baseUrl) === normalizedUrl &&
      preset.kind === form.kind,
  );
  const presetValue =
    customForUrl === form.baseUrl
      ? CUSTOM_PRESET
      : (matchedPreset?.label ?? CUSTOM_PRESET);

  const keyVisible = showKey && !form.proxied;
  const needsKey = presetValue === "NanoGPT" && !form.proxied;

  const selectPreset = (value: string) => {
    if (value === CUSTOM_PRESET) {
      setCustomForUrl(form.baseUrl);
      return;
    }
    const preset = presets.find((entry) => entry.label === value);
    if (!preset) return;
    setCustomForUrl(null);
    const sameAddress =
      normalizeBaseUrl(form.baseUrl) === normalizeBaseUrl(preset.baseUrl);
    if (!sameAddress) setShowKey(false);
    change({
      name: preset.label,
      baseUrl: preset.baseUrl,
      kind: preset.kind,
      proxied: false,
      model: preset.model,
      ...(sameAddress ? {} : { apiKey: "" }),
    });
  };

  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-model-preset`}>Provider preset</label>
        <select
          id={`${id}-model-preset`}
          value={presetValue}
          onChange={(event) => selectPreset(event.target.value)}
        >
          <option value={CUSTOM_PRESET}>Custom</option>
          {presets.map((preset) => (
            <option key={preset.label} value={preset.label}>
              {preset.label}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor={`${id}-model-name`}>Name</label>
        <input
          id={`${id}-model-name`}
          type="text"
          value={form.name}
          onChange={(event) => change({ name: event.target.value })}
          autoComplete="off"
          placeholder="e.g. OpenRouter"
        />
      </div>

      <div className="field settings-wide">
        <label htmlFor={`${id}-model-base-url`}>Base URL</label>
        <input
          id={`${id}-model-base-url`}
          aria-describedby={`${id}-model-base-url-hint`}
          type="text"
          value={form.baseUrl}
          onChange={(event) => {
            setCustomForUrl(null);
            setShowKey(false);
            change({ baseUrl: event.target.value, apiKey: "" });
          }}
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          placeholder="http://localhost:8080/v1"
        />
        <span id={`${id}-model-base-url-hint`} className="field-hint">
          With the version path, such as /v1. A new address clears the key.
        </span>
      </div>

      <div className="field settings-wide">
        <label htmlFor={`${id}-model-api-key`}>API key</label>
        <div className="settings-key">
          <input
            id={`${id}-model-api-key`}
            aria-describedby={`${id}-model-api-key-hint`}
            type={keyVisible ? "text" : "password"}
            value={form.proxied ? "" : form.apiKey}
            onChange={(event) => change({ apiKey: event.target.value })}
            spellCheck={false}
            autoComplete="off"
            required={needsKey}
            placeholder={
              form.proxied
                ? "Held by the app's server"
                : needsKey
                  ? "Required"
                  : "None"
            }
            disabled={form.proxied}
          />
          <button
            type="button"
            disabled={form.proxied}
            className="icon-button"
            aria-label="Show the key"
            title={keyVisible ? "Hide the key" : "Show the key"}
            aria-pressed={keyVisible}
            aria-controls={`${id}-model-api-key`}
            onClick={() => setShowKey((shown) => !shown)}
          >
            {keyVisible ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <Eye size={16} aria-hidden="true" />
            )}
          </button>
        </div>
        <span id={`${id}-model-api-key-hint`} className="field-hint">
          {form.proxied
            ? "Kept on this app's server, not here."
            : needsKey
              ? "The preset fills in the server and model."
              : "Kept in this browser and sent only to this server. Never in backups."}
        </span>
      </div>

      <div className="field settings-wide">
        <div className="settings-heading">
          <label htmlFor={`${id}-model-id`}>Default model</label>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={() => {
              adding.current = true;
              setModels([
                ...extraModels,
                { key: crypto.randomUUID(), value: "" },
              ]);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add model
          </button>
        </div>
        <input
          id={`${id}-model-id`}
          value={form.model}
          placeholder="Server default"
          spellCheck={false}
          onChange={(e) => change({ model: e.target.value })}
        />
        {extraModels.map(({ value: model, key }, index) => (
          <div key={key} className="provider-model">
            <input
              ref={index === extraModels.length - 1 ? lastModel : null}
              aria-label={`Additional model ${index + 1}`}
              value={model}
              spellCheck={false}
              placeholder="Model ID"
              onChange={(e) =>
                setModels(
                  extraModels.map((item, i) =>
                    i === index ? { ...item, value: e.target.value } : item,
                  ),
                )
              }
            />
            <button
              type="button"
              className="button button-ghost button-small"
              disabled={!model.trim()}
              onClick={() => {
                change({ model });
                setModels(
                  extraModels.flatMap((item, i) =>
                    i !== index
                      ? [item]
                      : form.model.trim()
                        ? [{ ...item, value: form.model }]
                        : [],
                  ),
                );
              }}
            >
              Make default
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove model ${model || index + 1}`}
              onClick={() =>
                setModels(extraModels.filter((_, i) => i !== index))
              }
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        <span className="field-hint">
          The provider’s own model IDs. Roles on the default follow it.
        </span>
      </div>
      <details className="settings-wide settings-advanced">
        <summary>Advanced options</summary>
        <div className="settings-fields">
          <fieldset
            className="field"
            aria-describedby={`${id}-model-kind-hint`}
          >
            <legend>Server</legend>
            <div className="segmented">
              {BACKEND_KINDS.map(({ kind, label }) => (
                <label key={kind} data-checked={form.kind === kind}>
                  <input
                    type="radio"
                    name={`${id}-model-kind`}
                    value={kind}
                    checked={form.kind === kind}
                    onChange={() => change({ kind })}
                  />
                  {label}
                </label>
              ))}
            </div>
            <span id={`${id}-model-kind-hint`} className="field-hint">
              For the headers some providers want.
            </span>
          </fieldset>

          <fieldset
            className="field"
            aria-describedby={`${id}-model-route-hint`}
          >
            <legend>Send requests</legend>
            <div className="segmented">
              {ROUTES.map(({ proxied, label }) => (
                <label key={label} data-checked={form.proxied === proxied}>
                  <input
                    type="radio"
                    name={`${id}-model-route`}
                    value={proxied ? "proxied" : "direct"}
                    checked={form.proxied === proxied}
                    onChange={() => {
                      if (proxied) setShowKey(false);
                      change({ proxied });
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
            <span id={`${id}-model-route-hint`} className="field-hint">
              {form.proxied
                ? "The app's server adds the key, for the addresses it allows."
                : "From this browser, with the key above."}
            </span>
          </fieldset>
        </div>
      </details>
    </>
  );
}
