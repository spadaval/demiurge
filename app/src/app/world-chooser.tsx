import { ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RegisteredWorld } from "~/storage/world-registry";
import type { AppUpdate } from "./app-update";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import { importUrl } from "./import-mode";
import { InlineRename } from "./inline-rename";
import { MenuButton, type MenuItem, SEPARATOR, useMenu } from "./menu";
import { closeModal, modalEscape } from "./modal";
import { type Renames, worldKey } from "./renames";
import { SYNC_WORDS } from "./sync-words";
import { Emblem } from "./view-icons";
import { describeImportError } from "./world-file";
import {
  type ServerList,
  type WorldManagement,
  type WorldManagementError,
  type WorldResult,
  worldUrl,
} from "./world-management";
import "./worlds.css";

export const worldLabel = (row: RegisteredWorld) =>
  row.name ?? "Untitled world";

/** The sidebar's title: the world's name, and the menu of the others. */
export function WorldSwitcher() {
  const { worlds, workspace, home, objects, appUpdate } = useServices();
  const name = useStore(home.name) ?? "Untitled world";
  const [open, setOpen] = useState<{
    create?: true;
    problem?: string;
  } | null>(null);
  const [others, setOthers] = useState<readonly RegisteredWorld[]>([]);
  const menu = useMenu();
  const trigger = useRef<HTMLButtonElement>(null);
  if (!worlds)
    return (
      <span className="rail-world">
        <span className="rail-title">{name}</span>
      </span>
    );
  const visit = async (id: string) => {
    const left = await appUpdate.leave(async () => {
      const result = await worlds.select(id);
      if (result.isErr()) {
        setOpen({ problem: describeWorldError(result.error) });
        return false;
      }
      window.location.assign(worldUrl(window.location.href, id));
      return true;
    });
    const blocked = appUpdate.state.get().blockedReason;
    if (!left && blocked) setOpen({ problem: blocked });
  };
  const show = async (control: HTMLElement) => {
    const listed = await worlds.registry.list();
    // Without a list the menu still leads to the dialog, which says why.
    const rows = listed.isOk() ? listed.value : others;
    setOthers(rows);
    menu.openUnder(control, "Worlds", [
      ...rows
        .filter((row) => row.state === "active")
        .map((row) => ({
          label: worldLabel(row),
          checked: row.id === workspace.worldId,
          run: () => {
            if (row.id !== workspace.worldId) void visit(row.id);
          },
        })),
      SEPARATOR,
      { label: "New world…", run: () => setOpen({ create: true }) },
      { label: "Manage worlds…", run: () => setOpen({}) },
    ]);
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="rail-world"
        aria-label={`Switch worlds, ${name}`}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        onClick={(event) => void show(event.currentTarget)}
      >
        <span className="rail-title">{name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {menu.node}
      {open &&
        createPortal(
          <WorldDialog
            close={() => {
              setOpen(null);
              trigger.current?.focus();
            }}
            worlds={worlds}
            currentId={workspace.worldId}
            renames={objects.renames}
            guard={appUpdate}
            create={open.create ?? false}
            initialProblem={open.problem ?? ""}
          />,
          document.body,
        )}
    </>
  );
}

export const describeWorldError = (error: WorldManagementError): string =>
  error.kind === "world_unavailable"
    ? error.message
    : error.kind === "invalid_world_file" ||
        error.kind === "unsupported_world_version" ||
        error.kind === "store_not_empty"
      ? describeImportError(error)
      : describeStorageError(error);

function WorldDialog({
  close,
  create,
  ...props
}: ChooserProps & {
  close: () => void;
  guard: AppUpdate;
  /** Opened to make a world, so its name comes first. */
  create: boolean;
}) {
  const { reloading } = useStore(props.guard.state);
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    ref.current?.showModal();
    if (create)
      ref.current
        ?.querySelector<HTMLInputElement>(".world-create input")
        ?.focus();
  }, [create]);
  const leave = () => {
    closeModal(ref.current);
    close();
  };
  return (
    <dialog
      ref={ref}
      className="dialog world-dialog"
      aria-labelledby={title}
      {...modalEscape(() => {
        if (!props.guard.state.get().reloading) leave();
      })}
    >
      <header className="dialog-head">
        <h1 className="dialog-title" id={title}>
          Worlds
        </h1>
        <button
          type="button"
          className="icon-button"
          aria-label="Close worlds"
          title="Close"
          disabled={reloading}
          onClick={leave}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="dialog-body">
        <WorldChooser {...props} />
      </div>
    </dialog>
  );
}

interface ChooserProps {
  worlds: WorldManagement;
  initialProblem?: string;
  currentId?: string;
  /** Keeps a name typed here after the chooser closes. */
  renames?: Renames;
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
        <Emblem size={32} />
        <h1 className="page-title">Your worlds</h1>
        <WorldChooser worlds={worlds} initialProblem={problem ?? ""} />
      </div>
    </main>
  );
}

export function WorldChooser({
  worlds,
  initialProblem = "",
  currentId,
  renames,
  guard,
  navigate = (href) => window.location.assign(href),
}: ChooserProps) {
  const [rows, setRows] = useState<RegisteredWorld[]>([]);
  const [problem, setProblem] = useState(initialProblem);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  /** The row the writer chose Rename for; another comes back by itself. */
  const asked = useRef<string | null>(null);
  const running = useRef(false);
  const chooser = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    const result = await worlds.registry.list();
    if (result.isErr()) setProblem(describeStorageError(result.error));
    else {
      setRows(result.value);
      setLoaded(true);
      const left = result.value.find(
        (row) =>
          row.state === "active" &&
          typeof renames?.peek(worldKey(row.id))?.state.get().to === "string",
      );
      if (left) setEditing((now) => now ?? left.id);
    }
  }, [worlds, renames]);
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
      // A name being edited keeps the focus: it is where the retry is made.
      focusRow.current = null;
      if (!chooser.current?.querySelector(".inline-rename"))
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
    // A new name leaves nothing, and is itself the unfinished work that
    // leaving would wait for.
    guarded = true,
  ): Promise<string | null> => {
    if (running.current) return "Another change is still running.";
    running.current = true;
    let refused: string | null = null;
    const refuse = (text: string) => {
      refused = text;
      setProblem(text);
    };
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
          refuse(describeWorldError(result.error));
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
          else return undefined;
          return true;
        }
        setNotice(
          result.value.state === "removed"
            ? `${worldLabel(result.value)} was removed. It can be restored below.`
            : "",
        );
        return undefined;
      };
      if (guard && guarded) {
        const passed = await guard.leave(work);
        if (!passed && guard.state.get().blockedReason)
          refuse(guard.state.get().blockedReason ?? "");
      } else await work();
      await refresh();
    } finally {
      running.current = false;
      setBusy(false);
    }
    return refused;
  };
  /** The question goes under its row, where the menu that asked was. */
  const confirmRemoval = (row: RegisteredWorld) =>
    removing === row.id && (
      <div className="world-confirm">
        <p>
          Remove {worldLabel(row)}? Its writing and versions stay on this
          device, and you can restore it.
        </p>
        <button
          type="button"
          className="button button-ghost"
          disabled={busy}
          onClick={(event) => {
            const actions = event.currentTarget
              .closest("li")
              ?.querySelector<HTMLButtonElement>("[aria-haspopup]");
            setRemoving(null);
            actions?.focus();
          }}
        >
          Cancel
        </button>
        <button
          ref={(button) => button?.focus()}
          type="button"
          className="button button-danger-solid"
          disabled={busy}
          onClick={() => void run(() => worlds.remove(row.id))}
        >
          Remove world
        </button>
      </div>
    );
  const askToRemove = (row: RegisteredWorld): MenuItem => ({
    label: "Remove…",
    danger: true,
    run: () => {
      setRemoving(row.id);
      setEditing(null);
    },
  });
  /** What is on the server and not here; nothing where a site has none. */
  const [remote, setRemote] = useState<ServerList>({ kind: "unavailable" });
  useEffect(() => {
    let left = false;
    // Asked again whenever the worlds here change.
    if (loaded && rows)
      void worlds.server?.list().then((list) => {
        if (!left) setRemote(list);
      });
    return () => {
      left = true;
    };
  }, [worlds, rows, loaded]);
  const active = rows.filter((r) => r.state === "active");
  const recoverable = rows.filter((r) => r.state !== "active");
  return (
    <div ref={chooser} className="world-chooser" aria-busy={busy}>
      {problem && (
        <p className="world-problem" role="alert" tabIndex={-1}>
          {problem}
        </p>
      )}
      {notice && <output className="world-detail">{notice}</output>}
      {!loaded && !problem && (
        <output className="world-detail">Reading worlds…</output>
      )}
      <ul className="world-list" aria-label="Worlds">
        {active.map((row) => (
          <li key={row.id} data-world={row.id}>
            <div
              className="world-row"
              data-current={row.id === currentId || undefined}
            >
              {editing === row.id ? (
                <InlineRename
                  name={row.name ?? ""}
                  placeholder="Untitled world"
                  label={`Name of ${worldLabel(row)}`}
                  {...(renames ? { rename: renames.of(worldKey(row.id)) } : {})}
                  takeFocus={asked.current === row.id}
                  onSave={(next) =>
                    run(() => worlds.rename(row.id, next), false, false)
                  }
                  onClose={() => {
                    setEditing(null);
                    chooser.current
                      ?.querySelector<HTMLButtonElement>(
                        `[data-world="${row.id}"] [aria-haspopup]`,
                      )
                      ?.focus();
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="world-open"
                  disabled={busy || row.id === currentId}
                  aria-current={row.id === currentId ? "true" : undefined}
                  onClick={() => void run(() => worlds.select(row.id), true)}
                >
                  <span className="rail-title">{worldLabel(row)}</span>
                  {row.id === currentId && (
                    <span className="count">Open now</span>
                  )}
                </button>
              )}
              <MenuButton
                label={`Actions for ${worldLabel(row)}`}
                disabled={busy}
                items={() => [
                  {
                    label: "Rename",
                    run: () => {
                      asked.current = row.id;
                      setEditing(row.id);
                      setRemoving(null);
                    },
                  },
                  askToRemove(row),
                ]}
              />
            </div>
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
        <input
          aria-label="Name of the new world"
          placeholder="Name a new world"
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
          Create
        </button>
      </form>
      <p className="world-detail">
        Worlds are kept in this browser. To bring one from a file,{" "}
        <button
          type="button"
          className="text-action"
          disabled={busy}
          onClick={() => void run("import")}
        >
          import it
        </button>
        .
      </p>
      {remote.kind !== "unavailable" &&
        !(remote.kind === "worlds" && remote.worlds.length === 0) && (
          <section>
            <h2 className="section-title">{SYNC_WORDS.serverWorlds}</h2>
            {remote.kind === "worlds" ? (
              <>
                <ul className="world-list" aria-label={SYNC_WORDS.serverWorlds}>
                  {remote.worlds.map((world) => (
                    <li key={world.world}>
                      <div className="world-row">
                        <span className="world-name rail-title">
                          {world.name}
                        </span>
                        <button
                          type="button"
                          className="button button-small"
                          disabled={busy}
                          aria-label={`${SYNC_WORDS.open}: ${world.name}`}
                          onClick={() =>
                            void run(
                              () =>
                                worlds.server?.open(world) ??
                                Promise.reject(new Error("no server")),
                              true,
                            )
                          }
                        >
                          {SYNC_WORDS.open}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="world-detail">{SYNC_WORDS.serverHint}</p>
              </>
            ) : remote.kind === "signed_out" ? (
              <p className="world-detail">
                {SYNC_WORDS.serverSignIn}{" "}
                <button
                  type="button"
                  className="text-action"
                  disabled={busy}
                  onClick={() => void worlds.server?.signIn()}
                >
                  {SYNC_WORDS.signIn}
                </button>
              </p>
            ) : (
              <p className="world-detail">{remote.message}</p>
            )}
          </section>
        )}
      {recoverable.length > 0 && (
        <section>
          <h2 className="section-title">Removed</h2>
          <ul className="world-list" aria-label="Removed worlds">
            {recoverable.map((row) => (
              <li key={row.id} data-world={row.id}>
                <div className="world-row">
                  <span className="world-name rail-title">
                    {worldLabel(row)}
                  </span>
                  <button
                    type="button"
                    className="button button-small button-ghost"
                    disabled={busy}
                    aria-label={`${row.state === "removed" ? "Restore" : "Recover"} ${worldLabel(row)}`}
                    onClick={() =>
                      void run(() =>
                        row.state === "removed"
                          ? worlds.restore(row.id)
                          : worlds.recover(row.id),
                      )
                    }
                  >
                    {row.state === "removed" ? "Restore" : "Recover"}
                  </button>
                  {row.state === "initializing" && (
                    <MenuButton
                      label={`Actions for ${worldLabel(row)}`}
                      disabled={busy}
                      items={() => [askToRemove(row)]}
                    />
                  )}
                </div>
                {row.state === "initializing" && (
                  <p className="world-detail">
                    {row.source === "legacy"
                      ? "Not finished: this is the original world, still to be registered."
                      : row.creation === "empty"
                        ? "Not finished: creating this empty world was interrupted."
                        : "Not finished: its import was interrupted. Recover keeps what reached storage; for a fresh copy, import the file again."}
                  </p>
                )}
                {row.state === "initializing" && confirmRemoval(row)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
