import { expect, test } from "bun:test";
import type { ReceivedEntries } from "../storage/sync-store";
import { decodeBundle, encodeBundle } from "./bundle";

const revision = { rev: 7, device: "d", first: 3, last: 3 };
const bundle = (over: Record<string, unknown> = {}, collection = "documents") =>
  ({
    device: "d",
    entries: [
      {
        kind: "edit",
        device: "d",
        seq: 3,
        at: 1,
        version: "main",
        change: "c",
        links: [],
        records: [
          {
            collection,
            key: "k",
            before: null,
            after: 1,
            parts: [{ part: "title", after: "Tides 🌊" }],
          },
        ],
      },
    ],
    changes: [
      {
        id: "c",
        version: "main",
        who: "writer",
        why: {},
        label: null,
        burst: null,
      },
    ],
    starts: [],
    about: { note: "k" },
    ...over,
  }) as unknown as ReceivedEntries;
const problem = async (made: ReceivedEntries | string, of = revision) =>
  (
    await decodeBundle(
      typeof made === "string" ? made : await encodeBundle(made),
      of,
    )
  )._unsafeUnwrapErr();

test("a bundle comes back as it was", async () => {
  const text = await encodeBundle(bundle());
  expect((await decodeBundle(text, revision))._unsafeUnwrap()).toEqual(
    bundle(),
  );
});

test("a bundle with something a newer build added says so", async () => {
  expect(await problem(bundle({ format: 2 }))).toEqual({ kind: "newer_app" });
  expect(await problem(bundle({}, "maps"))).toEqual({ kind: "newer_app" });
});

test("a bundle that isn't what its revision says is refused", async () => {
  for (const [made, of] of [
    [bundle(), { ...revision, device: "e" }],
    [bundle(), { ...revision, last: 4 }],
    [bundle(), { ...revision, first: 4, last: 4 }],
    [bundle({ changes: [] }), revision],
    [bundle({ about: null }), revision],
    [bundle({ entries: [{}] }), revision],
    ["not base64!", revision],
    [btoa("not gzip"), revision],
  ] as const)
    expect((await problem(made, of)).kind).toBe("protocol");
});
