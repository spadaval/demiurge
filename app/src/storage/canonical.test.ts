import { expect, test } from "bun:test";
import { canonicalJson, hashRecord } from "./canonical";

test("records read and hash the same whatever their key order", async () => {
  expect(canonicalJson({ b: 1, a: [{ d: 2, c: null }] })).toBe(
    '{"a":[{"c":null,"d":2}],"b":1}',
  );
  const hash = await hashRecord({ id: "x", n: 1 });
  expect(await hashRecord({ n: 1, id: "x" })).toBe(hash);
  expect(await hashRecord({ id: "x", n: 2 })).not.toBe(hash);
});
