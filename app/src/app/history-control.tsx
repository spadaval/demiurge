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
import type { HistorySession } from "./history-session";
import { type AppServices, useServices } from "./hooks";
import { generating, preventDeparture } from "./work-guards";
import "./versions.css";

type Dialog = typeof import("./versions-dialog").default;
const HistoryContext = createContext<ReactNode>(null);

export { generating };
export function preventSwitch(services: AppServices) {
  return preventDeparture(services, "switching versions");
}

/** One controller for the workspace lifetime, independent of the rail and the page. */
export function HistoryControl({ children }: { children: ReactNode }) {
  const services = useServices();
  const history = services.history;
  if (!history) return children;
  if (services.environment.role !== "writer") {
    return (
      <HistoryContext
        value={
          <p className="versions-muted">
            Versions · {history.name} ·{" "}
            {history.warning ?? "Versions need a writer lock"}
          </p>
        }
      >
        {children}
      </HistoryContext>
    );
  }
  return <WriterHistory session={history}>{children}</WriterHistory>;
}

export function HistoryTrigger() {
  return useContext(HistoryContext);
}

function WriterHistory({
  session,
  children,
}: {
  session: HistorySession;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [name, setName] = useState(session.name);
  const [problem, setProblem] = useState(session.warning ?? "");
  const [notice, setNotice] = useState(session.notice ?? "");
  const [VersionsDialog, setDialog] = useState<Dialog | null>(null);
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
    if (!open || VersionsDialog) return;
    let disposed = false;
    void import("./versions-dialog").then(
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
  }, [open, VersionsDialog]);
  return (
    <HistoryContext
      value={
        <div className="versions-control">
          <button
            ref={trigger}
            className="icon-button versions-open"
            type="button"
            onClick={() => {
              restoreFocus.current = true;
              setOpen(true);
            }}
            aria-label={`Versions, ${name}`}
            title={`Versions · ${name}`}
            aria-haspopup="dialog"
          >
            <GitBranch size={16} aria-hidden="true" />
          </button>
          {/* The icon can't say which one is being written in. */}
          {name !== "Main" && <p className="versions-muted">Version: {name}</p>}
          {problem && (
            <p role="alert" className="versions-alert">
              {problem}
            </p>
          )}
          {notice && <output className="versions-output">{notice}</output>}
          {open && !VersionsDialog && (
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
        VersionsDialog &&
        createPortal(
          <VersionsDialog
            onName={setName}
            close={() => {
              setProblem("");
              setNotice("");
              setOpen(false);
            }}
          />,
          document.body,
        )}
    </HistoryContext>
  );
}
