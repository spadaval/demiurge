import { Plus, X } from "lucide-react";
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
      <div className="settings-field">
        <label className="settings-label" htmlFor={`${id}-model-preset`}>
          Provider preset
        </label>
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

      <div className="settings-field">
        <label className="settings-label" htmlFor={`${id}-model-name`}>
          Name
        </label>
        <input
          id={`${id}-model-name`}
          type="text"
          value={form.name}
          onChange={(event) => change({ name: event.target.value })}
          autoComplete="off"
          placeholder="e.g. OpenRouter"
        />
      </div>

      <div className="settings-field settings-wide">
        <label className="settings-label" htmlFor={`${id}-model-base-url`}>
          Base URL
        </label>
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
        <span id={`${id}-model-base-url-hint`} className="settings-hint">
          Include the version path, such as /v1. Changing it clears the key.
        </span>
      </div>

      <div className="settings-field settings-wide">
        <label className="settings-label" htmlFor={`${id}-model-api-key`}>
          API key
        </label>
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
            className="settings-reveal"
            aria-pressed={keyVisible}
            aria-controls={`${id}-model-api-key`}
            onClick={() => setShowKey((shown) => !shown)}
          >
            {keyVisible ? "Hide" : "Show"}
          </button>
        </div>
        <span id={`${id}-model-api-key-hint`} className="settings-hint">
          {form.proxied
            ? "Held by this app's server; none is stored here."
            : needsKey
              ? "Enter your NanoGPT key. The preset supplies the server and model."
              : "Sent only to this server. Local servers usually need none."}
        </span>
      </div>

      <div className="settings-field settings-wide">
        <div className="settings-heading">
          <label className="settings-label" htmlFor={`${id}-model-id`}>
            Default model
          </label>
          <button
            type="button"
            className="button"
            onClick={() => {
              adding.current = true;
              setModels([
                ...extraModels,
                { key: crypto.randomUUID(), value: "" },
              ]);
            }}
          >
            <Plus size={15} aria-hidden="true" />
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
              className="text-action"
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
              className="dialog-close"
              aria-label={`Remove model ${model || index + 1}`}
              onClick={() =>
                setModels(extraModels.filter((_, i) => i !== index))
              }
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <span className="settings-hint">
          Use the provider’s model IDs. Roles using the default follow it when
          it changes.
        </span>
      </div>
      <details className="settings-disclosure settings-wide">
        <summary className="settings-disclosure-toggle">
          Advanced options
        </summary>
        <div className="settings-fields">
          <fieldset
            className="settings-field settings-kind"
            aria-describedby={`${id}-model-kind-hint`}
          >
            <legend className="settings-label">Server</legend>
            <div className="settings-switch">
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
            <span id={`${id}-model-kind-hint`} className="settings-hint">
              Selects small provider-specific headers.
            </span>
          </fieldset>

          <fieldset
            className="settings-field settings-kind"
            aria-describedby={`${id}-model-route-hint`}
          >
            <legend className="settings-label">Send requests</legend>
            <div className="settings-switch">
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
            <span id={`${id}-model-route-hint`} className="settings-hint">
              {form.proxied
                ? "Forwarded by this app's server, which adds the key for allowed HTTPS URLs."
                : "Sent directly from this browser with the API key above."}
            </span>
          </fieldset>
        </div>
      </details>
    </>
  );
}
