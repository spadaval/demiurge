import { useSearch } from "@tanstack/react-router";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { MAX_STEPS_RANGE } from "~/agent/defaults";
import { DEFAULT_MAX_STEPS } from "~/agent/runner";
import { labelOf } from "~/generate/profile";
import { useServices, useStore } from "./hooks";
import { ModelSettings } from "./model-settings";
import {
  isSettingsSection,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./settings-sections";
import { describeImportError } from "./world-file";

/**
 * The Settings sheet (`DESIGN.md`, Settings): everything that configures
 * the app rather than the story, in sections under one head whose index
 * says which section is in view.
 */
export function SettingsPage() {
  const id = useId();
  const sectionId = (section: SettingsSection) => `${id}-${section}`;
  const refs = useRef(new Map<SettingsSection, HTMLElement>());
  const [inView, setInView] = useState<SettingsSection>("models");
  const search: { section?: unknown } = useSearch({ strict: false });
  const asked = isSettingsSection(search.section) ? search.section : null;

  const show = useCallback((section: SettingsSection) => {
    setInView(section);
    refs.current.get(section)?.scrollIntoView?.({ block: "start" });
  }, []);

  // Opened at a section (Generate next with no model opens Models).
  useEffect(() => {
    if (asked !== null) show(asked);
  }, [asked, show]);

  // The section in view is the first one in the top part of the pane.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<SettingsSection>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const section = (entry.target as HTMLElement).dataset.section;
          if (!isSettingsSection(section)) continue;
          if (entry.isIntersecting) visible.add(section);
          else visible.delete(section);
        }
        const first = SETTINGS_SECTIONS.find((s) => visible.has(s.id));
        if (first) setInView(first.id);
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    for (const element of refs.current.values()) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const section = (which: SettingsSection, children: ReactNode) => {
    const label = SETTINGS_SECTIONS.find((s) => s.id === which)?.label;
    return (
      <section
        className="settings-section"
        aria-labelledby={`${sectionId(which)}-label`}
        data-section={which}
        ref={(element) => {
          if (element) refs.current.set(which, element);
          else refs.current.delete(which);
        }}
      >
        <h2 id={`${sectionId(which)}-label`} className="settings-section-label">
          {label}
        </h2>
        {children}
      </section>
    );
  };

  return (
    <div className="settings-sheet">
      <header className="settings-head">
        <h1 className="settings-title">Settings</h1>
        <nav className="settings-index" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map(({ id: which, label }) => (
            <button
              key={which}
              type="button"
              className="settings-index-link"
              aria-current={inView === which ? "true" : undefined}
              onClick={() => show(which)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>
      {section(
        "models",
        <ModelSettings labelledBy={`${sectionId("models")}-label`} />,
      )}
      {section("defaults", <AgentDefaults />)}
      {section("file", <WorldFileSettings />)}
    </div>
  );
}

/**
 * The profile's defaults for the story agent: what every new session with
 * it starts from. A request's own prompt is still edited in its slip.
 */
function AgentDefaults() {
  const { generation, talk, workspace } = useServices();
  const profile = useStore(generation.profile);
  const id = useId();
  // Only the fields edited here, as the model form keeps them, so saving
  // here never writes back what another open Settings sheet changed.
  const [edits, setEdits] = useState<{
    systemPrompt?: string;
    maxSteps?: string;
  }>({});
  const [outcome, setOutcome] = useState<
    { kind: "saved" } | { kind: "problem"; text: string } | null
  >(null);

  if (profile === null) {
    return (
      <p className="settings-empty">
        Set up a model above first: these defaults are kept for each model.
      </p>
    );
  }
  const saved = talk.defaults.get(profile.name, "plan");
  const systemPrompt = edits.systemPrompt ?? saved.systemPrompt;
  const maxSteps =
    edits.maxSteps ?? String(saved.maxSteps ?? DEFAULT_MAX_STEPS);
  const set = (change: typeof edits) => {
    setEdits((current) => ({ ...current, ...change }));
    setOutcome(null);
  };

  return (
    <form
      className="settings"
      aria-label="Agent and prompt defaults"
      // The step limit's range is said in the form's own line, not a
      // browser bubble.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const steps =
          edits.maxSteps === undefined
            ? undefined
            : Number(edits.maxSteps.trim());
        const stored = talk.defaults.save(profile.name, "plan", {
          ...(edits.systemPrompt === undefined
            ? {}
            : { systemPrompt: edits.systemPrompt }),
          ...(steps === undefined ? {} : { maxSteps: steps }),
        });
        if (stored.isErr()) {
          setOutcome({ kind: "problem", text: stored.error });
          return;
        }
        setEdits({});
        setOutcome({ kind: "saved" });
      }}
    >
      <p className="settings-lede">
        Every new session with {labelOf(profile)} starts from this. To change
        one request&rsquo;s prompt, edit it in that request&rsquo;s slip.
      </p>
      <fieldset className="settings-fields" disabled={workspace.readOnly}>
        <div className="settings-field">
          <label className="settings-label" htmlFor={`${id}-system-prompt`}>
            System prompt
          </label>
          <textarea
            id={`${id}-system-prompt`}
            aria-describedby={`${id}-system-prompt-hint`}
            value={systemPrompt}
            onChange={(event) => set({ systemPrompt: event.target.value })}
            rows={Math.min(16, systemPrompt.split("\n").length + 1)}
          />
          <span id={`${id}-system-prompt-hint`} className="settings-hint">
            What the story agent is told before every talk page&rsquo;s first
            turn. The topic&rsquo;s own subject is added after it.
          </span>
        </div>
        <div className="settings-field">
          <label className="settings-label" htmlFor={`${id}-max-steps`}>
            Step limit
          </label>
          <input
            id={`${id}-max-steps`}
            aria-describedby={`${id}-max-steps-hint`}
            className="settings-number"
            type="number"
            inputMode="numeric"
            min={MAX_STEPS_RANGE.min}
            max={MAX_STEPS_RANGE.max}
            value={maxSteps}
            onChange={(event) => set({ maxSteps: event.target.value })}
          />
          <span id={`${id}-max-steps-hint`} className="settings-hint">
            How many times the agent may call the model in one turn before it
            stops and asks you to go on.
          </span>
        </div>
      </fieldset>
      <div className="settings-actions">
        <button
          type="submit"
          className="button button-primary"
          disabled={workspace.readOnly}
        >
          Save
        </button>
        {outcome?.kind === "saved" && (
          <output className="settings-outcome">Saved as the default.</output>
        )}
        {outcome?.kind === "problem" && (
          <p className="settings-outcome settings-problem" role="alert">
            {outcome.text}
          </p>
        )}
      </div>
    </form>
  );
}

/** Starts a download of `text` as the file `name`. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // After the click has handed the file to the browser.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Export as JSON and Import JSON…, with what an import replaces. */
function WorldFileSettings() {
  const { worldFile } = useServices();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<
    { kind: "done"; text: string } | { kind: "problem"; text: string } | null
  >(null);

  const exportWorld = async () => {
    setBusy(true);
    setOutcome(null);
    const exported = await worldFile.export();
    setBusy(false);
    if (exported.isErr()) {
      setOutcome({
        kind: "problem",
        text: `Not exported: ${exported.error.kind === "failure" ? exported.error.message : exported.error.kind}`,
      });
      return;
    }
    download(exported.value.name, exported.value.text);
    setOutcome({ kind: "done", text: `Exported as ${exported.value.name}.` });
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setOutcome(null);
    let text: string;
    try {
      text = await file.text();
    } catch (cause) {
      setBusy(false);
      setOutcome({
        kind: "problem",
        text: `Not imported: the file couldn't be read (${cause instanceof Error ? cause.message : String(cause)}).`,
      });
      return;
    }
    const imported = await worldFile.import(text);
    setBusy(false);
    setOutcome(
      imported.isOk()
        ? { kind: "done", text: "Imported. Opening the world…" }
        : { kind: "problem", text: describeImportError(imported.error) },
    );
  };

  return (
    <div className="settings">
      <p className="settings-lede">
        Export as JSON saves the whole world in one file. Import JSON… fills a
        new world from such a file; it replaces nothing, so a world that already
        has your work is left as it is.
      </p>
      <div className="settings-actions settings-file-actions">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void exportWorld()}
        >
          Export as JSON
        </button>
        <button
          type="button"
          className="button"
          disabled={busy || !worldFile.canImport}
          onClick={() => picker.current?.click()}
        >
          Import JSON…
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            // The same file can be picked again after a refusal.
            event.target.value = "";
            if (file) void importFile(file);
          }}
        />
      </div>
      {!worldFile.canImport && (
        <p className="settings-outcome">
          This tab is read-only because Demiurge is open in another tab, so it
          can&rsquo;t import.
        </p>
      )}
      {outcome?.kind === "done" && (
        <output className="settings-outcome">{outcome.text}</output>
      )}
      {outcome?.kind === "problem" && (
        <p className="settings-outcome settings-problem" role="alert">
          {outcome.text}
        </p>
      )}
    </div>
  );
}
