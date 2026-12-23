import { describe, expect, test } from "bun:test";
import { createFetchTransport, type FetchLike } from "./transport";

const list = (fetch: FetchLike) =>
  createFetchTransport({ fetch }).send("list", {});
const page = (status: number, body = "<html>Sign in</html>") =>
  list(
    async () =>
      new Response(body, { status, headers: { "content-type": "text/html" } }),
  );

describe("fetch transport", () => {
  test("posts to the operation's route with the Access cookie", async () => {
    const calls: [string, RequestInit][] = [];
    const result = await createFetchTransport({
      fetch: async (url, init) => {
        calls.push([url, init]);
        return Response.json({ rev: 0, finished: null, held: 0 });
      },
    }).send("status", { world: "w", device: "d" });
    expect(result._unsafeUnwrap()).toEqual({ rev: 0, finished: null, held: 0 });
    expect(calls).toMatchObject([
      [
        "/api/sync/status",
        {
          method: "POST",
          credentials: "same-origin",
          redirect: "manual",
          body: '{"world":"w","device":"d"}',
        },
      ],
    ]);
  });

  test("reads an Access redirect or sign-in page as signed out", async () => {
    for (const status of [302, 200])
      expect((await page(status))._unsafeUnwrapErr()).toEqual({
        kind: "signed_out",
      });
  });

  test("tells a refused write from other errors, with the Worker's message", async () => {
    const answering = (status: number) =>
      list(async () => Response.json({ error: "because" }, { status }));
    expect((await answering(409))._unsafeUnwrapErr()).toEqual({
      kind: "refused",
      message: "because",
    });
    expect((await answering(403))._unsafeUnwrapErr()).toEqual({
      kind: "http",
      status: 403,
      message: "because",
    });
    expect((await page(500, "Error 1101"))._unsafeUnwrapErr()).toEqual({
      kind: "http",
      status: 500,
      message: "Error 1101",
    });
  });

  test("reports a request that failed, an answer cut short and one of another shape", async () => {
    const offline = await list(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(offline._unsafeUnwrapErr()).toEqual({
      kind: "network",
      message: "Failed to fetch",
    });
    const cut = await list(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("cut"));
            },
          }),
        ),
    );
    expect(cut._unsafeUnwrapErr()).toEqual({ kind: "network", message: "cut" });
    for (const body of [{ worlds: [{ world: 5 }] }, {}, null])
      expect(
        (await list(async () => Response.json(body)))._unsafeUnwrapErr().kind,
      ).toBe("protocol");
  });
});
