/** The first line of Settings, Worlds: who is signed in, and the way in or out. */
import { useState } from "react";
import { useServices, useStore } from "./hooks";

/** Nothing on a site without accounts. */
export function AccountLine() {
  const { account } = useServices();
  const state = useStore(account.state);
  // Until the page is gone, or the browser asked and the writer stayed.
  const [busy, setBusy] = useState(false);
  if (state.kind === "unavailable") return null;
  if (state.kind === "unknown")
    return (
      <output className="settings-account field-hint">
        Checking who is signed in…
      </output>
    );
  const [name, about, label, act] =
    state.kind === "signed_in"
      ? [state.email, null, "Sign out", account.signOut]
      : state.kind === "signed_out"
        ? [
            "Not signed in",
            "Sign in to use a world on your other devices.",
            "Sign in",
            account.signIn,
          ]
        : state.kind === "offline"
          ? [
              "Can’t reach the server",
              "You can go on writing.",
              "Try again",
              account.check,
            ]
          : [
              "Can’t tell who is signed in",
              state.message,
              "Try again",
              account.check,
            ];
  return (
    <div className="settings-account" aria-live="polite">
      <div>
        <strong>{name}</strong>
        {about && <p className="field-hint">{about}</p>}
      </div>
      <button
        type="button"
        className={
          state.kind === "signed_out"
            ? "button button-small button-primary"
            : "button button-small button-ghost"
        }
        disabled={busy}
        {...(state.kind === "signed_in"
          ? { title: "Sign out in this browser and everywhere else" }
          : {})}
        onClick={async () => {
          setBusy(true);
          await act();
          setBusy(false);
        }}
      >
        {label}
      </button>
    </div>
  );
}
