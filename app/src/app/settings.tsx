import {
  useCanGoBack,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { Database, Download, SlidersHorizontal, Upload, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { activeTab } from "~/workspace/tabs";
import { findReturnFocus } from "./find-focus";
import { useServices, useStore } from "./hooks";
import { ProviderSettings, RoleSettings } from "./model-settings";
import {
  isSettingsSection,
  ROLE_SECTIONS,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./settings-sections";
import { tabRoute } from "./tab-routes";
import { describeExportError } from "./world-file";

const icons = { models: SlidersHorizontal, file: Database };

/**
 * Settings, over whatever page is open while the URL is `/settings`
 * (DESIGN.md, Settings). The panes keep their tabs underneath.
 */
export function SettingsControl() {
  const { appUpdate } = useServices();
  const departing = useStore(appUpdate.state).reloading;
  const navigate = useNavigate();
  const inView = useRouterState({
    select: ({ location }): SettingsSection | null => {
      if (location.pathname !== "/settings") return null;
      const { section } = location.search as { section?: unknown };
      return isSettingsSection(section) ? section : "models";
    },
  });
  // `⌘,` or `Ctrl+,`, from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "," || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey || event.isComposing) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      void navigate({ to: "/settings" });
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [navigate]);
  return inView === null || departing ? null : (
    <SettingsDialog inView={inView} />
  );
}

function SettingsDialog({ inView }: { inView: SettingsSection }) {
  const { appUpdate, workspace } = useServices();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  // Closed before it leaves the page, so the focus can go back to its opener.
  // The browser alone would lose the caret of a prose editor.
  useLayoutEffect(() => {
    const element = dialog.current;
    const focus = findReturnFocus();
    element?.showModal();
    return () => {
      element?.close();
      // Once React is done: an editor told of its caret in the middle of an
      // update loses it again with the next words typed.
      queueMicrotask(() => focus.release(!appUpdate.state.get().reloading));
    };
  }, [appUpdate]);
  /** Back to the page underneath, leaving nothing of Settings in Back. */
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (canGoBack) return router.history.back();
    const tab = activeTab(workspace.tabs.get());
    void router.navigate({
      ...(tab ? tabRoute(tab) : { to: "/" }),
      replace: true,
    });
  };
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-label="Settings"
      onCancel={(event) => {
        event.preventDefault();
        if (event.target === event.currentTarget) close();
      }}
      // A press on the backdrop lands on the dialog itself.
      onMouseDown={(event) => event.target === event.currentTarget && close()}
    >
      <SettingsPage inView={inView} />
      <button
        type="button"
        className="dialog-close"
        aria-label="Close Settings"
        title="Close (Esc)"
        onClick={close}
      >
        <X size={19} aria-hidden="true" />
      </button>
    </dialog>
  );
}

function SettingsPage({ inView }: { inView: SettingsSection }) {
  const id = useId();
  const active = inView === "file" ? "file" : "models";
  const navigate = useNavigate();
  const show = (section: SettingsSection) => {
    // Back closes Settings, whatever was looked at in it.
    void navigate({ to: "/settings", search: { section }, replace: true });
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
              <p className="settings-lede">
                Changes here save as you make them.
              </p>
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
  const [history, setHistory] = useState(true);
  const [outcome, setOutcome] = useState<
    { kind: "done"; text: string } | { kind: "problem"; text: string } | null
  >(null);

  const exportWorld = async () => {
    setBusy(true);
    setOutcome(null);
    const exported = await worldFile.export({ history });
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
        Export everything in this world as one JSON backup. Import lets you
        review the file and name a copy, then creates a new world. Existing
        worlds stay intact.
      </p>
      <p className="settings-lede">
        Provider connections and keys are never in the file.
      </p>
      <p className="settings-lede">
        For a readable Markdown copy of scene prose, use Download manuscript on
        World home.
      </p>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={history}
          disabled={busy}
          onChange={(event) => setHistory(event.target.checked)}
          aria-describedby="export-history-note"
        />
        <span>Include the history of every version</span>
      </label>
      <p className="settings-lede" id="export-history-note">
        {history
          ? "The history can hold text you have deleted. Leave it out of a file you mean to share."
          : "Without it the file holds only the version that is open, and a world made from it starts a history of its own."}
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
