import {
  ArrowLeft,
  Cable,
  ChevronDown,
  ChevronRight,
  Feather,
  Lightbulb,
  MessagesSquare,
  Plus,
} from "lucide-react";
import type { Result } from "neverthrow";
import {
  createContext,
  type RefObject,
  use,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { isMaxSteps } from "~/agent/defaults";
import { PLANNING_PRESETS } from "~/agent/prompt";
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
import { FieldProblem, type FieldProblems, refused } from "./field-problem";
import { useServices, useStore } from "./hooks";
import { ModelPicker } from "./model-picker";
import { type ModelRow, ProviderFields } from "./provider-fields";
import { type SamplerDraft, Samplers, samplerText } from "./sampler-fields";
import { SYNC_WORDS } from "./sync-words";

const labels = {
  prose: "Writing",
  agent: "Co-author",
  ideas: "Brainstorm",
};
const descriptions = {
  prose: "Draft, continue and revise passages.",
  agent: "Answers you and changes the world. Needs a model that can use tools.",
  ideas: "Suggest names, variations and ideas for the world.",
};

/**
 * Set while closing Settings would lose something typed: it is called in
 * place of closing, and says so.
 */
export const LeaveSettings = createContext<RefObject<
  (() => void) | null
> | null>(null);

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
  save = false,
  test,
  extra,
}: {
  feedback: ReturnType<typeof useFeedback>;
  /** For a form whose changes wait for Save. */
  save?: boolean;
  test?: () => void;
  extra?: React.ReactNode;
}) {
  const { workspace } = useServices();
  const { message, testing } = feedback;
  return (
    <div className="settings-actions">
      {save && (
        <button
          type="submit"
          className="button button-primary"
          disabled={workspace.readOnly}
        >
          Save
        </button>
      )}
      {extra}
      {test && (
        <button
          type="button"
          className={save ? "button button-ghost settings-try" : "button"}
          // Not `disabled`, which would drop the focus it has.
          aria-disabled={testing || undefined}
          onClick={() => {
            if (!testing) test();
          }}
        >
          Test connection
        </button>
      )}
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
  /** What opened the provider's page. */
  const opener = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = (id: string, from: HTMLElement) => {
    report("");
    opener.current = from;
    edit(id);
  };
  return (
    <>
      <div className="section-title">
        <h3>Providers</h3>
        <button
          type="button"
          className="button button-small"
          disabled={workspace.readOnly}
          onClick={(event) => open("", event.currentTarget)}
        >
          <Plus size={16} aria-hidden="true" />
          Add provider
        </button>
      </div>
      <div className="settings-card provider-list" ref={list}>
        {catalog.providers.length === 0 && (
          <p>Add a provider to use it for all three roles.</p>
        )}
        {catalog.providers.map((p) => (
          <button
            type="button"
            key={p.name}
            onClick={(event) => open(p.name, event.currentTarget)}
            aria-label={`Edit ${labelOf(p)}`}
          >
            <Cable size={16} aria-hidden="true" />
            <span>
              <strong>{labelOf(p)}</strong>
              <small>
                {p.extraModels?.length
                  ? `${p.extraModels.length + 1} models · `
                  : ""}
                {p.model ?? "Server default"}
              </small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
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
            // What opened it is back on the page once this has gone.
            const from = opener.current;
            requestAnimationFrame(() => {
              const row = from?.isConnected
                ? from
                : list.current?.querySelector("button");
              row?.focus();
            });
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
  const { models, sync, workspace } = useServices();
  const catalog = useStore(models.providers);
  const { mode, onServer } = useStore(sync.state);
  const feedback = useFeedback();
  const id = useId();
  const page = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    if (visible) page.current?.querySelector<HTMLElement>("select")?.focus();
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
  // The saved destination can change under a draft key.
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
  /** What a field was refused for, said under it. */
  const [refusal, setRefusal] = useState<{
    readonly field: "name" | "baseUrl";
    readonly text: string;
  } | null>(null);
  useLayoutEffect(() => {
    if (refusal)
      page.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [refusal]);
  /** The profile as typed; a field that stops it is marked. */
  const typed = () => {
    const result = profileFromForm(form, existing);
    if (result.isErr())
      setRefusal({
        field: form.name.trim() ? "baseUrl" : "name",
        text: result.error,
      });
    return result;
  };
  function reset() {
    feedback.report();
    setRefusal(null);
    setConfirm(false);
  }
  function save() {
    const result = typed();
    if (result.isErr()) return feedback.report();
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
  /** Goes back to the list, unless that would lose what was typed. */
  const leave = () => {
    if (!hasUnsaved) return close();
    feedback.report("Save what you changed, or press Cancel to drop it.", true);
  };
  const guard = use(LeaveSettings);
  useLayoutEffect(() => {
    if (!guard || !hasUnsaved) return;
    guard.current = leave;
    return () => {
      guard.current = null;
    };
  });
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
    <form
      className="provider-page"
      ref={page}
      aria-labelledby={id}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      // Escape goes back one step. What is open in here answers first.
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        leave();
      }}
    >
      <header className="provider-page-head">
        <button
          type="button"
          className="icon-button"
          aria-label="Back to Models"
          title="Back to Models (Esc)"
          onClick={leave}
        >
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <h2 id={id}>{provider ? labelOf(provider) : "Add provider"}</h2>
      </header>
      <fieldset disabled={workspace.readOnly} className="settings-fields">
        <ProviderFields
          key={String(visible)}
          form={form}
          change={change}
          // Turned off here, the server still has what it was sent.
          keyHint={
            mode !== "none" || onServer
              ? SYNC_WORDS.keySynced
              : SYNC_WORDS.keyHere
          }
          refusal={refusal}
          extraModels={extraModels}
          setModels={(ids) => {
            setListDraft(ids);
            reset();
          }}
        />
      </fieldset>
      {usedBy.length > 0 && (
        <p className="field-hint provider-used">
          To remove this provider, switch or turn off{" "}
          {usedBy.map((role) => labels[role]).join(", ")}.
        </p>
      )}
      <Actions
        save
        feedback={feedback}
        test={() => {
          reset();
          const result = typed();
          if (result.isOk()) void feedback.test(result);
        }}
        extra={
          <>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => close()}
            >
              Cancel
            </button>
            {provider && !usedBy.length && (
              <button
                type="button"
                className="button button-danger"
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
  // Every change is saved as it is made. What was typed is also kept here
  // until its field is left, so a half-typed value can stand while it isn't
  // valid, and saving never rewrites the text under the caret.
  const [draft, setDraft] = useState<ModelDraft>({});
  const [instructions, setInstructions] = useState<string>();
  const [limit, setLimit] = useState<string>();
  /** The field being typed in, which isn't called wrong until it is left. */
  const [typing, setTyping] = useState<string | null>(null);
  const feedback = useFeedback();
  const active = activeModel(settings);
  const provider = catalog.providers.find((p) => p.name === active?.provider);
  const override = active?.model ?? "";
  const option = provider
    ? (settings.models.find((m) => m.provider === provider.name) ??
      initialModel(provider.name))
    : undefined;
  const profile = provider ? resolveProfile(catalog, role, option) : null;
  const base = formOf(profile);
  const stored = { ...base, model: override || provider?.model || "" };
  const form = { ...stored, ...draft };
  const defaults = agent ? talk.defaults.get(settings.name, "plan") : null;
  const prompt = instructions ?? defaults?.systemPrompt ?? settings.guidance;
  const steps = limit ?? String(defaults?.maxSteps ?? DEFAULT_MAX_STEPS);
  // Checked against what is stored, not the rest of the draft, which may hold
  // another field's bad value.
  const validate = (next: ModelDraft) =>
    samplerText(base.sampler, next, base.kind).andThen((sampler) =>
      profileFromForm({ ...stored, ...next, sampler }, profile),
    );
  /** Each field stands alone: a bad value never holds up a good one. */
  const sort = (typed: ModelDraft) => {
    let good: ModelDraft = {};
    const wrong: { readonly field: string; readonly problem: string }[] = [];
    for (const [field, value] of Object.entries(typed)) {
      const next = { ...good, [field]: value };
      const result = validate(next);
      if (result.isOk()) good = next;
      else wrong.push({ field, problem: result.error });
    }
    return { good, wrong };
  };
  const { good, wrong } = provider ? sort(draft) : { good: {}, wrong: [] };
  if (agent && !isMaxSteps(Number(steps)))
    wrong.push({
      field: "steps",
      problem: "The step limit must be a whole number from 1 to 100.",
    });
  const problems: FieldProblems = Object.fromEntries(
    wrong
      .filter(({ field }) => field !== typing)
      .map(({ field, problem }) => [field, problem]),
  );
  useReloadGuard(
    wrong.length > 0 && !workspace.readOnly
      ? "Fix the Settings field that isn't saved before reloading this tab."
      : null,
  );
  const [, redraw] = useState(0);
  const [savedCustomPrompt, setSavedCustomPrompt] = useState<string | null>(
    null,
  );
  const saved = (result: Result<unknown, string>) => {
    feedback.report(result.isErr() ? `Not saved. ${result.error}` : "", true);
    // A model picked in a closed row has its message inside.
    if (result.isErr()) expand(true);
    // Talk's defaults are read as this renders, not subscribed to.
    redraw((n) => n + 1);
  };

  function change(patch: ModelDraft) {
    const next = { ...draft, ...patch };
    setDraft(next);
    setTyping(Object.keys(patch)[0] ?? null);
    const result = validate(sort(next).good);
    if (!provider || result.isErr()) return feedback.report();
    const model = assignment(provider.name, result.value);
    if (!override) delete model.model;
    saved(
      models.providers.save(
        selectModel(catalog, role, model, settings.guidance),
      ),
    );
  }
  function select(name: string, model: string) {
    setDraft({});
    const next = catalog.providers.find((p) => p.name === name);
    if (!next)
      return saved(
        models.providers.save({
          ...catalog,
          roles: { ...catalog.roles, [role]: { ...settings, disabled: true } },
        }),
      );
    const known =
      settings.models.find((m) => m.provider === name) ?? initialModel(name);
    const { model: _, ...rest } = known;
    saved(
      models.providers.save(
        selectModel(
          catalog,
          role,
          model ? { ...rest, model } : rest,
          settings.guidance,
        ),
      ),
    );
  }
  /** Talk's defaults go by the role's name, which must be stored as well. */
  const saveDefaults = (change: Parameters<typeof talk.defaults.save>[2]) =>
    models.providers
      .save(catalog)
      .andThen(() => talk.defaults.save(settings.name, "plan", change));
  function instruct(text: string) {
    setInstructions(text);
    saved(
      agent
        ? saveDefaults({ systemPrompt: text })
        : models.providers.save({
            ...catalog,
            roles: {
              ...catalog.roles,
              [role]: { ...settings, guidance: text },
            },
          }),
    );
  }
  function setSteps(text: string) {
    setLimit(text);
    setTyping("steps");
    if (!isMaxSteps(Number(text))) return feedback.report();
    saved(saveDefaults({ maxSteps: Number(text) }));
  }
  function leave() {
    setTyping(null);
    // Only what can't be saved stays as it was typed.
    const kept = new Set(wrong.map(({ field }) => field));
    setDraft(
      Object.fromEntries(
        Object.entries(draft).filter(([field]) => kept.has(field)),
      ),
    );
    setInstructions(undefined);
    if (!kept.has("steps")) setLimit(undefined);
  }
  return (
    <form
      className="model-role"
      data-section={section}
      aria-label={labels[role]}
      noValidate
      onBlur={leave}
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="role-row">
        <button
          type="button"
          className="role-toggle"
          onClick={() => expand(!expanded)}
          aria-expanded={expanded}
          aria-controls={id}
          aria-labelledby={`${id}-name`}
          aria-describedby={`${id}-about`}
        >
          <Icon size={16} aria-hidden="true" />
          <span>
            <strong id={`${id}-name`}>{labels[role]}</strong>
            <small id={`${id}-about`}>
              {descriptions[role]}
              {Object.keys(problems).length > 0 && (
                <span className="unsaved"> Not saved</span>
              )}
            </small>
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {catalog.providers.length > 0 && (
          <ModelPicker
            label={labels[role]}
            providers={catalog.providers}
            current={provider}
            override={override}
            disabled={workspace.readOnly}
            select={select}
          />
        )}
      </div>
      <div className="role-details" hidden={!expanded}>
        <fieldset
          id={id}
          className="settings-fields"
          disabled={workspace.readOnly}
        >
          {provider && (
            <div className="settings-line">
              <div>
                <label htmlFor={`${id}-window`}>Context window</label>
                <p className="field-hint">In tokens, with the reply</p>
              </div>
              <input
                id={`${id}-window`}
                inputMode="numeric"
                value={form.contextTokens}
                onChange={(e) => change({ contextTokens: e.target.value })}
                placeholder="Standard budget"
                {...refused(`${id}-window-problem`, problems.contextTokens)}
              />
              {problems.contextTokens && (
                <FieldProblem id={`${id}-window-problem`}>
                  {problems.contextTokens}
                </FieldProblem>
              )}
            </div>
          )}
          {provider && !agent && (
            <div className="settings-line">
              <label htmlFor={`${id}-format`}>Prompt format</label>
              <select
                id={`${id}-format`}
                value={form.layout}
                onChange={(e) =>
                  change({
                    layout:
                      e.target.value === "completion" ? "completion" : "chat",
                  })
                }
              >
                <option value="chat">Chat</option>
                <option value="completion">Raw completion</option>
              </select>
            </div>
          )}
          {agent && (
            <div className="settings-line">
              <div>
                <label htmlFor={`${id}-steps`}>Step limit</label>
                <p className="field-hint">Model calls in one turn, 1 to 100</p>
              </div>
              <input
                id={`${id}-steps`}
                type="number"
                min="1"
                max="100"
                value={steps}
                onChange={(e) => setSteps(e.target.value)}
                {...refused(`${id}-steps-problem`, problems.steps)}
              />
              {problems.steps && (
                <FieldProblem id={`${id}-steps-problem`}>
                  {problems.steps}
                </FieldProblem>
              )}
            </div>
          )}
          {provider && (
            // Another provider starts with its own disclosures.
            <Samplers
              key={provider.name}
              base={base.sampler}
              kind={base.kind}
              draft={draft}
              change={change}
              problems={problems}
            />
          )}
          {agent &&
            (() => {
              const activePreset =
                PLANNING_PRESETS.find((item) => item.prompt === prompt)?.name ??
                "";
              return (
                <>
                  <div className="settings-line">
                    <label htmlFor={`${id}-preset`}>Prompt preset</label>
                    <select
                      id={`${id}-preset`}
                      value={activePreset}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === "") {
                          if (savedCustomPrompt !== null)
                            instruct(savedCustomPrompt);
                          return;
                        }
                        const preset = PLANNING_PRESETS.find(
                          (item) => item.name === value,
                        );
                        if (!preset) return;
                        if (activePreset === "") setSavedCustomPrompt(prompt);
                        instruct(preset.prompt);
                      }}
                    >
                      <option
                        value=""
                        disabled={
                          activePreset !== "" && savedCustomPrompt === null
                        }
                      >
                        Custom
                      </option>
                      {PLANNING_PRESETS.map(({ name }) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                  {activePreset !== "" && savedCustomPrompt !== null && (
                    <p className="field-hint">
                      Replaced your custom prompt.{" "}
                      <button
                        className="text-action"
                        type="button"
                        onClick={() => instruct(savedCustomPrompt)}
                      >
                        Undo
                      </button>
                    </p>
                  )}
                </>
              );
            })()}
          <div className="field settings-prompt">
            <label htmlFor={`${id}-prompt`}>
              {agent ? "System prompt" : "Writing guidance"}
            </label>
            <textarea
              id={`${id}-prompt`}
              value={prompt}
              rows={agent ? 8 : 4}
              onChange={(e) => instruct(e.target.value)}
              placeholder={
                role === "ideas"
                  ? "What kinds of ideas should the model suggest?"
                  : "Style, point of view, tone…"
              }
            />
            <span className="field-hint">
              {agent
                ? "For new conversations. Those already started keep theirs."
                : "Sent with every request, whichever model is chosen."}
            </span>
          </div>
          {defaults &&
            (defaults.model ||
              Object.keys(defaults.sampler ?? {}).length > 0) && (
              <p className="field-hint">
                The request editor saved its own defaults for conversations.{" "}
                {defaults.model && `New ones use ${defaults.model}. `}
                {Object.keys(defaults.sampler ?? {}).length > 0 &&
                  "Saved sampling values take precedence."}{" "}
                <button
                  className="text-action"
                  type="button"
                  onClick={() =>
                    saved(saveDefaults({ model: null, sampler: {} }))
                  }
                >
                  Clear those defaults
                </button>
              </p>
            )}
        </fieldset>
        <Actions
          feedback={feedback}
          {...(provider
            ? { test: () => void feedback.test(validate(good)) }
            : {})}
        />
      </div>
    </form>
  );
}
