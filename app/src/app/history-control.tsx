import { GitBranch } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Repository } from "~/history/repository";
import type { RevisionStorage } from "~/storage/revisions";
import { type AppServices, useServices } from "./hooks";
import { pendingPageFields } from "./page-field";
import "./history.css";

type Dialog = typeof import("./history-dialog").default;
const HistoryContext = createContext<ReactNode>(null);

export function generating(services: AppServices) {
  const { workspace, talk, generation } = services;
  return (
    talk.running.get().size > 0 ||
    [...workspace.loaded.get()].some((id) => generation.active(id).get())
  );
}
export function preventSwitch(services: AppServices) {
  if (generating(services))
    return "Finish or stop generation before switching versions.";
  if (services.manuscript.creation.get().pending)
    return "Finish opening the scene before switching versions.";
  const { talk } = services;
  const pending = pendingPageFields(services);
  if (pending)
    return `Save or discard unfinished ${pending} before switching versions.`;
  if (services.titleDrafts.hasPending())
    return "Save or correct the unfinished title before switching.";
  if ([...talk.unsent.get().values()].some((m) => m.text || m.title))
    return "Send or clear unsent discussion drafts before switching.";
  return null;
}

/** One controller for the workspace lifetime, independent of rail and panes. */
export function HistoryControl({ children }: { children: ReactNode }) {
  const services = useServices();
  const history = services.history;
  if (!history) return children;
  if (!history.store || services.environment.role !== "writer") {
    return (
      <HistoryContext
        value={
          <p className="history-muted">
            <GitBranch size={15} aria-hidden="true" /> Versions · {history.name}{" "}
            · {history.warning ?? "Versions need a writer lock"}
          </p>
        }
      >
        {children}
      </HistoryContext>
    );
  }
  return (
    <WriterHistory
      services={services}
      store={history.store}
      initial={history.name}
      warning={history.warning ?? ""}
    >
      {children}
    </WriterHistory>
  );
}

export function HistoryTrigger() {
  return useContext(HistoryContext);
}

function WriterHistory({
  services,
  store,
  initial,
  warning,
  children,
}: {
  services: AppServices;
  store: RevisionStorage;
  initial: string;
  warning: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const openNow = useRef(open);
  openNow.current = open;
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState(warning);
  // A successful automatic checkpoint must not erase a checkout warning.
  const [autoProblem, setAutoProblem] = useState("");
  const [HistoryDialog, setDialog] = useState<Dialog | null>(null);
  const [repo, setRepo] = useState<Repository | null>(null);
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      // A resize while Versions is open can put its trigger inside a closed
      // drawer or a collapsed sidebar. Return to the visible opener then.
      const opener = document.querySelector<HTMLButtonElement>(
        '.rail-toggle[aria-expanded="false"]',
      );
      (opener ?? trigger.current)?.focus();
    }
  }, [open]);
  useEffect(() => {
    if (!open || HistoryDialog) return;
    let disposed = false;
    void import("./history-dialog").then(
      (loaded) => {
        if (!disposed) setDialog(() => loaded.default);
      },
      () => {
        if (!disposed) {
          setOpen(false);
          setProblem("Versions could not load. Reload to try again.");
        }
      },
    );
    return () => {
      disposed = true;
    };
  }, [open, HistoryDialog]);
  useEffect(() => {
    let disposed = false;
    let running = false;
    const repository = import("~/history/repository").then(
      ({ Repository }) => {
        const loaded = new Repository(
          store,
          services.bible.storage,
          services.workspace,
        );
        if (!disposed) setRepo(loaded);
        return loaded;
      },
      () => {
        if (!disposed)
          setProblem("Versions could not load. Reload to try again.");
        return null;
      },
    );
    const eligible = () =>
      !disposed &&
      !openNow.current &&
      !document.hidden &&
      !services.workspace.hasUnsavedChanges() &&
      !generating(services);
    // Capture persisted work without interrupting autosave. The dialog pins
    // its own checkpoint, so its comparisons cannot change underneath it.
    const tick = async () => {
      if (running || !eligible()) return;
      running = true;
      try {
        const loaded = await repository;
        if (!loaded || !eligible()) return;
        const result = await store.state();
        if (!eligible()) return;
        if (result.isErr()) {
          setAutoProblem("Cannot read checkpoint status. Reload to reconnect.");
          return;
        }
        if (result.value.working === result.value.captured) {
          setAutoProblem("");
          return;
        }
        const saved = await loaded.checkpoint();
        if (disposed || (saved.isErr() && saved.error.kind === "concurrent"))
          return;
        setAutoProblem(saved.isErr() ? saved.error.message : "");
      } finally {
        running = false;
      }
    };
    const timer = setInterval(() => void tick(), 60000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [services, store]);
  return (
    <HistoryContext
      value={
        <div className="history-control">
          <button
            ref={trigger}
            className="foot-row history-open"
            type="button"
            onClick={() => {
              restoreFocus.current = true;
              setOpen(true);
            }}
            title={`Versions · ${name}`}
            aria-haspopup="dialog"
          >
            <GitBranch size={17} aria-hidden="true" /> Versions{" "}
            <span>{name}</span>
          </button>
          {(problem || autoProblem) && (
            <p role="alert" className="history-alert">
              {problem || autoProblem}
            </p>
          )}
          {open && (!repo || !HistoryDialog) && (
            <button
              type="button"
              className="button"
              onClick={() => setOpen(false)}
            >
              Cancel loading versions
            </button>
          )}
        </div>
      }
    >
      {children}
      {open &&
        repo &&
        HistoryDialog &&
        createPortal(
          <HistoryDialog
            repo={repo}
            onName={setName}
            close={() => {
              setProblem("");
              setOpen(false);
            }}
          />,
          document.body,
        )}
    </HistoryContext>
  );
}
