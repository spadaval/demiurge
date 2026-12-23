import { expect, test } from "bun:test";
import { loadDeviceId } from "./device";

test("a device ID is minted once per browser profile and kept", () => {
  const items = new Map<string, string>();
  const store = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
  let minted = 0;
  const mint = () => `id-${++minted}`;
  expect(loadDeviceId(store, mint)).toBe("id-1");
  expect(loadDeviceId(store, mint)).toBe("id-1");
  expect(minted).toBe(1);
});

test("a device ID still works when storage refuses it", () => {
  const store = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  expect(loadDeviceId(store, () => "temp")).toBe("temp");
});
