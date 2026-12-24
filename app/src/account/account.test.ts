import { expect, test } from "bun:test";
import { createAccount } from "./account";

const HERE = "https://app.test/?world=w1#/settings?section=account";

function setup(...answers: (Response | Error | Promise<Response>)[]) {
  const did: string[] = [];
  const account = createAccount({
    fetch: async () => {
      const answer = await answers.shift();
      if (!answer || answer instanceof Error) throw answer;
      return answer;
    },
    here: () => HERE,
    go: (url) => void did.push(url),
    save: async () => void did.push("saved"),
  });
  return { account, did };
}
const redirect = () =>
  new Response(null, { status: 302, headers: { location: "https://x.test" } });

test.each([
  ["signed in", () => Response.json({ email: "a@b.c" }), "signed_in"],
  ["sent to sign in", redirect, "signed_out"],
  [
    "refused as signed out",
    () => new Response("", { status: 401 }),
    "signed_out",
  ],
  [
    "no Worker",
    () => new Response("Not found", { status: 404 }),
    "unavailable",
  ],
  [
    "not set up",
    () => Response.json({ error: "x" }, { status: 503 }),
    "unavailable",
  ],
  ["the app itself", () => new Response("<!doctype html>"), "unavailable"],
  [
    "a refusal",
    () => Response.json({ error: "no Access token" }, { status: 403 }),
    "problem",
  ],
  ["a broken server", () => new Response("oops", { status: 502 }), "problem"],
] as const)("%s", async (_name, answer, kind) => {
  const { account } = setup(answer());
  await account.check();
  expect(account.state.get().kind).toBe(kind);
});

test("offline is told apart from a site without accounts only once it has them", async () => {
  const lost = new TypeError("Failed to fetch");
  const { account } = setup(lost, redirect(), lost);
  await account.check();
  expect(account.state.get().kind).toBe("unavailable");
  await account.check();
  await account.check();
  expect(account.state.get().kind).toBe("offline");
});

test("the latest answer counts, whichever comes last", async () => {
  let slow = (_: Response) => {};
  const { account } = setup(
    new Promise<Response>((resolve) => {
      slow = resolve;
    }),
    Response.json({ email: "a@b.c" }),
  );
  const first = account.check();
  await account.check();
  slow(redirect());
  await first;
  expect(account.state.get()).toEqual({ kind: "signed_in", email: "a@b.c" });
});

test("signing in and out save first, and come back to the app", async () => {
  const { account, did } = setup();
  await account.signIn();
  await account.signOut();
  expect(did).toEqual([
    "saved",
    `/api/sign-in?to=${encodeURIComponent("/?world=w1#/settings?section=account")}`,
    "saved",
    `/cdn-cgi/access/logout?returnTo=${encodeURIComponent("https://app.test/")}`,
  ]);
});
