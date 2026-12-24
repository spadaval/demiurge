/**
 * Settings, Sync: turning it on and off for this world, how it is going, and
 * what two devices wrote in one place. Its words are in `sync-words.ts`.
 */
import { Link } from "@tanstack/react-router";
import {
  Cloud,
  CloudAlert,
  CloudCheck,
  CloudOff,
  LogIn,
  RefreshCw,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useServices, useStore } from "./hooks";
import type { ShownConflict, SyncStatus } from "./sync";
import { SYNC_WORDS, statusHint, statusTitle } from "./sync-words";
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
      search={{ section: "sync" }}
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

export function SyncSettings({ signIn }: { signIn: () => void }) {
  const { account, sync } = useServices();
  const { mode, status, historyArriving, problem } = useStore(sync.state);
  const conflicts = useStore(sync.conflicts);
  const settled = useStore(sync.settled);
  const who = useStore(account.state).kind;
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mode === "on") void sync.look();
  }, [sync, mode]);
  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    await what();
    setBusy(false);
  };
  return (
    <>
      <h3 className="section-title">{SYNC_WORDS.heading}</h3>
      <div className="settings-card">
        {mode === "on" ? (
          <>
            <div className="settings-line" aria-live="polite">
              <div>
                <strong>{statusTitle(status)}</strong>
                <p className="field-hint">{statusHint(status)}</p>
                {historyArriving && (
                  <p className="field-hint">{SYNC_WORDS.historyArriving}</p>
                )}
              </div>
              {status.kind === "signed_out" ? (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => void act(account.signIn)}
                >
                  <LogIn {...icon} />
                  {SYNC_WORDS.signIn}
                </button>
              ) : (
                <button
                  type="button"
                  className="button"
                  disabled={busy || status.kind === "syncing"}
                  onClick={() => void act(sync.now)}
                >
                  <RefreshCw {...icon} />
                  {SYNC_WORDS.syncNow}
                </button>
              )}
            </div>
            <div className="settings-line">
              <div>
                <strong>{SYNC_WORDS.turnOffTitle}</strong>
                <p className="field-hint">{SYNC_WORDS.turnOffHint}</p>
              </div>
              <button
                type="button"
                className="button"
                onClick={() => void sync.turnOff()}
              >
                {SYNC_WORDS.turnOff}
              </button>
            </div>
          </>
        ) : (
          <div className="settings-line">
            <div>
              <strong>
                {mode === "off"
                  ? SYNC_WORDS.turnedOffTitle
                  : SYNC_WORDS.offTitle}
              </strong>
              <p className="field-hint">
                {sync.refusal ??
                  (mode === "off" ? SYNC_WORDS.turnedOff : SYNC_WORDS.consent)}
              </p>
              {sync.refusal === null && who === "signed_out" && (
                <p className="field-hint">{SYNC_WORDS.signInFirst}</p>
              )}
            </div>
            {sync.refusal !== null ? null : who === "signed_out" ? (
              <button type="button" className="button" onClick={signIn}>
                {SYNC_WORDS.signIn}
              </button>
            ) : (
              <button
                type="button"
                className="button button-primary"
                disabled={busy}
                onClick={() => void act(sync.turnOn)}
              >
                {mode === "off" ? SYNC_WORDS.turnOnAgain : SYNC_WORDS.turnOn}
              </button>
            )}
          </div>
        )}
      </div>
      {problem !== null && (
        <p className="settings-outcome settings-problem" role="alert">
          {problem}
        </p>
      )}
      {mode !== "none" && (
        <p className="settings-outcome field-hint">{SYNC_WORDS.notSynced}</p>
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
