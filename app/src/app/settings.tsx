import { useNavigate } from "@tanstack/react-router";
import { Database, Download, SlidersHorizontal, Upload } from "lucide-react";
import { useId, useState } from "react";
import { useServices, useStore } from "./hooks";
import { ProviderSettings, RoleSettings } from "./model-settings";
import {
  ROLE_SECTIONS,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./settings-sections";
import { describeExportError } from "./world-file";

const icons = { models: SlidersHorizontal, file: Database };

export function SettingsPage({ inView }: { inView: SettingsSection }) {
  const id = useId();
  const active = inView === "file" ? "file" : "models";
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
                aria-current={active === which ? "true" : undefined}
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
          hidden={active !== which}
        >
          {which === "models" ? (
            <>
              <h2>Models</h2>
              <ProviderSettings visible={active === "models"} />
              <h3>Model roles</h3>
              <div className="model-roles">
                {Object.entries(ROLE_SECTIONS).map(([section, role]) => (
                  <RoleSettings
                    key={role}
                    role={role}
                    section={section}
                    expanded={inView === section}
                    expand={(open) =>
                      show(
                        open
                          ? (section as keyof typeof ROLE_SECTIONS)
                          : "models",
                      )
                    }
                  />
                ))}
              </div>
            </>
          ) : (
            <WorldFileSettings />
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
  const { worldFile, appUpdate } = useServices();
  const navigation = useStore(appUpdate.state);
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
        Export your writing, world records and document snapshots as one JSON
        backup. Import lets you review the file and name a copy, then creates a
        new world. Existing worlds stay intact.
      </p>
      <p className="settings-lede">
        JSON does not include Git checkpoints or versions. An imported copy
        starts its own Git history. Provider connections and credentials are
        excluded.
      </p>
      <p className="settings-lede">
        For a readable Markdown copy of scene prose, use Download manuscript on
        World home.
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
      {worldFile.importBlocked === "demo" && (
        <p className="settings-outcome">
          Import is available in your saved worlds.
        </p>
      )}
      {navigation.blockedReason && (
        <p className="settings-outcome settings-problem" role="alert">
          {navigation.blockedReason}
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
