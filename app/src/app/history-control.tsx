import { GitBranch } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Repository } from "~/history/repository";
import type { RevisionStorage } from "~/storage/revisions";
import { type AppServices, useServices } from "./hooks";
import "./history.css";

type Dialog = typeof import("./history-dialog").default;

export function generating(services: AppServices) {
  const { workspace, talk, generation } = services;
  return (
    talk.running.get().size > 0 ||
    [...workspace.loaded.get()].some((id) => generation.active(id).get())
  );
}
export function preventSwitch(services: AppServices) {
  if (generating(services))
    return "Finish or stop generation before changing drafts.";
  const { talk } = services;
  if (services.home.hasPending())
    return "Save or discard unfinished World home fields before switching versions.";
  if (services.titleDrafts.hasPending())
    return "Save or correct the unfinished title before switching.";
  if ([...talk.unsent.get().values()].some((m) => m.text || m.title))
    return "Send or clear unsent discussion drafts before switching.";
  return null;
}

export function HistoryControl() {
  const services = useServices();
  const history = services.history;
  if (!history) return null;
  if (!history.store || services.environment.role !== "writer") {
    return (
      <div className="history-muted">
        <GitBranch size={15} /> {history.name} ·{" "}
        {history.warning ?? "History needs a writer lock"}
      </div>
    );
  }
  return (
    <WriterHistory
      services={services}
      store={history.store}
      initial={history.name}
      warning={history.warning ?? ""}
    />
  );
}

function WriterHistory({
  services,
  store,
  initial,
  warning,
}: {
  services: AppServices;
  store: RevisionStorage;
  initial: string;
  warning: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState(warning);
  // A successful automatic checkpoint must not erase a checkout warning.
  const [autoProblem, setAutoProblem] = useState("");
  const [HistoryDialog, setDialog] = useState<Dialog | null>(null);
  const [repo, setRepo] = useState<Repository | null>(null);
  useEffect(() => {
    let disposed = false;
    let running = false;
    const load = async () => {
      try {
        const { Repository } = await import("~/history/repository");
        if (!disposed)
          setRepo(
            new Repository(store, services.bible.storage, services.workspace),
          );
      } catch {
        if (!disposed)
          setProblem("History could not load. Reload to try again.");
      }
    };
    if (open && !repo) void load();
    if (open && !HistoryDialog) {
      void import("./history-dialog").then(
        (loaded) => {
          if (!disposed) setDialog(() => loaded.default);
        },
        () => {
          if (!disposed) {
            setOpen(false);
            setProblem("History could not load. Reload to try again.");
          }
        },
      );
    }
    // Capture persisted work without interrupting the editor's own autosave.
    // Don't touch the repository while someone is reviewing a specific head.
    const tick = async () => {
      if (
        disposed ||
        open ||
        running ||
        document.hidden ||
        services.workspace.hasUnsavedChanges() ||
        generating(services)
      )
        return;
      running = true;
      try {
        const result = await store.state();
        if (disposed) return;
        if (result.isErr()) {
          setAutoProblem("Cannot read checkpoint status. Reload to reconnect.");
          return;
        }
        if (result.value.working === result.value.captured) {
          setAutoProblem("");
          return;
        }
        if (!repo) {
          await load();
          return;
        }
        const saved = await repo.checkpoint();
        // A newer autosave remains dirty for the next scheduled checkpoint.
        if (disposed || (saved.isErr() && saved.error.kind === "concurrent"))
          return;
        setAutoProblem(saved.isErr() ? saved.error.message : "");
      } finally {
        running = false;
      }
    };
    if (!open && repo) void tick();
    const timer = setInterval(() => void tick(), 60000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [services, store, repo, open, HistoryDialog]);
  return (
    <>
      <button
        className="overview-link history-open"
        type="button"
        onClick={() => setOpen(true)}
        title={`World history · ${name}`}
      >
        <GitBranch size={17} aria-hidden="true" /> History <span>{name}</span>
      </button>
      {(problem || autoProblem) && (
        <p role="alert" className="history-alert">
          {problem || autoProblem}
        </p>
      )}
      {open && (!repo || !HistoryDialog) && (
        <button type="button" className="button" onClick={() => setOpen(false)}>
          Cancel loading history
        </button>
      )}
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
    </>
  );
}
