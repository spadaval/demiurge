/**
 * Dates and gaps as a model writes them (`1954-10-12`, `3d`), as the values
 * the timeline commands take. `./calendar.ts` parses the text.
 */

import { err, ok, type Result } from "neverthrow";
import { type Duration, WORLD_FRAME } from "../time/timeline";
import { parseSpan } from "./calendar";
import { type Era, eraIn, parseEraWhen } from "./eras";
import type { Issue } from "./tool-schema";

export const WHEN_HELP =
  'a year (1954), month (1954-10), day (1954-10-12) or minute ("1954-10-12 21:00"), each meaning all of that span, or a fractional year (1954.8) for that moment';

export const SPAN_HELP =
  "in years (3) or with a unit: 3d, 2w, 6h, 4mo, 2 weeks";

const at =
  (path: string) =>
  (message: string): Issue[] => [{ path, message }];

/** `1000 BC`, `55 ARC`: a year in an era the world hasn't named. */
const ERA_YEAR = /^\d+(?:\.\d+)?\s*\p{L}[\p{L}. ]*$/u;

/** A time, or what is wrong with it; an era's year says how to write one. */
const whenOf = (text: string, eras: readonly Era[]) =>
  parseEraWhen(text, eras).mapErr((message) =>
    !ERA_YEAR.test(text.trim()) || eraIn(text, eras) !== undefined
      ? message
      : eras.length > 0
        ? `"${text}" is in none of the world's eras (${eras.map(({ label }) => label).join(", ")}). Write it in one of those, add its era to world.eras, or write the year alone`
        : `"${text}" has words in it. Write the year alone, negative if its era counts back from year 0: -1000 for 1000 BC`,
  );

/** When something is, as it was written. */
export type WrittenWhen = { start: string; end?: string; precision?: string };

/**
 * A position from `start`, to the end of `end` or else of `start`'s span,
 * either of them in one of the world's `eras` or in none.
 */
export function positionFrom(
  { start, end, precision }: WrittenWhen,
  eras: readonly Era[] = [],
): Result<{ start: number; end: number; precision?: string }, Issue[]> {
  const from = whenOf(start, eras).mapErr(at("start"));
  const to =
    end === undefined ? ok(undefined) : whenOf(end, eras).mapErr(at("end"));
  return from.andThen((span) =>
    to.map((last) => ({
      start: span.start,
      end: last === undefined ? span.end : last.end,
      ...(precision === undefined ? {} : { precision }),
    })),
  );
}

/** A number and a word: a year in an era, if the world has that one. */
const maybeInEra = (text: string) => /\d/.test(text) && /\p{L}/u.test(text);

/**
 * The same time, kept as it was written, or what is wrong with it whatever
 * eras the world has. One that may be in an era is for `positionFrom` to
 * judge, once those are known.
 */
export const checkWhen = (when: WrittenWhen): Result<WrittenWhen, Issue[]> => {
  const wrong = positionFrom({
    start: maybeInEra(when.start) ? "0" : when.start,
    ...(when.end === undefined || maybeInEra(when.end)
      ? {}
      : { end: when.end }),
  });
  return wrong.map(() => when);
};

/** The gap between two events; undefined when none is given. */
export function gapFrom({
  gap,
  tolerance,
}: {
  gap?: string | undefined;
  tolerance?: string | undefined;
}): Result<Duration | undefined, Issue[]> {
  if (gap === undefined)
    return tolerance === undefined
      ? ok(undefined)
      : err([{ path: "tolerance", message: "is only for a gap" }]);
  return parseSpan(gap)
    .mapErr(at("gap"))
    .andThen((span) => {
      // A gap in years keeps the timeline's default of half a year.
      const given: Result<number | undefined, Issue[]> =
        tolerance === undefined
          ? ok(span.unit === 1 ? undefined : span.unit / 2)
          : parseSpan(tolerance)
              .map((t) => t.years)
              .mapErr(at("tolerance"));
      return given.map((t) => ({
        amount: span.years,
        frame: WORLD_FRAME,
        ...(t === undefined ? {} : { tolerance: t }),
      }));
    });
}
