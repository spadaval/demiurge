import { ClipboardCheck, Feather, Lightbulb } from "lucide-react";
import {
  cloneElement,
  type ReactElement,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import {
  BACKEND_KINDS,
  formOf,
  type ModelRole,
  type ProfileForm,
  profileFromForm,
} from "~/generate/profile";
import { describeConnection } from "~/llm/connection";
import { useServices, useStore } from "./hooks";

/**
 * Settings' Models & Samplers: the world's model, where generations go and
 * with what sampler. Stored in this browser for this world
 * (`generate/profile.ts`); the key is shown masked and never leaves this
 * page except as the request's credentials. Test connection sends the
 * profile as the form shows it, unsaved edits included.
 */
export function ModelSettings({ labelledBy }: { labelledBy: string }) {
  const [role, choose] = useState<ModelRole>("prose");
  return (
    <>
      <fieldset
        className="settings-switch model-jobs"
        aria-label="Model assignments"
      >
        {(["prose", "agent", "ideas"] as const).map((value) => (
          <label key={value} data-checked={value === role}>
            <input
              type="radio"
              checked={value === role}
              onChange={() => choose(value)}
            />
            {value === "prose" ? (
              <Feather size={15} />
            ) : value === "agent" ? (
              <ClipboardCheck size={15} />
            ) : (
              <Lightbulb size={15} />
            )}
            {
              { prose: "Writing", agent: "Agent & Talk", ideas: "Brainstorm" }[
                value
              ]
            }
          </label>
        ))}
      </fieldset>
      <RoleForm key={role} role={role} labelledBy={labelledBy} />
    </>
  );
}

function RoleForm({
  role,
  labelledBy,
}: {
  role: ModelRole;
  labelledBy: string;
}) {
  const { generation, workspace, models } = useServices();
  const store = role === "prose" ? generation.profile : models[role];
  const primary = useStore(generation.profile);
  const saved = useStore(store);
  // Only the fields edited here: the rest follow the saved profile, so a
  // save elsewhere (this sheet open in another pane) shows here, and saving
  // here keeps it rather than writing back what this form last saw.
  const [edits, setEdits] = useState<Partial<ProfileForm>>({});
  const form: ProfileForm = { ...formOf(saved), ...edits };
  // Each mounted sheet's own IDs, so its labels and hints point within it.
  const id = useId();
  const [showKey, setShowKey] = useState(false);
  const [outcome, setOutcome] = useState<
    { kind: "saved" } | { kind: "problem"; text: string } | null
  >(null);
  const [test, setTest] = useState<
    { kind: "testing" } | { kind: "done"; ok: boolean; text: string } | null
  >(null);
  // Counts tests and edits, so a test's answer shows only for the form it
  // tested.
  const tests = useRef(0);
  const set = (change: Partial<ProfileForm>) => {
    setEdits((current) => ({ ...current, ...change }));
    setOutcome(null);
    tests.current += 1;
    setTest(null);
  };
  const readOnly = workspace.readOnly;

  const testConnection = async () => {
    const profile = profileFromForm(form, saved);
    if (profile.isErr()) {
      setTest({ kind: "done", ok: false, text: profile.error });
      return;
    }
    const run = ++tests.current;
    setTest({ kind: "testing" });
    const result = await generation.testConnection(profile.value);
    if (run !== tests.current) return;
    setTest({
      kind: "done",
      ok: result.kind === "ok",
      text: describeConnection(result, profile.value),
    });
  };

  return (
    <form
      className="settings"
      aria-labelledby={labelledBy}
      onSubmit={(event) => {
        event.preventDefault();
        const profile = profileFromForm(form, saved);
        if (profile.isErr()) {
          setOutcome({ kind: "problem", text: profile.error });
          return;
        }
        const stored = store.save(profile.value);
        setOutcome(
          stored.isOk()
            ? { kind: "saved" }
            : { kind: "problem", text: stored.error },
        );
        if (stored.isOk()) setEdits({});
      }}
    >
      <p className="settings-lede">
        {role === "prose"
          ? "Continue, draft and revise with this model."
          : role === "agent"
            ? "For Talk and Pi’s editorial checks. Choose a chat model with tool calling."
            : "For variations, names, ideas and worldbuilding."}
        {role !== "prose" &&
          !saved &&
          (primary
            ? " Currently using the writing model. Save here to override it."
            : " Defaults to the writing model.")}{" "}
        Settings and keys stay in this browser for this world. Requests record
        the server, model and prompt, never the API key.
      </p>

      <fieldset className="settings-fields" disabled={readOnly}>
        <div className="model-examples">
          <span className="settings-label">Provider presets</span>
          {(
            [
              ["Local", "http://localhost:8080/v1", "llamacpp", ""],
              [
                "Featherless",
                "https://api.featherless.ai/v1",
                "generic",
                role === "agent" ? "" : "TheDrummer/Artemis-31B-v1.2",
              ],
              ["OpenRouter", "https://openrouter.ai/api/v1", "openrouter", ""],
              ["OpenAI", "https://api.openai.com/v1", "generic", ""],
              ["xAI", "https://api.x.ai/v1", "generic", ""],
              ...(globalThis.location?.origin === "http://127.0.0.1:4732"
                ? ([
                    [
                      "ChatGPT subscription",
                      "http://127.0.0.1:4732/pi/openai/v1",
                      "generic",
                      "gpt-6.1-terra",
                    ],
                    [
                      "Grok subscription",
                      "http://127.0.0.1:4732/pi/xai/v1",
                      "generic",
                      "grok-4.6",
                    ],
                  ] as const)
                : []),
            ] as const
          ).map(([label, baseUrl, kind, model]) => (
            <button
              key={label}
              type="button"
              className="button"
              onClick={() =>
                set({
                  name: label,
                  sampler: label.endsWith("subscription")
                    ? JSON.stringify({ max_tokens: 1024 }, null, 2)
                    : form.sampler,
                  baseUrl,
                  kind,
                  model,
                  apiKey: "",
                  proxied: false,
                  layout: "chat",
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
        <small>
          OpenAI and xAI use API keys here. For subscription sign-in, run{" "}
          <code>bun run subscriptions openai xai</code> in the built app
          directory and open the local address it prints.
        </small>
        <Field
          id={`${id}-model-name`}
          label="Name"
          hint="What you call it here. Renaming it, or moving it to another server, still lets earlier AI text be regenerated: its request is sent to the server set here."
        >
          <input
            value={form.name}
            onChange={(event) => set({ name: event.target.value })}
            autoComplete="off"
          />
        </Field>

        <fieldset className="settings-field settings-kind">
          <legend className="settings-label">Server</legend>
          <div className="settings-switch">
            {BACKEND_KINDS.map(({ kind, label }) => (
              <label key={kind} data-checked={form.kind === kind}>
                <input
                  type="radio"
                  name="kind"
                  value={kind}
                  checked={form.kind === kind}
                  onChange={() => set({ kind })}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <Field
          id={`${id}-model-base-url`}
          label="Base URL"
          hint="Including the version, as in http://localhost:8080/v1 or https://openrouter.ai/api/v1."
        >
          <input
            value={form.baseUrl}
            onChange={(event) =>
              set({ baseUrl: event.target.value, apiKey: "" })
            }
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
          />
        </Field>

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
                  name="route"
                  checked={form.proxied === proxied}
                  onChange={() => set({ proxied })}
                />
                {label}
              </label>
            ))}
          </div>
          <span id={`${id}-model-route-hint`} className="settings-hint">
            {form.proxied
              ? "Through the server this app is hosted on, which must list this base URL and holds its key. Use it from a phone, or for a server that refuses requests from the browser."
              : "From this browser straight to the server, with the key below."}
          </span>
        </fieldset>

        <div className="settings-field">
          <label className="settings-label" htmlFor={`${id}-model-api-key`}>
            API key
          </label>
          <div className="settings-key">
            <input
              id={`${id}-model-api-key`}
              aria-describedby={`${id}-model-api-key-hint`}
              type={showKey ? "text" : "password"}
              value={form.proxied ? "" : form.apiKey}
              onChange={(event) => set({ apiKey: event.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder={form.proxied ? "Held by the app's server" : "None"}
              disabled={form.proxied}
            />
            <button
              type="button"
              disabled={form.proxied}
              className="settings-reveal"
              aria-pressed={showKey}
              onClick={() => setShowKey((shown) => !shown)}
            >
              {showKey ? "Hide" : "Show"}
            </button>
          </div>
          <span id={`${id}-model-api-key-hint`} className="settings-hint">
            {form.proxied
              ? "The app's server adds its own key, so none is kept in this browser."
              : "Sent only to this server, with each request. A local llama.cpp server usually needs none."}
          </span>
        </div>

        <Field
          id={`${id}-model-id`}
          label="Model"
          hint="The model ID the server knows, such as meta-llama/llama-3.3-70b-instruct. Leave it empty for the model llama.cpp has loaded."
        >
          <input
            value={form.model}
            onChange={(event) => set({ model: event.target.value })}
            spellCheck={false}
            autoComplete="off"
            placeholder="The server's default"
          />
        </Field>

        {role !== "agent" && (
          <fieldset className="settings-field settings-kind">
            <legend className="settings-label">Prompt format</legend>
            <div className="settings-switch">
              {(["chat", "completion"] as const).map((layout) => (
                <label key={layout} data-checked={form.layout === layout}>
                  <input
                    type="radio"
                    checked={form.layout === layout}
                    onChange={() => set({ layout })}
                  />
                  {layout === "chat" ? "Chat" : "Raw completion"}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Field
          id={`${id}-model-limit`}
          label="Context window"
          hint="Tokens, including the reply. Estimates use two UTF-8 bytes per token. Leave blank for the standard budget."
        >
          <input
            inputMode="numeric"
            value={form.contextTokens}
            placeholder="Server default"
            onChange={(event) => set({ contextTokens: event.target.value })}
          />
        </Field>
        {role !== "agent" && (
          <Field
            id={`${id}-model-guidance`}
            label="Writing guidance"
            hint="Recurring direction for this profile. You can still edit each request."
          >
            <textarea
              rows={3}
              value={form.guidance}
              onChange={(event) => set({ guidance: event.target.value })}
            />
          </Field>
        )}
        <Field
          id={`${id}-model-sampler`}
          label="Sampler"
          hint="A JSON object sent with every request, such as temperature, top_p, min_p or max_tokens. You can still change it per request before sending."
        >
          <textarea
            className="settings-code"
            value={form.sampler}
            onChange={(event) => set({ sampler: event.target.value })}
            spellCheck={false}
            rows={Math.min(14, form.sampler.split("\n").length + 1)}
          />
        </Field>
      </fieldset>

      <div className="settings-actions">
        <button
          type="submit"
          className="button button-primary"
          disabled={readOnly}
        >
          Save
        </button>
        <button
          type="button"
          className="button"
          disabled={test?.kind === "testing"}
          onClick={() => void testConnection()}
        >
          Test connection
        </button>
        {saved && role !== "prose" && (
          <button
            type="button"
            className="button"
            disabled={readOnly}
            onClick={() => {
              const result = store.clear();
              if (result.isErr())
                setOutcome({ kind: "problem", text: result.error });
              else {
                setEdits({});
                setTest(null);
                setOutcome(null);
              }
            }}
          >
            Use writing model
          </button>
        )}
        {outcome?.kind === "saved" && (
          <output className="settings-outcome">Saved for this world.</output>
        )}
        {outcome?.kind === "problem" && (
          <p className="settings-outcome settings-problem" role="alert">
            {outcome.text}
          </p>
        )}
        {readOnly && (
          <p className="settings-outcome">
            This tab is read-only because Demiurge is open in another tab.
          </p>
        )}
      </div>
      {test?.kind === "testing" && (
        <output className="settings-outcome settings-test">
          Testing the connection…
        </output>
      )}
      {test?.kind === "done" &&
        (test.ok ? (
          <output className="settings-outcome settings-test">
            {test.text}
          </output>
        ) : (
          <p
            className="settings-outcome settings-problem settings-test"
            role="alert"
          >
            {test.text}
          </p>
        ))}
    </form>
  );
}

const ROUTES: readonly { proxied: boolean; label: string }[] = [
  { proxied: false, label: "Directly" },
  { proxied: true, label: "Through this app's server" },
];

/** A labelled field with its hint, linked for assistive technology. */
function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint: ReactNode;
  children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  return (
    <div className="settings-field">
      <label className="settings-label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, { id, "aria-describedby": `${id}-hint` })}
      <span id={`${id}-hint`} className="settings-hint">
        {hint}
      </span>
    </div>
  );
}
