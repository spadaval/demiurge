import { expect, test } from "bun:test";
import { when } from "./when";

test("times read as a person would say them, then as a date", () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const ago = (minutes: number) => when(now - minutes * 60_000, now);
  expect(ago(0)).toBe("just now");
  // Another device's clock can run ahead of this one.
  expect(ago(-5)).toBe("just now");
  expect(ago(1)).toBe("1 minute ago");
  expect(ago(150)).toBe("2 hours ago");
  expect(ago(24 * 60)).toBe("yesterday");
  expect(ago(6 * 24 * 60)).toBe("6 days ago");
  expect(when(new Date(2026, 10, 2).getTime(), now)).toBe("Nov 2");
  expect(when(new Date(2025, 10, 2).getTime(), now)).toBe("Nov 2, 2025");
});
