import { Check, Plus } from "lucide-react";
import type { Result } from "neverthrow";
import { useId, useRef, useState } from "react";
import { isMaxSteps } from "~/agent/defaults";
import { DEFAULT_MAX_STEPS } from "~/agent/runner";
import {
  formOf,
  labelOf,
  type ModelRole,
  type ProfileForm,
  profileFromForm,
} from "~/generate/profile";
import {
  assignment,
  connection,
  initialModel,
  type Provider,
  ROLES,
  resolveProfile,
  selectModel,
  updateProvider,
} from "~/generate/providers";
import { describeConnection } from "~/llm/connection";
import type { BackendProfile } from "~/llm/types";
import { useReloadGuard } from "~/workspace/reload-guard";
import { useServices, useStore } from "./hooks";
import { ProviderFields } from "./provider-fields";
import {
  hasSamplerDraft,
  type SamplerDraft,
  SamplerFields,
  samplerText,
} from "./sampler-fields";

const labels = { prose: "Writing", agent: "Agent & Talk", ideas: "Brainstorm" };
const descriptions = {
  prose: "Draft, continue and revise passages.",
  agent: "Use a chat model with tool support for Talk and bookkeeping.",
  ideas: "Suggest names, explore variations and develop your world.",
};

type Feedback = { problem?: boolean; text: string };
function useFeedback() {
  const { generation } = useServices();
  const [message, setMessage] = useState<Feedback | null>(null);
  const [testing, setTesting] = useState(false);
  const run = useRef(0);
  const report = (text?: string, problem = false) => {
    run.current++;
    setTesting(false);
    setMessage(text ? { text, problem } : null);
  };
  async function test(profile: Result<BackendProfile, string>) {
    if (profile.isErr()) return report(profile.error, true);
    report();
    const id = run.current;
    setTesting(true);
    const result = await generation.testConnection(profile.value);
    if (id === run.current)
      report(describeConnection(result, profile.value), result.kind !== "ok");
  }
  return { message, testing, report, test };
}

function Actions({
  feedback,
  test,
  extra,
}: {
  feedback: ReturnType<typeof useFeedback>;
  test?: () => void;
  extra?: React.ReactNode;
}) {
  const { workspace } = useServices();
  const { message, testing } = feedback;
  return (
    <div className="settings-actions">
      <button
        type="submit"
        className="button button-primary"
        disabled={workspace.readOnly}
      >
        Save
      </button>
      {test && (
        <button
          type="button"
          className="button"
          onClick={test}
          disabled={testing}
        >
          Test connection
        </button>
      )}
      {extra}
      {workspace.readOnly && (
        <p className="settings-outcome">
          This tab is read-only because Demiurge is open in another tab.
        </p>
      )}
      {testing ? (
        <output className="settings-outcome settings-test">
          Testing the connection…
        </output>
      ) : (
        message &&
        (message.problem ? (
          <p
            role="alert"
            className="settings-outcome settings-problem settings-test"
          >
            {message.text}
          </p>
        ) : (
          <output className="settings-outcome settings-test">
            {message.text}
          </output>
        ))
      )}
    </div>
  );
}

export function ProviderSettings({ visible }: { visible: boolean }) {
  const { models, workspace } = useServices();
  const catalog = useStore(models.providers);
  const [selection, select] = useState<string | null>(null);
  const feedback = useFeedback();
  const chosen =
    selection === ""
      ? undefined
      : (catalog.providers.find((p) => p.name === selection) ??
        catalog.providers[0]);
  function pick(id: string) {
    feedback.report();
    select(id);
  }
  return (
    <>
      <div className="settings-heading">
        <div>
          <h2>Providers</h2>
          <p>Save a connection once, then choose which roles can use it.</p>
        </div>
        {catalog.providers.length > 0 && (
          <button
            type="button"
            className="button"
            disabled={!chosen || workspace.readOnly}
            onClick={() => pick("")}
          >
            <Plus size={16} />
            Add provider
          </button>
        )}
      </div>
      {catalog.providers.length > 0 && (
        <nav className="provider-list" aria-label="Saved providers">
          <div className="provider-columns" aria-hidden="true">
            <span>Connection</span>
            {ROLES.map((r) => (
              <span key={r}>{labels[r]}</span>
            ))}
          </div>
          {catalog.providers.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-pressed={p === chosen}
              onClick={() => pick(p.name)}
            >
              <strong>
                {labelOf(p)}
                <small>{p.model ?? "Server default"}</small>
              </strong>
              {ROLES.map((r) => {
                const index = catalog.roles[r].models.findIndex(
                  (m) => m.provider === p.name,
                );
                return (
                  <span
                    key={r}
                    className="provider-status"
                    data-active={index === 0}
                  >
                    <span className="provider-role-name">{labels[r]} </span>
                    {index === 0 ? (
                      <>
                        <Check size={14} aria-hidden="true" />
                        Active
                      </>
                    ) : index > 0 ? (
                      "Available"
                    ) : (
                      "Unassigned"
                    )}
                  </span>
                );
              })}
            </button>
          ))}
        </nav>
      )}
      {/* Keep drafts when switching providers. Only the selected editor mounts its fields. */}
      {[...catalog.providers, undefined].map((provider) => (
        <ProviderEditor
          key={provider?.name ?? "new"}
          provider={provider}
          selected={provider === chosen}
          visible={visible}
          feedback={feedback}
          onCreate={select}
          onDelete={() =>
            pick(catalog.providers.find((p) => p !== provider)?.name ?? "")
          }
        />
      ))}
    </>
  );
}

function ProviderEditor({
  provider,
  visible,
  selected,
  feedback,
  onCreate,
  onDelete,
}: {
  provider: Provider | undefined;
  visible: boolean;
  selected: boolean;
  feedback: ReturnType<typeof useFeedback>;
  onCreate: (id: string) => void;
  onDelete: () => void;
}) {
  const { models, workspace } = useServices();
  const catalog = useStore(models.providers);
  const id = useId();
  const [draft, setDraft] = useState<
    Partial<ProfileForm> & { keyFor?: string }
  >({});
  const [roles, setRoles] = useState<Partial<Record<ModelRole, boolean>>>({});
  const [confirm, setConfirm] = useState(false);
  const existing = provider ? { ...provider, sampler: {} } : null;
  const base = formOf(existing);
  const form = { ...base, ...draft };
  // A different pane can change the saved destination under a draft key.
  if (draft.keyFor !== undefined && draft.keyFor !== form.baseUrl)
    form.apiKey = form.baseUrl === base.baseUrl ? base.apiKey : "";
  const assigned = (role: ModelRole) =>
    provider
      ? catalog.roles[role].models.some((m) => m.provider === provider.name)
      : !catalog.providers.length;
  const enabled = ROLES.filter((r) => {
    const options = catalog.roles[r].models;
    if (
      provider &&
      options[0]?.provider === provider.name &&
      options.length > 1
    )
      return true;
    return roles[r] ?? assigned(r);
  });
  const hasUnsaved =
    !workspace.readOnly &&
    (form.name !== base.name ||
      form.kind !== base.kind ||
      form.baseUrl !== base.baseUrl ||
      form.apiKey !== base.apiKey ||
      form.model !== base.model ||
      form.proxied !== base.proxied ||
      ROLES.some((r) => enabled.includes(r) !== assigned(r)));
  useReloadGuard(
    hasUnsaved
      ? "Save or discard your unsaved Settings changes before reloading this tab."
      : null,
  );
  if (!selected) return null;
  const change = (patch: Partial<ProfileForm>) => {
    setDraft((d) => ({
      ...d,
      ...patch,
      ...(patch.apiKey !== undefined || patch.baseUrl !== undefined
        ? {
            keyFor: patch.baseUrl ?? form.baseUrl,
            apiKey: patch.apiKey ?? form.apiKey,
          }
        : {}),
    }));
    reset();
  };
  function reset() {
    feedback.report();
    setConfirm(false);
  }
  function save() {
    const result = profileFromForm(form, existing);
    if (result.isErr()) return feedback.report(result.error, true);
    const next = connection(result.value);
    if (
      catalog.providers.some(
        (p) =>
          p.name !== next.name &&
          labelOf(p).toLowerCase() === labelOf(next).toLowerCase() &&
          labelOf(p) !== provider?.label,
      )
    )
      return feedback.report(
        "Choose a different name to distinguish these providers.",
        true,
      );
    const stored = models.providers.save(
      updateProvider(catalog, next, enabled),
    );
    if (stored.isErr()) return feedback.report(stored.error, true);
    setDraft({});
    setRoles({});
    feedback.report("Saved for this world.");
    setConfirm(false);
    if (!provider) onCreate(next.name);
  }
  const inUse = ROLES.some(assigned);
  function remove() {
    if (!provider || inUse) return;
    if (!confirm) return setConfirm(true);
    const result = models.providers.save({
      ...catalog,
      providers: catalog.providers.filter((p) => p !== provider),
    });
    if (result.isErr()) return feedback.report(result.error, true);
    onDelete();
  }
  return (
    <form
      className="settings"
      aria-label={provider ? "Edit provider" : "Add provider"}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <fieldset disabled={workspace.readOnly} className="settings-columns">
        <div>
          <h3>{provider ? "Connection" : "New connection"}</h3>
          <div className="settings-fields">
            <ProviderFields key={String(visible)} form={form} change={change} />
          </div>
        </div>
        <div>
          <h3>Model &amp; roles</h3>
          <div className="settings-field">
            <label className="settings-label" htmlFor={`${id}-model-id`}>
              Default model
            </label>
            <input
              id={`${id}-model-id`}
              value={form.model}
              placeholder="Server default"
              spellCheck={false}
              onChange={(e) => change({ model: e.target.value })}
            />
            <span className="settings-hint">
              Use the provider’s model ID. Each role can choose a different
              model.
            </span>
          </div>
          <fieldset className="provider-roles">
            <legend className="settings-label">Available to</legend>
            {ROLES.map((r) => {
              const options = catalog.roles[r].models;
              const active = options[0];
              const current = active
                ? catalog.providers.find((p) => p.name === active.provider)
                : undefined;
              const activeHere = !!provider && current === provider;
              const replacing = activeHere && options.length > 1;
              return (
                <label key={r}>
                  <input
                    type="checkbox"
                    checked={enabled.includes(r)}
                    disabled={replacing}
                    onChange={(e) => {
                      setRoles({ ...roles, [r]: e.target.checked });
                      reset();
                    }}
                  />
                  <span>{labels[r]}</span>
                  <small>
                    {replacing
                      ? "Switch active provider in this role first"
                      : current && !activeHere
                        ? `Using ${labelOf(current)}`
                        : enabled.includes(r)
                          ? activeHere
                            ? "Active"
                            : "Use on save"
                          : activeHere
                            ? "Disconnect on save"
                            : "Unassigned"}
                  </small>
                </label>
              );
            })}
          </fieldset>
          <p className="settings-hint">
            Direct API keys stay in this browser for this world. Backups and
            saved requests exclude them.
          </p>
        </div>
      </fieldset>
      <Actions
        feedback={feedback}
        test={() => {
          reset();
          void feedback.test(profileFromForm(form, existing));
        }}
        extra={
          provider &&
          !inUse && (
            <button
              type="button"
              className="text-action"
              disabled={workspace.readOnly}
              onClick={remove}
            >
              {confirm ? "Confirm removal" : "Remove provider"}
            </button>
          )
        }
      />
    </form>
  );
}

type ModelDraft = Partial<
  Pick<ProfileForm, "model" | "layout" | "contextTokens">
> &
  SamplerDraft;
export function RoleSettings({
  role,
  openProviders,
}: {
  role: ModelRole;
  openProviders: () => void;
}) {
  const { models, talk, workspace } = useServices();
  const catalog = useStore(models.providers);
  const settings = catalog.roles[role];
  const id = useId();
  const agent = role === "agent";
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ModelDraft>>({});
  const [instructions, setInstructions] = useState<string>();
  const [limit, setLimit] = useState<string>();
  const [resetOverrides, setResetOverrides] = useState(false);
  const feedback = useFeedback();
  const active = settings.models[0]?.provider;
  const provider =
    catalog.providers.find((p) => p.name === selected) ??
    catalog.providers.find((p) => p.name === active);
  const option = provider
    ? (settings.models.find((m) => m.provider === provider.name) ??
      initialModel(provider.name, role))
    : undefined;
  const profile = provider ? resolveProfile(catalog, role, option) : null;
  const draft = provider ? (drafts[provider.name] ?? {}) : {};
  const base = formOf(profile);
  const form = { ...base, model: option?.model ?? "", ...draft };
  const defaults = agent ? talk.defaults.get(settings.name, "plan") : null;
  const prompt = instructions ?? defaults?.systemPrompt ?? settings.guidance;
  const steps = limit ?? String(defaults?.maxSteps ?? DEFAULT_MAX_STEPS);
  const hasModelDraft = Object.entries(drafts).some(([name, modelDraft]) => {
    const item = catalog.providers.find((p) => p.name === name);
    if (!item) return false;
    const itemOption =
      settings.models.find((m) => m.provider === item.name) ??
      initialModel(item.name, role);
    const itemBase = formOf(resolveProfile(catalog, role, itemOption));
    const baseModel = itemOption.model ?? "";
    return (
      (modelDraft.model !== undefined && modelDraft.model !== baseModel) ||
      (modelDraft.layout !== undefined &&
        modelDraft.layout !== itemBase.layout) ||
      (modelDraft.contextTokens !== undefined &&
        modelDraft.contextTokens !== itemBase.contextTokens) ||
      hasSamplerDraft(itemBase.sampler, modelDraft)
    );
  });
  const hasUnsaved =
    !workspace.readOnly &&
    (hasModelDraft ||
      (selected !== null && provider?.name !== active) ||
      (instructions !== undefined &&
        instructions !== (defaults?.systemPrompt ?? settings.guidance)) ||
      (agent &&
        limit !== undefined &&
        limit !== String(defaults?.maxSteps ?? DEFAULT_MAX_STEPS)) ||
      resetOverrides);
  useReloadGuard(
    hasUnsaved
      ? "Save or discard your unsaved Settings changes before reloading this tab."
      : null,
  );
  function change(patch: ModelDraft) {
    if (provider)
      setDrafts({ ...drafts, [provider.name]: { ...draft, ...patch } });
    feedback.report();
  }
  function validate() {
    return samplerText(base.sampler, draft).andThen((sampler) =>
      profileFromForm(
        { ...form, model: form.model.trim() || provider?.model || "", sampler },
        profile,
      ),
    );
  }
  function save() {
    if (agent && !isMaxSteps(Number(steps)))
      return feedback.report(
        "The step limit must be a whole number from 1 to 100.",
        true,
      );
    let next = catalog;
    if (provider) {
      const result = validate();
      if (result.isErr()) return feedback.report(result.error, true);
      const model = assignment(provider.name, result.value);
      if (!form.model.trim()) delete model.model;
      next = selectModel(catalog, role, model, agent ? "" : prompt);
    } else if (!agent) {
      next = {
        ...catalog,
        roles: { ...catalog.roles, [role]: { ...settings, guidance: prompt } },
      };
    }
    const saved = models.providers.save(next);
    if (saved.isErr()) return feedback.report(saved.error, true);
    if (
      agent &&
      (instructions !== undefined || limit !== undefined || resetOverrides)
    ) {
      const stored = talk.defaults.save(settings.name, "plan", {
        ...(resetOverrides ? { model: null, sampler: {} } : {}),
        ...(instructions !== undefined ? { systemPrompt: prompt } : {}),
        ...(limit !== undefined ? { maxSteps: Number(steps) } : {}),
      });
      if (stored.isErr())
        return feedback.report(`Model saved. ${stored.error}`, true);
    }
    setSelected(null);
    if (provider) setDrafts({ ...drafts, [provider.name]: {} });
    setInstructions(undefined);
    setResetOverrides(false);
    setLimit(undefined);
    feedback.report("Saved for this world.");
  }
  return (
    <form
      className="settings"
      aria-label={labels[role]}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="settings-heading">
        <div>
          <h2>{labels[role]}</h2>
          <p>{descriptions[role]}</p>
        </div>
        <button type="button" className="button" onClick={openProviders}>
          {catalog.providers.length ? "Manage providers" : "Set up a provider"}
        </button>
      </div>
      <fieldset className="settings-columns" disabled={workspace.readOnly}>
        <div>
          <h3>Model</h3>
          <div className="settings-fields">
            {catalog.providers.length > 0 ? (
              <div className="settings-field settings-wide">
                <label className="settings-label" htmlFor={`${id}-provider`}>
                  Provider
                </label>
                <select
                  id={`${id}-provider`}
                  value={provider?.name ?? ""}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    feedback.report();
                  }}
                >
                  {!active && <option value="">Choose a provider</option>}
                  {catalog.providers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {labelOf(p)}
                      {active === p.name
                        ? " · Active"
                        : settings.models.some((m) => m.provider === p.name)
                          ? " · Assigned"
                          : " · Add to role"}
                    </option>
                  ))}
                </select>
                {provider && provider.name !== active && (
                  <span className="settings-hint">
                    Save to use {labelOf(provider)} for {labels[role]}. Other
                    assignments stay available.
                  </span>
                )}
              </div>
            ) : (
              <p className="settings-lede settings-wide">
                No providers yet. Save a connection to use a model here.
              </p>
            )}
            {provider && (
              <>
                <div className="settings-field settings-wide">
                  <label className="settings-label" htmlFor={`${id}-override`}>
                    Model override
                  </label>
                  <input
                    id={`${id}-override`}
                    value={form.model}
                    placeholder={provider.model ?? "Server default"}
                    spellCheck={false}
                    onChange={(e) => change({ model: e.target.value })}
                  />
                  <span className="settings-hint">
                    Leave blank to follow the provider’s default model.
                  </span>
                </div>
                <SamplerFields
                  base={base.sampler}
                  draft={draft}
                  change={change}
                />
                <div className="settings-field">
                  <label className="settings-label" htmlFor={`${id}-window`}>
                    Context window
                  </label>
                  <input
                    id={`${id}-window`}
                    inputMode="numeric"
                    value={form.contextTokens}
                    onChange={(e) => change({ contextTokens: e.target.value })}
                    placeholder="Standard budget"
                  />
                  <span className="settings-hint">
                    Tokens, including the reply.
                  </span>
                </div>
                {!agent && (
                  <div className="settings-field">
                    <label className="settings-label" htmlFor={`${id}-format`}>
                      Prompt format
                    </label>
                    <select
                      id={`${id}-format`}
                      value={form.layout}
                      onChange={(e) =>
                        change({
                          layout:
                            e.target.value === "completion"
                              ? "completion"
                              : "chat",
                        })
                      }
                    >
                      <option value="chat">Chat</option>
                      <option value="completion">Raw completion</option>
                    </select>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div>
          <h3>{agent ? "New Talk sessions" : "Instructions"}</h3>
          <div className="settings-field">
            <label className="settings-label" htmlFor={`${id}-prompt`}>
              {agent ? "System prompt" : "Writing guidance"}
            </label>
            <textarea
              id={`${id}-prompt`}
              value={prompt}
              rows={agent ? 11 : 8}
              onChange={(e) => {
                setInstructions(e.target.value);
                feedback.report();
              }}
              placeholder={
                role === "ideas"
                  ? "What kinds of ideas should the model suggest?"
                  : "Style, point of view, tone…"
              }
            />
            <span className="settings-hint">
              {agent
                ? "Talk adds the topic after this prompt. Existing sessions keep their instructions."
                : "Applies across providers for this role. You can still edit individual requests."}
            </span>
          </div>
          {agent && (
            <div className="settings-field settings-limit">
              <label className="settings-label" htmlFor={`${id}-steps`}>
                Step limit
              </label>
              <input
                id={`${id}-steps`}
                type="number"
                min="1"
                max="100"
                value={steps}
                onChange={(e) => {
                  setLimit(e.target.value);
                  feedback.report();
                }}
              />
              <span className="settings-hint">
                Maximum model calls per turn, from 1 to 100.
              </span>
            </div>
          )}
          {defaults &&
            (defaults.model ||
              Object.keys(defaults.sampler ?? {}).length > 0) && (
              <p className="settings-hint">
                Talk has profile defaults from the request editor.{" "}
                {defaults.model && `New sessions use ${defaults.model}. `}
                {Object.keys(defaults.sampler ?? {}).length > 0 &&
                  "Saved sampling values take precedence."}{" "}
                <button
                  className="text-action"
                  type="button"
                  onClick={() => {
                    setResetOverrides(!resetOverrides);
                    feedback.report();
                  }}
                >
                  {resetOverrides
                    ? "Clear on save · Undo"
                    : "Clear Talk overrides"}
                </button>
              </p>
            )}
        </div>
      </fieldset>
      <Actions
        feedback={feedback}
        {...(provider ? { test: () => void feedback.test(validate()) } : {})}
      />
    </form>
  );
}
