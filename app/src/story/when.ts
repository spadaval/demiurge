/**
 * Dates and gaps as a model writes them (`1954-10-12`, `3d`), as the values
 * the timeline commands take. `./calendar.ts` parses the text.
 */

import { err, ok, type Result } from "neverthrow";
import { type Duration, WORLD_FRAME } from "../time/timeline";
import { parseSpan, parseWhen } from "./calendar";
import type { Issue } from "./tool-schema";

export const WHEN_HELP =
  'a year (1954), month (1954-10), day (1954-10-12) or minute ("1954-10-12 21:00"), each meaning all of that span, or a fractional year (1954.8) for that moment';

export const SPAN_HELP =
  "in years (3) or with a unit: 3d, 2w, 6h, 4mo, 2 weeks";

const at =
  (path: string) =>
  (message: string): Issue[] => [{ path, message }];

/** `1000 BC`, `55 ARC`: a year in an era of the world's own. */
const ERA_YEAR = /^\d+(?:\.\d+)?\s*\p{L}[\p{L}. ]*$/u;

/** A time, or what is wrong with it; an era's year says how to write one. */
const whenOf = (text: string) =>
  parseWhen(text).mapErr((message) =>
    ERA_YEAR.test(text.trim())
      ? `"${text}" has words in it. Write the year alone, negative if its era counts back from year 0: -1000 for 1000 BC`
      : message,
  );

/** A position from `start`, to the end of `end` or else of `start`'s span. */
export function positionFrom({
  start,
  end,
  precision,
}: {
  start: string;
  end?: string;
  precision?: string;
}): Result<{ start: number; end: number; precision?: string }, Issue[]> {
  const from = whenOf(start).mapErr(at("start"));
  const to = end === undefined ? ok(undefined) : whenOf(end).mapErr(at("end"));
  return from.andThen((span) =>
    to.map((last) => ({
      start: span.start,
      end: last === undefined ? span.end : last.end,
      ...(precision === undefined ? {} : { precision }),
    })),
  );
}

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
