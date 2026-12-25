/**
 * Sync for the open world: the sidebar's icon, and its part of Settings,
 * Worlds, with what two devices wrote in one place. The words are in
 * `sync-words.ts`.
 */
import { Link } from "@tanstack/react-router";
import { Cloud, CloudAlert, CloudCheck, CloudOff } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { RegisteredWorld } from "~/storage/world-registry";
import { useServices, useStore } from "./hooks";
import { useStorageAtRisk } from "./storage-notice";
import type { ShownConflict, SyncStatus } from "./sync";
import { placeOf, SYNC_WORDS, statusHint, statusTitle } from "./sync-words";
import { CONFLICTS_KEY } from "./undo";
import "./sync.css";

const icon = { size: 16, "aria-hidden": true } as const;

const ICONS: Record<SyncStatus["kind"], typeof Cloud> = {
  synced: CloudCheck,
  syncing: Cloud,
  offline: CloudOff,
  signed_out: CloudAlert,
  waiting: Cloud,
  paused: CloudOff,
  attention: CloudAlert,
};

/** In the sidebar's foot, only for a world that syncs. */
export function SyncIcon() {
  const { sync } = useServices();
  const { mode, status } = useStore(sync.state);
  const conflicts = useStore(sync.conflicts).length;
  if (mode !== "on") return null;
  const Icon = ICONS[status.kind];
  const title = statusTitle(status);
  return (
    <Link
      to="/settings"
      search={{ section: "worlds" }}
      className="icon-button"
      aria-label={
        conflicts > 0
          ? `Sync: ${title}, ${conflicts} written in two places`
          : `Sync: ${title}`
      }
      title={title}
      data-sync={status.kind}
    >
      <Icon {...icon} />
      {conflicts > 0 && (
        <span className="rail-count" aria-hidden="true">
          {conflicts}
        </span>
      )}
    </Link>
  );
}

/** The open world's place in the list of worlds: how its sync goes, and the
 * controls for it. */
export function OpenWorldSync({ here }: { here: RegisteredWorld | undefined }) {
  const { account, sync, worldFile } = useServices();
  const { mode, status, onServer, historyArriving, requestsLate } = useStore(
    sync.state,
  );
  const who = useStore(account.state).kind;
  const [busy, setBusy] = useState(false);
  // A world that doesn't sync can have some too, from bringing one version's
  // changes into another.
  useEffect(() => void sync.look(), [sync]);
  const expired = status.kind === "signed_out";
  useEffect(() => {
    // The line above the list then offers to sign in.
    if (mode === "on" && expired) void account.check();
  }, [account, mode, expired]);
  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    await what();
    setBusy(false);
  };
  // Offered only once the API itself has answered: a site without one can
  // still send everybody to sign in.
  const usable =
    sync.possible && (who === "signed_in" || mode !== "none" || !!here?.sync);
  const place = placeOf(here);
  const atRisk = useStorageAtRisk();
  const ofSync =
    mode === "on"
      ? [
          statusHint(status),
          !onServer && status.kind !== "syncing" ? SYNC_WORDS.unfinished : null,
          historyArriving ? SYNC_WORDS.historyArriving : null,
          requestsLate ? SYNC_WORDS.requestsLate : null,
        ]
      : !usable
        ? []
        : sync.refusal !== null
          ? [sync.refusal]
          : mode === "off"
            ? [place.hint, who === "signed_out" ? SYNC_WORDS.signInFirst : null]
            : [];
  const hints = [atRisk ? SYNC_WORDS.atRisk : null, ...ofSync];
  return (
    <>
      <div aria-live="polite">
        <p>
          {worldFile.importBlocked === "demo"
            ? SYNC_WORDS.demo
            : mode === "on"
              ? `${onServer ? SYNC_WORDS.onBoth : SYNC_WORDS.onlyHere} · ${statusTitle(status)}`
              : [place.where, mode === "off" ? SYNC_WORDS.offHere : null]
                  .filter(Boolean)
                  .join(" · ")}
        </p>
        {hints.map(
          (hint) =>
            hint && (
              <p key={hint} className="field-hint">
                {hint}
              </p>
            ),
        )}
      </div>
      {mode === "on" ? (
        <div className="settings-world-controls">
          {who !== "signed_out" && (
            <button
              type="button"
              className="button button-small"
              disabled={busy || status.kind === "syncing"}
              onClick={() => void act(sync.now)}
            >
              {SYNC_WORDS.syncNow}
            </button>
          )}
          <button
            type="button"
            className="button button-small button-ghost"
            {...(onServer ? { title: SYNC_WORDS.turnOffHint } : {})}
            onClick={() => void sync.turnOff()}
          >
            {SYNC_WORDS.turnOff}
          </button>
        </div>
      ) : (
        usable &&
        sync.refusal === null &&
        who !== "signed_out" && (
          <div className="settings-world-controls">
            <button
              type="button"
              className="button button-small button-ghost"
              disabled={busy}
              onClick={() => void act(sync.turnOn)}
            >
              {SYNC_WORDS.turnOn}
            </button>
          </div>
        )
      )}
    </>
  );
}

/** Under the list: what stopped the open world's sync, and what was written in
 * two places. */
export function OpenWorldNotes() {
  const { sync } = useServices();
  const { problem } = useStore(sync.state);
  const conflicts = useStore(sync.conflicts);
  const settled = useStore(sync.settled);
  return (
    <>
      {problem !== null && (
        <p className="settings-outcome settings-problem" role="alert">
          {problem}
        </p>
      )}
      {(conflicts.length > 0 || settled !== null) && <Conflicts />}
    </>
  );
}

function Conflicts() {
  const { sync, undo } = useServices();
  const conflicts = useStore(sync.conflicts);
  const settled = useStore(sync.settled);
  const note = useStore(undo.notes).get(CONFLICTS_KEY);
  const working = useStore(undo.working) !== null;
  return (
    <>
      <h3 className="section-title">{SYNC_WORDS.conflicts}</h3>
      <p className="field-hint">
        {conflicts.length > 0
          ? `${SYNC_WORDS.conflictsIntro} ${SYNC_WORDS.conflictsReturn}`
          : SYNC_WORDS.noConflicts}
      </p>
      {note && (
        <div className="sync-note">
          <output className={note.kind === "problem" ? "settings-problem" : ""}>
            {note.text}
          </output>
          {settled !== null && (
            <button
              type="button"
              className="button button-small button-ghost"
              disabled={working}
              onClick={() => void sync.toggleSettled()}
            >
              {note.text === SYNC_WORDS.takenBack
                ? SYNC_WORDS.redo
                : SYNC_WORDS.undo}
            </button>
          )}
        </div>
      )}
      {conflicts.map((conflict) => (
        <ConflictCard key={conflict.id} conflict={conflict} busy={working} />
      ))}
    </>
  );
}

function ConflictCard({
  conflict,
  busy,
}: {
  conflict: ShownConflict;
  busy: boolean;
}) {
  const { sync } = useServices();
  const title = useId();
  const { name, kind, label, now, texts } = conflict;
  return (
    <article className="settings-card sync-conflict" aria-labelledby={title}>
      <header id={title}>
        <strong>{name}</strong>
        <span className="field-hint">
          {[kind, label].filter((part) => part && part !== name).join(" · ")}
        </span>
      </header>
      <section>
        <h4 className="field-hint">{SYNC_WORDS.inPlace}</h4>
        <p>{now ?? SYNC_WORDS.placeGone}</p>
        <button
          type="button"
          className="button button-small"
          disabled={busy}
          onClick={() => void sync.settle(conflict, null)}
        >
          {now === null ? SYNC_WORDS.dismiss : SYNC_WORDS.keep}
        </button>
      </section>
      {texts.map(({ text, said }, index) => (
        // The list has no order of its own, and two texts can say the same.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <section key={index}>
          <h4 className="field-hint">{SYNC_WORDS.other}</h4>
          <p>{said}</p>
          {now !== null && (
            <button
              type="button"
              className="button button-small"
              disabled={busy}
              onClick={() => void sync.settle(conflict, text)}
            >
              {SYNC_WORDS.take}
            </button>
          )}
        </section>
      ))}
    </article>
  );
}
