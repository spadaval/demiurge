import { useNavigate } from "@tanstack/react-router";
import {
  Cable,
  Database,
  Download,
  Feather,
  Lightbulb,
  MessagesSquare,
  Upload,
} from "lucide-react";
import { useId, useState } from "react";
import { useServices } from "./hooks";
import { ProviderSettings, RoleSettings } from "./model-settings";
import { SETTINGS_SECTIONS, type SettingsSection } from "./settings-sections";
import { describeExportError } from "./world-file";

const icons = {
  models: Cable,
  writing: Feather,
  defaults: MessagesSquare,
  ideas: Lightbulb,
  file: Database,
};
const jobs = { writing: "prose", defaults: "agent", ideas: "ideas" } as const;

export function SettingsPage({ inView }: { inView: SettingsSection }) {
  const id = useId();
  const navigate = useNavigate();
  const show = (section: SettingsSection) => {
    void navigate({ to: "/settings", search: { section } });
  };
  return (
    <div className="settings-sheet">
      <header className="settings-head">
        <h1 className="settings-title">Settings</h1>
        <nav className="settings-index" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map(({ id: which, label }) => {
            const Icon = icons[which];
            return (
              <button
                key={which}
                type="button"
                className="settings-index-link"
                id={id + which}
                aria-current={inView === which ? "true" : undefined}
                onClick={() => show(which)}
              >
                <Icon size={17} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </nav>
      </header>
      {SETTINGS_SECTIONS.map(({ id: which }) => (
        <section
          key={which}
          className="settings-section"
          aria-labelledby={id + which}
          data-section={which}
          hidden={inView !== which}
        >
          {which === "models" ? (
            <ProviderSettings visible={inView === which} />
          ) : which === "file" ? (
            <WorldFileSettings />
          ) : (
            <RoleSettings
              role={jobs[which]}
              openProviders={() => show("models")}
            />
          )}
        </section>
      ))}
    </div>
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
        text: describeExportError(exported.error),
      });
      return;
    }
    download(exported.value.name, exported.value.text);
    setOutcome({ kind: "done", text: `Exported as ${exported.value.name}.` });
  };

  return (
    <div className="settings">
      <h2>World File</h2>
      <p className="settings-lede">
        Export your writing and world records as one JSON backup. Import opens a
        separate page and only fills an empty world. Provider credentials stay
        in this browser.
      </p>
      <div className="settings-actions settings-file-actions">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void exportWorld()}
        >
          <Download size={16} aria-hidden="true" />
          Export as JSON
        </button>
        <button
          type="button"
          className="button"
          disabled={busy || worldFile.importBlocked !== null}
          onClick={() => worldFile.openImport()}
        >
          <Upload size={16} aria-hidden="true" />
          Import JSON…
        </button>
      </div>
      {worldFile.importBlocked === "read_only" && (
        <p className="settings-outcome">
          This tab is read-only because Demiurge is open in another tab, so it
          can&rsquo;t import.
        </p>
      )}
      {worldFile.importBlocked === "demo" && (
        <p className="settings-outcome">
          The demo world isn&rsquo;t saved, so there is nothing to import into.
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
