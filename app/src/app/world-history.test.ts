import { expect, test } from "bun:test";
import type { ChangeWho } from "~/storage/change-log";
import { daysOf, type WorldRow } from "./world-history";

const DAY = 24 * 60 * 60_000;
const NOON = new Date(2026, 5, 10, 12).getTime();
const row = (key: string, who: ChangeWho, at: number): WorldRow => ({
  key,
  changes: [],
  who,
  title: key,
  detail: null,
  startedAt: at,
  endedAt: at,
  seq: 1,
});

test("changes are read by day, and in a day by who made them", () => {
  const days = daysOf([
    row("e", "writer", NOON),
    row("d", "agent", NOON - 1),
    row("c", "generation", NOON - 2),
    row("b", "writer", NOON - 3),
    row("a", "writer", NOON - DAY),
  ]);
  expect(
    days.map(({ groups }) =>
      groups.map(({ who, rows }) => [who, rows.map(({ key }) => key).join("")]),
    ),
  ).toEqual([
    [
      ["You", "e"],
      ["Agent", "dc"],
      ["You", "b"],
    ],
    [["You", "a"]],
  ]);
  expect(new Set(days.map(({ name }) => name)).size).toBe(2);
});
