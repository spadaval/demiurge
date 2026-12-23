import { useNavigate } from "@tanstack/react-router";
import { Database, Download, SlidersHorizontal, Upload } from "lucide-react";
import { useId, useState } from "react";
import { useServices, useStore } from "./hooks";
import { ManuscriptDownload } from "./manuscript-download";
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
    <div className="page-sheet page-sheet-wide settings-sheet">
      <h1 className="page-title settings-title">Settings</h1>
      <nav className="settings-index" aria-label="Settings sections">
        {SETTINGS_SECTIONS.map(({ id: which, label, about }) => {
          const Icon = icons[which];
          return (
            <button
              key={which}
              type="button"
              className="settings-index-link"
              aria-labelledby={id + which}
              aria-current={active === which ? "true" : undefined}
              onClick={() => show(which)}
            >
              <Icon size={16} aria-hidden="true" />
              <span>
                <strong id={id + which}>{label}</strong>
                <small>{about}</small>
              </span>
            </button>
          );
        })}
      </nav>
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
              <ProviderSettings visible={active === "models"} />
              <h2 className="section-title">Roles</h2>
              <div className="settings-card model-roles">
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

/** Every way out of this world, and the way in for a backup. */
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
    <>
      <h2 className="section-title">Manuscript</h2>
      <div className="settings-card settings-download">
        <ManuscriptDownload inSettings />
      </div>
      <h2 className="section-title">Backup</h2>
      <div className="settings-card">
        <div className="settings-line">
          <div>
            <strong>Full backup</strong>
            <p className="field-hint">
              One JSON file with all your writing, records and snapshots.
              Versions and provider keys are not in it.
            </p>
          </div>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void exportWorld()}
          >
            <Download size={16} aria-hidden="true" />
            Export as JSON
          </button>
        </div>
        <div className="settings-line">
          <div>
            <strong>Import a backup</strong>
            <p className="field-hint">
              {worldFile.importBlocked === "demo"
                ? "Import is available in your saved worlds."
                : "Opens as a new world. This one stays as it is."}
            </p>
          </div>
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
      </div>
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
    </>
  );
}
