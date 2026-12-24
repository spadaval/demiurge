/**
 * What the app and the Worker say to each other about who is signed in.
 *
 * Imports here are relative: the Worker uses this file too.
 */

/** `GET`: answers `AccountResponse` to someone signed in. */
export const ACCOUNT_PATH = "/api/account";
/**
 * A page to go to, not a call. Cloudflare Access is in front of it, so
 * arriving there is signing in, and the Worker then goes back to `to`.
 */
export const SIGN_IN_PATH = "/api/sign-in";

export interface AccountResponse {
  /** The address they signed in with. */
  readonly email: string;
}

/** The address that signs in and comes back to `here`, a page of the app. */
export function signInUrl(here: string): string {
  const { pathname, search, hash } = new URL(here);
  return `${SIGN_IN_PATH}?to=${encodeURIComponent(pathname + search + hash)}`;
}

/**
 * Where signing in at `url` goes back to. Only a page of the same site, so a
 * link can't use signing in to send somebody elsewhere.
 */
export function returnUrl(url: string): string {
  const { origin, searchParams } = new URL(url);
  const home = `${origin}/`;
  const to = searchParams.get("to") ?? "/";
  if (!URL.canParse(to, origin)) return home;
  const page = new URL(to, origin);
  return page.origin === origin && !page.pathname.startsWith("/api/")
    ? page.href
    : home;
}

/**
 * Where Access signs somebody out, going back to the app. It ends their
 * session everywhere, not only here.
 */
export const signOutUrl = (here: string): string =>
  `/cdn-cgi/access/logout?returnTo=${encodeURIComponent(`${new URL(here).origin}/`)}`;
