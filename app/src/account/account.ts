/**
 * Who is signed in on this device, for Settings. The app works the same
 * without an account; only what is stored on the server needs one.
 *
 * Nothing here is kept: the server is asked when Settings opens.
 */
import { createStore, type Store } from "~/workspace/store";
import { ACCOUNT_PATH, signInUrl, signOutUrl } from "./protocol";

export type AccountState =
  /** Not asked yet, or asking for the first time. */
  | { readonly kind: "unknown" }
  /** This site has no accounts, or none it could tell of. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "signed_out" }
  | { readonly kind: "signed_in"; readonly email: string }
  /** There are accounts here, but the server can't be reached now. */
  | { readonly kind: "offline" }
  | { readonly kind: "problem"; readonly message: string };

export interface Account {
  readonly state: Store<AccountState>;
  /** Asks the server who is signed in. */
  check(): Promise<void>;
  /** Both leave the page, and come back to the app. */
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export interface AccountOptions {
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The address of the page. */
  readonly here: () => string;
  readonly go: (url: string) => void;
  /** Saves what is unsaved, before the page is left. */
  readonly save: () => Promise<unknown>;
}

async function read(response: Response): Promise<AccountState> {
  // Access answers a signed-out call by sending it to its sign-in page.
  if (
    response.type === "opaqueredirect" ||
    (response.status >= 300 && response.status < 400) ||
    response.status === 401
  )
    return { kind: "signed_out" };
  // No Worker behind the app, or one that isn't set up for accounts.
  if (response.status === 404 || response.status === 503)
    return { kind: "unavailable" };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // A plain file server may answer every address with the app itself.
    return response.ok
      ? { kind: "unavailable" }
      : {
          kind: "problem",
          message: `The server answered with an error (${response.status}).`,
        };
  }
  const said = (key: string): string | null => {
    const value: unknown =
      typeof body === "object" && body !== null ? Reflect.get(body, key) : null;
    return typeof value === "string" ? value : null;
  };
  const email = said("email");
  if (response.ok && email !== null) return { kind: "signed_in", email };
  return {
    kind: "problem",
    message: `The server answered: ${said("error") ?? response.status}`,
  };
}

export function createAccount(options: AccountOptions): Account {
  const state = createStore<AccountState>({ kind: "unknown" });
  let latest = 0;
  const leave = async (url: string) => {
    await options.save();
    options.go(url);
  };
  return {
    state,
    async check() {
      const asked = ++latest;
      let next: AccountState;
      try {
        next = await read(
          await options.fetch(ACCOUNT_PATH, {
            credentials: "same-origin",
            redirect: "manual",
            cache: "no-store",
          }),
        );
      } catch {
        // Whether this site has accounts at all is known only if it said so.
        const { kind } = state.get();
        next =
          kind === "unknown" || kind === "unavailable"
            ? { kind: "unavailable" }
            : { kind: "offline" };
      }
      if (asked === latest) state.set(next);
    },
    signIn: () => leave(signInUrl(options.here())),
    signOut: () => leave(signOutUrl(options.here())),
  };
}

/** For a world with no server behind it: the demo, and tests. */
export const noAccount: Account = {
  state: createStore<AccountState>({ kind: "unavailable" }),
  check: async () => undefined,
  signIn: async () => undefined,
  signOut: async () => undefined,
};
