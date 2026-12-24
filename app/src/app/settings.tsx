import {
  useCanGoBack,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { Globe, SlidersHorizontal, X } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { activeTab } from "~/workspace/tabs";
import { findReturnFocus } from "./find-focus";
import { useServices, useStore } from "./hooks";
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
  shownSection,
} from "./settings-sections";
import { tabRoute } from "./tab-routes";
import { WorldsSettings } from "./worlds-settings";

const icons = {
  models: SlidersHorizontal,
  worlds: Globe,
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
  // Leaving for another world takes the dialog away, and a world that can't
  // be opened brings it back, to say why.
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (inView === null) setProblem(null);
  }, [inView]);
  return inView === null || departing ? null : (
    <SettingsDialog
      inView={inView}
      worlds={
        <WorldsSettings
          visible={shownSection(inView) === "worlds"}
          problem={problem}
          onProblem={setProblem}
        />
      }
    />
  );
}

interface SectionsProps {
  readonly inView: SettingsSection;
  readonly worlds: ReactNode;
}

function SettingsDialog({ inView, worlds }: SectionsProps) {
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
        <SettingsPage inView={inView} worlds={worlds} />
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

function SettingsPage({ inView, worlds }: SectionsProps) {
  const id = useId();
  const { account } = useServices();
  useEffect(() => void account.check(), [account]);
  const active = shownSection(inView);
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
      {SETTINGS_SECTIONS.map(({ id: which, label }) => (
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
          ) : (
            worlds
          )}
        </section>
      ))}
    </div>
  );
}
