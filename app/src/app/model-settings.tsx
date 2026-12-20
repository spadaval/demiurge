import {
  Cable,
  ChevronDown,
  Feather,
  Lightbulb,
  MessagesSquare,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import type { Result } from "neverthrow";
import { useId, useLayoutEffect, useRef, useState } from "react";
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
  activeModel,
  assignment,
  connection,
  initialModel,
  modelIds,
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
import { ModelPicker } from "./model-picker";
import { type ModelRow, ProviderFields } from "./provider-fields";
import {
  hasSamplerDraft,
  type SamplerDraft,
  SamplerFields,
  samplerText,
} from "./sampler-fields";

const labels = { prose: "Writing", agent: "Agent & Talk", ideas: "Brainstorm" };
const descriptions = {
  prose: "Draft, continue and revise passages.",
  agent: "Discuss the story and check the bible with a tool-capable model.",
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
  warning,
  extra,
}: {
  feedback: ReturnType<typeof useFeedback>;
  test?: () => void;
  warning?: string;
  extra?: React.ReactNode;
}) {
  const { workspace } = useServices();
  const { message, testing } = feedback;
  return (
    <div className="settings-actions">
      {warning && <p className="settings-hint">{warning}</p>}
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
  const [editing, edit] = useState<string | null>(null);
  const [notice, report] = useState("");
  const current = catalog.providers.find((p) => p.name === editing);
  const open = (id: string) => {
    report("");
    edit(id);
  };
  return (
    <>
      <div className="settings-heading">
        <h3>Providers</h3>
        <button
          type="button"
          className="button"
          disabled={workspace.readOnly}
          onClick={() => open("")}
        >
          <Plus size={16} aria-hidden="true" />
          Add provider
        </button>
      </div>
      <div className="provider-list">
        {catalog.providers.length === 0 && (
          <p>
            Add a provider to use it for all three roles. You can change each
            role below.
          </p>
        )}
        {catalog.providers.map((p) => (
          <button
            type="button"
            key={p.name}
            onClick={() => open(p.name)}
            aria-label={`Edit ${labelOf(p)}`}
          >
            <Cable size={19} aria-hidden="true" />
            <span>
              <strong>{labelOf(p)}</strong>
              <small>
                {p.extraModels?.length
                  ? `${p.extraModels.length + 1} models · `
                  : ""}
                {p.model ?? "Server default"}
              </small>
            </span>
            <span className="edit-connection">
              <Pencil size={14} aria-hidden="true" />
              Edit
            </span>
          </button>
        ))}
      </div>
      {notice && <output className="settings-outcome">{notice}</output>}
      {(editing === "" || current) && (
        <ProviderEditor
          provider={current}
          visible={visible}
          close={(message) => {
            edit(null);
            report(message ?? "");
          }}
        />
      )}
    </>
  );
}

function ProviderEditor({
  visible,
  provider,
  close,
}: {
  visible: boolean;
  provider: Provider | undefined;
  close: (message?: string) => void;
}) {
  const { models, workspace } = useServices();
  const catalog = useStore(models.providers);
  const feedback = useFeedback();
  const id = useId();
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (visible) dialog?.showModal();
    return () => dialog?.close();
  }, [visible]);
  const [draft, setDraft] = useState<
    Partial<ProfileForm> & { keyFor?: string }
  >({});
  const [listDraft, setListDraft] = useState<ModelRow[]>();
  const extraModels =
    listDraft ??
    provider?.extraModels?.map((value) => ({ key: value, value })) ??
    [];
  const [confirm, setConfirm] = useState(false);
  const existing = provider ? { ...provider, sampler: {} } : null;
  const base = formOf(existing);
  const form = { ...base, ...draft };
  // A different pane can change the saved destination under a draft key.
  if (draft.keyFor !== undefined && draft.keyFor !== form.baseUrl)
    form.apiKey = form.baseUrl === base.baseUrl ? base.apiKey : "";
  const hasUnsaved =
    !workspace.readOnly &&
    (form.name !== base.name ||
      form.kind !== base.kind ||
      form.baseUrl !== base.baseUrl ||
      form.apiKey !== base.apiKey ||
      form.model !== base.model ||
      JSON.stringify(extraModels.map((m) => m.value)) !==
        JSON.stringify(provider?.extraModels ?? []) ||
      form.proxied !== base.proxied);
  useReloadGuard(
    hasUnsaved
      ? "Save or discard your unsaved Settings changes before reloading this tab."
      : null,
  );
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
    const ids = extraModels.map(({ value }) => value.trim());
    if (ids.some((id) => !id))
      return feedback.report("Enter a model ID or remove the empty row.", true);
    if (new Set(ids).size !== ids.length || ids.some((id) => id === next.model))
      return feedback.report(
        "Each model ID must be unique within this provider.",
        true,
      );
    if (ids.length) next.extraModels = ids;
    const blocked = usedBy.filter((role) => {
      const pinned = activeModel(catalog.roles[role])?.model;
      return pinned && !modelIds(next).includes(pinned);
    });
    if (blocked.length)
      return feedback.report(
        `Switch ${blocked.map((role) => labels[role]).join(", ")} to another model before removing its model ID.`,
        true,
      );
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
    const stored = models.providers.save(updateProvider(catalog, next));
    if (stored.isErr()) return feedback.report(stored.error, true);
    close("Saved for this world.");
  }
  const usedBy = ROLES.filter(
    (r) =>
      provider && activeModel(catalog.roles[r])?.provider === provider.name,
  );
  function remove() {
    if (!provider || usedBy.length) return;
    if (!confirm) return setConfirm(true);
    const result = models.providers.save({
      ...updateProvider(catalog, provider, []),
      providers: catalog.providers.filter((p) => p !== provider),
    });
    if (result.isErr()) return feedback.report(result.error, true);
    close("Provider removed.");
  }
  return (
    <dialog
      className="provider-dialog"
      ref={modal}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <form
        className="settings"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <header className="settings-heading">
          <h2 id={id}>{provider ? "Edit provider" : "Add provider"}</h2>
          <button
            type="button"
            className="dialog-close"
            aria-label="Close"
            onClick={() => close()}
          >
            <X size={19} />
          </button>
        </header>
        <fieldset disabled={workspace.readOnly} className="settings-fields">
          <ProviderFields
            key={String(visible)}
            form={form}
            change={change}
            extraModels={extraModels}
            setModels={(ids) => {
              setListDraft(ids);
              reset();
            }}
          />
        </fieldset>
        <p className="settings-hint">
          Direct API keys stay in this browser. Backups and saved requests
          exclude them.
        </p>
        {usedBy.length > 0 && (
          <p className="settings-hint">
            To remove this provider, switch or turn off{" "}
            {usedBy.map((role) => labels[role]).join(", ")}.
          </p>
        )}
        <Actions
          feedback={feedback}
          test={() => {
            reset();
            void feedback.test(profileFromForm(form, existing));
          }}
          extra={
            <>
              <button type="button" className="button" onClick={() => close()}>
                Cancel
              </button>
              {provider && !usedBy.length && (
                <button
                  type="button"
                  className="text-action"
                  disabled={workspace.readOnly}
                  onClick={remove}
                >
                  {confirm ? "Confirm removal" : "Remove provider"}
                </button>
              )}
            </>
          }
        />
      </form>
    </dialog>
  );
}

type ModelDraft = Partial<Pick<ProfileForm, "layout" | "contextTokens">> &
  SamplerDraft;
const icons = { prose: Feather, agent: MessagesSquare, ideas: Lightbulb };

export function RoleSettings({
  role,
  section,
  expanded,
  expand,
}: {
  role: ModelRole;
  section: string;
  expanded: boolean;
  expand: (open: boolean) => void;
}) {
  const Icon = icons[role];
  const { models, talk, workspace } = useServices();
  const catalog = useStore(models.providers);
  const settings = catalog.roles[role];
  const id = useId();
  const agent = role === "agent";
  const [selected, setSelected] = useState<{
    provider: string;
    model: string;
  } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ModelDraft>>({});
  const [instructions, setInstructions] = useState<string>();
  const [limit, setLimit] = useState<string>();
  const [resetOverrides, setResetOverrides] = useState(false);
  const feedback = useFeedback();
  const active = activeModel(settings);
  const provider = catalog.providers.find(
    (p) => p.name === (selected?.provider ?? active?.provider),
  );
  const override = selected ? selected.model : (active?.model ?? "");
  const selectedId = override || provider?.model || "";
  const missing =
    !!selected?.provider &&
    (!provider || !modelIds(provider).includes(selectedId));
  const option = provider
    ? (settings.models.find((m) => m.provider === provider.name) ??
      initialModel(provider.name, role))
    : undefined;
  const profile = provider ? resolveProfile(catalog, role, option) : null;
  const draft = provider ? (drafts[provider.name] ?? {}) : {};
  const base = formOf(profile);
  const form = { ...base, model: selectedId, ...draft };
  const defaults = agent ? talk.defaults.get(settings.name, "plan") : null;
  const prompt = instructions ?? defaults?.systemPrompt ?? settings.guidance;
  const steps = limit ?? String(defaults?.maxSteps ?? DEFAULT_MAX_STEPS);
  const changedModels = Object.entries(drafts).filter(([name, modelDraft]) => {
    const item = catalog.providers.find((p) => p.name === name);
    if (!item) return false;
    const itemOption =
      settings.models.find((m) => m.provider === item.name) ??
      initialModel(item.name, role);
    const itemBase = formOf(resolveProfile(catalog, role, itemOption));
    return (
      (modelDraft.layout !== undefined &&
        modelDraft.layout !== itemBase.layout) ||
      (modelDraft.contextTokens !== undefined &&
        modelDraft.contextTokens !== itemBase.contextTokens) ||
      hasSamplerDraft(itemBase.sampler, modelDraft)
    );
  });
  const hasUnsaved =
    !workspace.readOnly &&
    (changedModels.length > 0 ||
      (selected !== null &&
        (missing ||
          provider?.name !== active?.provider ||
          override !== (active?.model ?? ""))) ||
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
      profileFromForm({ ...form, sampler }, profile),
    );
  }
  function save() {
    if (missing)
      return feedback.report(
        "This model was removed. Choose another model or discard changes.",
        true,
      );
    if (agent && !isMaxSteps(Number(steps))) {
      if (!expanded) expand(true);
      return feedback.report(
        "The step limit must be a whole number from 1 to 100.",
        true,
      );
    }
    let next = catalog;
    if (provider) {
      const result = validate();
      if (result.isErr()) {
        if (!expanded) expand(true);
        return feedback.report(result.error, true);
      }
      const model = assignment(provider.name, result.value);
      if (!override) delete model.model;
      next = selectModel(catalog, role, model, agent ? "" : prompt);
    } else {
      next = {
        ...catalog,
        roles: {
          ...catalog.roles,
          [role]: {
            ...settings,
            ...(agent ? {} : { guidance: prompt }),
            ...(selected?.provider === "" ? { disabled: true } : {}),
          },
        },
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
    // Switching back before Save restores the draft. Saving commits only
    // the selected provider (or Off) and finishes the whole role edit.
    setDrafts({});
    setInstructions(undefined);
    setResetOverrides(false);
    setLimit(undefined);
    feedback.report("Saved for this world.");
  }
  return (
    <form
      className="settings model-role"
      data-section={section}
      aria-label={labels[role]}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="role-row">
        <button
          type="button"
          className="role-toggle"
          onClick={() => expand(!expanded)}
          aria-expanded={expanded}
          aria-controls={id}
        >
          <Icon size={19} aria-hidden="true" />
          <span>
            <strong>
              {labels[role]}
              {hasUnsaved && <small className="unsaved"> Unsaved</small>}
            </strong>
            <small>{descriptions[role]}</small>
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        {catalog.providers.length > 0 && (
          <ModelPicker
            label={labels[role]}
            providers={catalog.providers}
            current={provider}
            override={override}
            disabled={workspace.readOnly}
            select={(provider, model) => {
              setSelected(
                provider === (active?.provider ?? "") &&
                  model === (active?.model ?? "")
                  ? null
                  : { provider, model },
              );
              feedback.report();
            }}
          />
        )}
      </div>
      <div className="role-details" hidden={!expanded && !hasUnsaved}>
        <fieldset
          id={id}
          hidden={!expanded}
          className="settings-columns"
          disabled={workspace.readOnly}
        >
          {provider && (
            <div>
              <div className="settings-fields">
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
              </div>
            </div>
          )}
          <div className={provider ? undefined : "settings-wide"}>
            <div className="settings-field">
              <label className="settings-label" htmlFor={`${id}-prompt`}>
                {agent ? "System prompt" : "Writing guidance"}
              </label>
              <textarea
                id={`${id}-prompt`}
                value={prompt}
                rows={agent ? 8 : 6}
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
          warning={
            changedModels.some(([name]) => name !== provider?.name)
              ? "Saving discards unsaved model edits for other providers in this role."
              : ""
          }
          {...(provider && !missing
            ? { test: () => void feedback.test(validate()) }
            : {})}
          extra={
            hasUnsaved && (
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  setSelected(null);
                  setDrafts({});
                  setInstructions(undefined);
                  setResetOverrides(false);
                  setLimit(undefined);
                  feedback.report();
                }}
              >
                Discard changes
              </button>
            )
          }
        />
      </div>
    </form>
  );
}
