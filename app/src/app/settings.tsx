import {
  useCanGoBack,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import {
  Database,
  Download,
  RefreshCw,
  SlidersHorizontal,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { activeTab } from "~/workspace/tabs";
import { AccountSettings } from "./account-settings";
import { findReturnFocus } from "./find-focus";
import { useServices, useStore } from "./hooks";
import { ManuscriptDownload } from "./manuscript-download";
import { closeModal, modalEscape } from "./modal";
import {
  LeaveSettings,
  ProviderSettings,
  RoleSettings,
} from "./model-settings";
import {
  isSettingsSection,
  ROLE_SECTIONS,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./settings-sections";
import { SyncSettings } from "./sync-settings";
import { tabRoute } from "./tab-routes";
import { describeExportError } from "./world-file";

const icons = {
  models: SlidersHorizontal,
  file: Database,
  sync: RefreshCw,
  account: UserRound,
};

/**
 * Settings, over whatever page is open while the URL is `/settings`
 * (DESIGN.md, Settings). The page keeps its tabs underneath.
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
  const guard = useRef<(() => void) | null>(null);
  // Closed before it leaves the page, so the focus can go back to its opener.
  // The browser alone would lose the caret of a prose editor.
  useLayoutEffect(() => {
    const element = dialog.current;
    const focus = findReturnFocus();
    element?.showModal();
    element?.querySelector<HTMLElement>("[aria-current]")?.focus();
    return () => {
      closeModal(element);
      // Once React is done: an editor told of its caret in the middle of an
      // update loses it again with the next words typed.
      queueMicrotask(() => focus.release(!appUpdate.state.get().reloading));
    };
  }, [appUpdate]);
  /** Back to the page underneath, leaving nothing of Settings in Back. */
  const close = () => {
    if (closing.current) return;
    if (guard.current) {
      // It may be in a section that isn't shown.
      void router.navigate({
        to: "/settings",
        search: { section: "models" },
        replace: true,
      });
      return guard.current();
    }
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
      className="dialog settings-dialog"
      aria-label="Settings"
      {...modalEscape(close)}
      // A press on the backdrop lands on the dialog itself.
      onMouseDown={(event) => event.target === event.currentTarget && close()}
    >
      <LeaveSettings value={guard}>
        <SettingsPage inView={inView} />
      </LeaveSettings>
      <button
        type="button"
        className="icon-button settings-close"
        aria-label="Close Settings"
        title="Close (Esc)"
        onClick={close}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </dialog>
  );
}

function SettingsPage({ inView }: { inView: SettingsSection }) {
  const id = useId();
  const { account, sync } = useServices();
  const { kind } = useStore(account.state);
  const { mode } = useStore(sync.state);
  useEffect(() => void account.check(), [account]);
  // Still being asked for counts only for someone who came to see it.
  const shown: Partial<Record<SettingsSection, boolean>> = {
    account: kind === "unknown" ? inView === "account" : kind !== "unavailable",
    // Offered only once the API itself has answered: a site without one can
    // still send everybody to sign in. A world that syncs always has it.
    sync: sync.possible && (mode !== "none" || kind === "signed_in"),
  };
  const sections = SETTINGS_SECTIONS.filter(({ id }) => shown[id] !== false);
  const active =
    sections.find((section) => section.id === inView)?.id ?? "models";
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
          {sections.map(({ id: which, label }) => {
            const Icon = icons[which];
            return (
              <button
                key={which}
                type="button"
                className="settings-index-link"
                aria-current={active === which ? "true" : undefined}
                onClick={() => show(which)}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </nav>
      </header>
      {sections.map(({ id: which, label }) => (
        <section
          key={which}
          className="settings-section"
          aria-labelledby={id + which}
          data-section={which}
          hidden={active !== which}
        >
          <h2 className="settings-section-title" id={id + which}>
            {label}
          </h2>
          {which === "models" ? (
            <>
              <ProviderSettings visible={active === "models"} />
              <div className="section-title">
                <h3>Roles</h3>
                <span className="field-hint">
                  Changes save as you make them
                </span>
              </div>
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
          ) : which === "file" ? (
            <WorldFileSettings />
          ) : which === "sync" ? (
            <SyncSettings signIn={() => show("account")} />
          ) : (
            <AccountSettings />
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
  const [history, setHistory] = useState(true);
  const historyLabel = useId();
  const historyNote = useId();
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
    <>
      <h3 className="section-title">Manuscript</h3>
      <div className="settings-card settings-download">
        <ManuscriptDownload inSettings />
      </div>
      <h3 className="section-title">Backup</h3>
      <div className="settings-card">
        <div className="settings-line">
          <div>
            <strong>Full backup</strong>
            <p className="field-hint">
              One JSON file with everything in this world. Provider connections
              and keys are never in it.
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
        {/* The whole line is its target. */}
        <label className="settings-line settings-check">
          <span>
            <strong id={historyLabel}>Include the history</strong>
            <span className="field-hint" id={historyNote}>
              {history
                ? "Every version, and every change to them. It can hold text you have deleted, so leave it out of a file you mean to share."
                : "The file holds only the version that is open. A world made from it starts a history of its own."}
            </span>
          </span>
          <input
            type="checkbox"
            checked={history}
            disabled={busy}
            onChange={(event) => setHistory(event.target.checked)}
            aria-labelledby={historyLabel}
            aria-describedby={historyNote}
          />
        </label>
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
