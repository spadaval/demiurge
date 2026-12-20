import { ArrowLeftRight, Check, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RegisteredWorld } from "~/storage/world-registry";
import type { AppUpdate } from "./app-update";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import { importUrl } from "./import-mode";
import { describeImportError } from "./world-file";
import {
  type WorldManagement,
  type WorldResult,
  worldUrl,
} from "./world-management";
import "./worlds.css";

export const worldLabel = (row: RegisteredWorld) =>
  row.name ?? "Untitled world";

export function WorldSwitcher() {
  const { worlds, workspace, environment, appUpdate } = useServices();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!worlds)
    return environment.worldName ? (
      <span className="world-name">{environment.worldName}</span>
    ) : null;
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="world-switch"
        aria-label={`Switch worlds, ${environment.worldName ?? "Untitled world"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span>{environment.worldName ?? "Untitled world"}</span>
        <ArrowLeftRight size={14} aria-hidden="true" />
        <span className="visually-hidden">Switch worlds</span>
      </button>
      {open &&
        createPortal(
          <WorldDialog
            close={close}
            worlds={worlds}
            currentId={workspace.worldId}
            guard={appUpdate}
          />,
          document.body,
        )}
    </>
  );
}

function WorldDialog({
  close,
  ...props
}: ChooserProps & { close: () => void; guard: AppUpdate }) {
  const { reloading } = useStore(props.guard.state);
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="world-dialog"
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (props.guard.state.get().reloading) return;
        ref.current?.close();
        close();
      }}
    >
      <header>
        <div>
          <p className="world-eyebrow">Demiurge</p>
          <h1 id={title}>Your worlds</h1>
        </div>
        <button
          type="button"
          className="button"
          aria-label="Close worlds"
          disabled={reloading}
          onClick={() => {
            ref.current?.close();
            close();
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <WorldChooser {...props} />
    </dialog>
  );
}

interface ChooserProps {
  worlds: WorldManagement;
  currentId?: string;
  guard?: AppUpdate;
  navigate?: (href: string) => void;
}

/** Also renders at startup, without opening any world database. */
export function WorldRecovery({
  worlds,
  problem,
}: {
  worlds: WorldManagement;
  problem?: string;
}) {
  return (
    <main className="world-landing">
      <div className="world-landing-inner">
        <p className="world-eyebrow">Demiurge · On this device</p>
        <h1>A place for every world.</h1>
        <p className="world-lede">
          Open a world, begin another, or bring one back.
        </p>
        {problem && (
          <p className="notice notice-error" role="alert">
            {problem}
          </p>
        )}
        <WorldChooser worlds={worlds} />
      </div>
    </main>
  );
}

export function WorldChooser({
  worlds,
  currentId,
  guard,
  navigate = (href) => window.location.assign(href),
}: ChooserProps) {
  const [rows, setRows] = useState<RegisteredWorld[]>([]);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const running = useRef(false);
  const nameId = useId();
  const chooser = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    const result = await worlds.registry.list();
    if (result.isErr()) setProblem(describeStorageError(result.error));
    else {
      setRows(result.value);
      setLoaded(true);
    }
  }, [worlds]);
  const renameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) renameInput.current?.focus();
  }, [editing]);
  // Read committed registry rows on each visit and after another tab resumes.
  useEffect(() => {
    const update = () => {
      void refresh();
    };
    update();
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, [refresh]);
  useEffect(() => {
    if (busy) return;
    if (problem) {
      // A short viewport can hide the error above the recovery action.
      focusRow.current = null;
      chooser.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
      return;
    }
    if (focusRow.current === null) return;
    const row = [
      ...(chooser.current?.querySelectorAll<HTMLElement>("[data-world]") ?? []),
    ].find((element) => element.dataset.world === focusRow.current);
    row?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    focusRow.current = null;
  }, [busy, problem]);
  const run = async (
    action: "import" | (() => WorldResult<RegisteredWorld>),
    leave = false,
  ) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem("");
    setNotice("");
    try {
      const work = async () => {
        if (action === "import") {
          navigate(importUrl(window.location.href, true));
          return true;
        }
        const result = await action();
        if (result.isErr()) {
          setProblem(
            result.error.kind === "world_unavailable"
              ? result.error.message
              : result.error.kind === "invalid_world_file" ||
                  result.error.kind === "unsupported_world_version" ||
                  result.error.kind === "store_not_empty"
                ? describeImportError(result.error)
                : describeStorageError(result.error),
          );
          return false;
        }
        focusRow.current = result.value.id;
        setEditing(null);
        setRemoving(null);
        if (leave) {
          // The recovery page has no workspace guard. Consume a successful
          // creation before enabling the form again during navigation.
          setName("");
          navigate(worldUrl(window.location.href, result.value.id));
          return true;
        }
        if (result.value.id === currentId) {
          if (result.value.state === "removed")
            navigate(worldUrl(window.location.href));
          else window.location.reload();
          return true;
        }
        setNotice(
          result.value.state === "removed"
            ? "World removed. Restore it below whenever you need it."
            : "World saved.",
        );
        return undefined;
      };
      if (guard) {
        const passed = await guard.leave(work);
        if (!passed && guard.state.get().blockedReason)
          setProblem(guard.state.get().blockedReason ?? "");
      } else await work();
      await refresh();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const removeButton = (row: RegisteredWorld) => (
    <button
      type="button"
      className="world-remove"
      disabled={busy}
      onClick={() => {
        setRemoving(row.id);
        setEditing(null);
      }}
    >
      Remove
      <span className="visually-hidden"> {worldLabel(row)}</span>
    </button>
  );
  const confirmRemoval = (row: RegisteredWorld) =>
    removing === row.id && (
      <div className="world-inline">
        <p>
          Remove {worldLabel(row)}{" "}
          {row.state === "initializing"
            ? "from unfinished worlds?"
            : "from the active list?"}{" "}
          All writing and versions stay on this device. You can restore it
          below.
        </p>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void run(() => worlds.remove(row.id))}
        >
          Remove world
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={(event) => {
            setRemoving(null);
            event.currentTarget
              .closest("li")
              ?.querySelector<HTMLButtonElement>(".world-remove")
              ?.focus();
          }}
        >
          Keep world
        </button>
      </div>
    );
  const active = rows.filter((r) => r.state === "active");
  const recoverable = rows.filter((r) => r.state !== "active");
  return (
    <div ref={chooser} className="world-chooser" aria-busy={busy}>
      <p className="world-detail">
        Worlds are stored in this browser. Each keeps its own writing, tabs,
        models and versions.
      </p>
      {problem && (
        <p className="notice notice-error" role="alert" tabIndex={-1}>
          {problem}
        </p>
      )}
      {notice && <output className="world-detail">{notice}</output>}
      {!loaded && !problem && <output>Reading worlds…</output>}
      {loaded && active.length === 0 && (
        <p className="world-detail">
          No active worlds. Create one below or restore a removed world.
        </p>
      )}
      <ul className="world-list" aria-label="Active worlds">
        {active.map((row) => (
          <li key={row.id} data-world={row.id}>
            <div className="world-row">
              <button
                type="button"
                className="world-open"
                disabled={busy || row.id === currentId}
                aria-current={row.id === currentId ? "true" : undefined}
                onClick={() => void run(() => worlds.select(row.id), true)}
              >
                <span>{worldLabel(row)}</span>
                {row.id === currentId && (
                  <>
                    <Check size={15} aria-hidden="true" />
                    <small>Current</small>
                  </>
                )}
              </button>
              <div className="world-row-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(row.id);
                    setNewName(row.name ?? "");
                    setRemoving(null);
                  }}
                >
                  Rename
                  <span className="visually-hidden"> {worldLabel(row)}</span>
                </button>
                {removeButton(row)}
              </div>
            </div>
            {editing === row.id && (
              <form
                className="world-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => worlds.rename(row.id, newName));
                }}
              >
                <label>
                  World name
                  <input
                    ref={renameInput}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                    disabled={busy}
                  />
                </label>
                <button
                  type="submit"
                  className="button"
                  disabled={busy || !newName.trim()}
                >
                  Save name
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    chooser.current
                      ?.querySelector<HTMLButtonElement>(
                        `[data-world="${row.id}"] .world-row-actions button`,
                      )
                      ?.focus();
                  }}
                >
                  Cancel
                </button>
              </form>
            )}
            {confirmRemoval(row)}
          </li>
        ))}
      </ul>
      <form
        className="world-create"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => worlds.create(name), true);
        }}
      >
        <label htmlFor={nameId}>A new world</label>
        <div className="world-create-fields">
          <input
            id={nameId}
            placeholder="Name your world"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={busy}
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={busy || !name.trim()}
          >
            Create world
          </button>
        </div>
      </form>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => void run("import")}
      >
        Import JSON…
      </button>
      {recoverable.length > 0 && (
        <section className="world-recovery">
          <h2>Removed & unfinished</h2>
          <p className="world-detail">
            Nothing here is permanently deleted. Restore keeps the original
            identity and history.
          </p>
          <ul className="world-list" aria-label="Recoverable worlds">
            {recoverable.map((row) => (
              <li key={row.id} data-world={row.id}>
                <div className="world-row">
                  <div className="world-recovery-name">
                    <span>{worldLabel(row)}</span>
                    <small>
                      {row.state === "removed"
                        ? "Removed"
                        : "Creation interrupted"}
                    </small>
                  </div>
                  <div className="world-row-actions">
                    {row.state === "initializing" && removeButton(row)}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          row.state === "removed"
                            ? worlds.restore(row.id)
                            : worlds.recover(row.id),
                        )
                      }
                    >
                      {row.state === "removed" ? "Restore" : "Recover"}
                      <span className="visually-hidden">
                        {" "}
                        {worldLabel(row)}
                      </span>
                    </button>
                  </div>
                </div>
                {row.state === "initializing" && confirmRemoval(row)}
                {row.state === "initializing" && (
                  <p className="world-detail">
                    {row.source === "legacy"
                      ? "Finish registering the original world."
                      : row.creation === "empty"
                        ? "Finish creating this empty world."
                        : "Keep only the contents that reached storage. The file will not be imported again; choose Import JSON to try a fresh copy."}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
