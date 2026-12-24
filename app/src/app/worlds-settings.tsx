/**
 * Settings, Worlds: who is signed in, every world with where it lives, and
 * the files a world goes out and comes in by. The open world's sync is in
 * `sync-settings.tsx`. Making, renaming and removing worlds is in the
 * chooser (`world-chooser.tsx`).
 */
import { Download, Upload } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { RegisteredWorld } from "~/storage/world-registry";
import type { ListedWorld } from "~/sync/protocol";
import { createStore } from "~/workspace/store";
import { AccountLine } from "./account-settings";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import { ManuscriptDownload } from "./manuscript-download";
import { OpenWorldNotes, OpenWorldSync } from "./sync-settings";
import { placeOf, SYNC_WORDS } from "./sync-words";
import { worldLabel } from "./world-chooser";
import { describeExportError } from "./world-file";
import {
  describeWorldError,
  type ServerList,
  type ServerWorlds,
  type Turning,
  worldUrl,
} from "./world-management";

const icon = { size: 16, "aria-hidden": true } as const;

const NOTHING_TURNING = createStore<ReadonlyMap<string, Turning>>(new Map());

/** A message can be out of view of the button it answers. */
const bringIntoView = (element: HTMLElement | null) =>
  element?.scrollIntoView({ block: "nearest" });

export function WorldsSettings({
  visible,
  problem,
  onProblem,
}: {
  visible: boolean;
  /** Why a world couldn't be opened. */
  problem: string | null;
  onProblem: (problem: string | null) => void;
}) {
  const { appUpdate } = useServices();
  const said = useStore(appUpdate.state).blockedReason ?? problem;
  return (
    <>
      <AccountLine />
      <WorldList visible={visible} onProblem={onProblem} />
      {said && (
        <p
          key={said}
          ref={bringIntoView}
          className="settings-outcome settings-problem"
          role="alert"
        >
          {said}
        </p>
      )}
      <OpenWorldNotes />
      <Files />
    </>
  );
}

function WorldList({
  visible,
  onProblem,
}: {
  visible: boolean;
  onProblem: (problem: string | null) => void;
}) {
  const { account, appUpdate, home, sync, workspace, worlds } = useServices();
  const name = useStore(home.name) ?? "Untitled world";
  const signedIn = useStore(account.state).kind === "signed_in";
  const { mode, status } = useStore(sync.state);
  const synced = status.kind === "synced";
  const [rows, setRows] = useState<readonly RegisteredWorld[]>([]);
  const [unread, setUnread] = useState<string | null>(null);
  const [server, setServer] = useState<ServerList>({ kind: "unavailable" });
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ world: string; why: string } | null>(
    null,
  );
  const read = useRef(async () => {});
  // Turning sync on or off changes where the open world lives, which is
  // written down by the time it has synced.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!visible || !worlds) return;
    let left = false;
    const readAll = async () => {
      const listed = await worlds.registry.list();
      if (left) return;
      if (listed.isOk()) setRows(listed.value);
      setUnread(listed.isErr() ? describeStorageError(listed.error) : null);
      const there = await worlds.server?.list();
      if (!left && there) setServer(there);
    };
    read.current = readAll;
    void readAll();
    const again = () => void readAll();
    window.addEventListener("focus", again);
    return () => {
      left = true;
      window.removeEventListener("focus", again);
    };
  }, [visible, worlds, signedIn, mode, synced]);

  const visit = (id: string) =>
    appUpdate.leave(async () => {
      const selected = await worlds?.select(id);
      if (!selected) return false;
      if (selected.isErr()) {
        onProblem(describeWorldError(selected.error));
        return false;
      }
      window.location.assign(worldUrl(window.location.href, id));
      return true;
    });
  const open = async (id: string) => {
    onProblem(null);
    await visit(id);
  };
  /** Brought here first, while Settings can say how that goes. */
  const bring = async (world: ListedWorld) => {
    if (!worlds?.server) return;
    onProblem(null);
    setFailed(null);
    setOpening(world.world);
    const made = await worlds.server.open(world);
    if (made.isErr())
      setFailed({ world: world.world, why: describeWorldError(made.error) });
    else {
      // It is here from now on, even if something holds this page.
      const listed = await worlds.registry.list();
      if (listed.isOk()) setRows(listed.value);
      await visit(made.value.id);
    }
    setOpening(null);
  };

  const here = new Set(rows.map((row) => row.sync?.world));
  const others = rows.filter(
    (row) => row.state === "active" && row.id !== workspace.worldId,
  );
  const canTurnOn =
    signedIn &&
    ((sync.possible && sync.refusal === null && mode === "none") ||
      (worlds?.server !== undefined && others.some((row) => !row.sync?.on)));
  const there =
    server.kind === "worlds"
      ? server.worlds.filter(({ world }) => !here.has(world))
      : [];
  return (
    <>
      <ul className="settings-card settings-worlds" aria-label="Worlds">
        <li aria-current="true">
          <div className="settings-world-name">
            <strong>{name}</strong>
            <span className="count">Open now</span>
          </div>
          <OpenWorldSync
            here={rows.find((row) => row.id === workspace.worldId)}
          />
        </li>
        {others.map((row) => (
          <li key={row.id}>
            <strong className="settings-world-name">{worldLabel(row)}</strong>
            <ClosedWorldSync
              row={row}
              server={worlds?.server}
              signedIn={signedIn}
              changed={() => void read.current()}
            >
              {(busy) => (
                <button
                  type="button"
                  className="button button-small"
                  aria-label={`Open ${worldLabel(row)}`}
                  disabled={busy || opening !== null}
                  onClick={() => void open(row.id)}
                >
                  Open
                </button>
              )}
            </ClosedWorldSync>
          </li>
        ))}
        {there.map((world) => (
          <li key={world.world}>
            <strong className="settings-world-name">{world.name}</strong>
            <div aria-live="polite">
              <p>{SYNC_WORDS.onlyThere}</p>
              {failed?.world === world.world && (
                <p className="settings-problem">{failed.why}</p>
              )}
            </div>
            <div className="settings-world-controls">
              <button
                type="button"
                className="button button-small"
                aria-label={`Open ${world.name}`}
                disabled={opening !== null}
                onClick={() => void bring(world)}
              >
                {opening === world.world ? SYNC_WORDS.opening : "Open"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {canTurnOn && (
        <p className="settings-note field-hint">{SYNC_WORDS.consent}</p>
      )}
      {(mode !== "none" || rows.some((row) => row.sync?.on)) && (
        <p className="settings-note field-hint">{SYNC_WORDS.notSynced}</p>
      )}
      {unread && <p className="settings-outcome settings-problem">{unread}</p>}
      {server.kind === "problem" && (
        <p className="settings-note field-hint">{SYNC_WORDS.unlisted}</p>
      )}
    </>
  );
}

/** Where a world that isn't open lives, and its controls, with `children`
 * last among them. */
function ClosedWorldSync({
  row,
  server,
  signedIn,
  changed,
  children,
}: {
  row: RegisteredWorld;
  server: ServerWorlds | undefined;
  signedIn: boolean;
  /** The registry says something else now. */
  changed: () => void;
  /** The way to open it, which waits while it is being sent. */
  children: (busy: boolean) => ReactNode;
}) {
  const turning = useStore(server?.turning ?? NOTHING_TURNING).get(row.id);
  const busy = turning?.kind === "busy";
  const on = row.sync?.on === true;
  const { where, status, hint } = placeOf(row);
  const turn = async () => {
    await (on ? server?.turnOff(row.id) : server?.turnOn(row.id));
    changed();
  };
  return (
    <>
      <div aria-live="polite">
        <p>
          {busy && !on
            ? SYNC_WORDS.turningOn
            : [where, status].filter(Boolean).join(" · ")}
        </p>
        {hint && !busy && <p className="field-hint">{hint}</p>}
        {turning?.kind === "problem" && (
          <p className="settings-problem">{turning.message}</p>
        )}
      </div>
      <div className="settings-world-controls">
        {server && (on || signedIn) && (
          <button
            type="button"
            className="button button-small button-ghost"
            aria-label={`${on ? SYNC_WORDS.turnOff : SYNC_WORDS.turnOn}: ${worldLabel(row)}`}
            disabled={busy}
            onClick={() => void turn()}
          >
            {on ? SYNC_WORDS.turnOff : SYNC_WORDS.turnOn}
          </button>
        )}
        {children(busy)}
      </div>
    </>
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

/** Every way out of the open world, and the way in for a backup. */
function Files() {
  const { worldFile } = useServices();
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(true);
  const historyLabel = useId();
  const historyNote = useId();
  const [outcome, setOutcome] = useState<{
    problem: boolean;
    text: string;
  } | null>(null);

  const exportWorld = async () => {
    setBusy(true);
    setOutcome(null);
    const exported = await worldFile.export({ history });
    setBusy(false);
    if (exported.isErr())
      return setOutcome({
        problem: true,
        text: describeExportError(exported.error),
      });
    download(exported.value.name, exported.value.text);
    setOutcome({
      problem: false,
      text: `Exported as ${exported.value.name}.`,
    });
  };

  return (
    <>
      <div className="section-title">
        <h3>Files</h3>
        <span className="field-hint">From the open world</span>
      </div>
      <div className="settings-card">
        <ManuscriptDownload inSettings />
        <div className="settings-line">
          <div>
            <strong>Backup</strong>
            <p className="field-hint">
              Everything in the world. Model connections and keys are never in
              it.
            </p>
          </div>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void exportWorld()}
          >
            <Download {...icon} />
            Export as JSON
          </button>
          {outcome && (
            <p
              className={
                outcome.problem
                  ? "settings-wide settings-problem"
                  : "settings-wide field-hint"
              }
              role={outcome.problem ? "alert" : "status"}
            >
              {outcome.text}
            </p>
          )}
        </div>
        {/* The whole line is its target. */}
        <label className="settings-line settings-check">
          <span>
            <strong id={historyLabel}>Include the history in the backup</strong>
            <span className="field-hint" id={historyNote}>
              {history
                ? "It can hold text you have deleted, so leave it out of a file you mean to share."
                : "The file holds only the version that is open."}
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
                : "Opens as a new world."}
            </p>
          </div>
          <button
            type="button"
            className="button"
            disabled={busy || worldFile.importBlocked !== null}
            onClick={() => worldFile.openImport()}
          >
            <Upload {...icon} />
            Import JSON…
          </button>
        </div>
      </div>
    </>
  );
}
