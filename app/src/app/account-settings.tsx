/** Settings, Account: who is signed in here, and the way in and out. */
import { LogIn, LogOut, RotateCw } from "lucide-react";
import { useState } from "react";
import { useServices, useStore } from "./hooks";

const icon = { size: 16, "aria-hidden": true } as const;

export function AccountSettings() {
  const { account } = useServices();
  const state = useStore(account.state);
  // Until the page is gone, or the browser asked and the writer stayed.
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    await what();
    setBusy(false);
  };
  if (state.kind === "unknown" || state.kind === "unavailable")
    return <output className="field-hint">Checking who is signed in…</output>;
  const [name, about] =
    state.kind === "signed_in"
      ? [
          state.email,
          "You are signed in. Your worlds are still only on this device: nothing is stored in your account yet.",
        ]
      : state.kind === "signed_out"
        ? [
            "Not signed in",
            "Everything here works without an account, and your worlds stay on this device.",
          ]
        : state.kind === "offline"
          ? [
              "Can’t reach the server",
              "You can go on writing. Try again when you are back online.",
            ]
          : ["Can’t tell who is signed in", state.message];
  return (
    <div className="settings-card">
      <div className="settings-line" aria-live="polite">
        <div>
          <strong>{name}</strong>
          <p className="field-hint">{about}</p>
        </div>
        {state.kind === "signed_in" ? (
          <button
            type="button"
            className="button"
            disabled={busy}
            title="Sign out in this browser and everywhere else"
            onClick={() => void act(account.signOut)}
          >
            <LogOut {...icon} />
            Sign out
          </button>
        ) : state.kind === "signed_out" ? (
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => void act(account.signIn)}
          >
            <LogIn {...icon} />
            Sign in
          </button>
        ) : (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void act(account.check)}
          >
            <RotateCw {...icon} />
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
