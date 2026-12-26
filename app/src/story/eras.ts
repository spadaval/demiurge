/**
 * A world's named eras, and its years written in them: `312 BT`, `4 October
 * 12 AT`. The timeline goes on storing plain numbers in the world frame's
 * years. This only reads and writes them, so naming, changing or removing
 * eras never touches a stored position.
 *
 * An era counts whole years from its `epoch`, the calendar year that is its
 * year 0:
 * - a forward era's year N is the calendar year `epoch + N`;
 * - a backward era's year N is the calendar year `epoch - N`, for N of 1 or
 *   more, so with an epoch of 0 `14 BT` is the year -14, `[-14, -13)`.
 * A world whose count starts at 1 with no year 0 between its two eras gives
 * the forward one an epoch a year lower.
 *
 * Eras name years, so they only apply where the world's clock counts them
 * (`erasOf`). A time in no era, or one an era can't say exactly, is written
 * as the plain number, which always reads back.
 */

import { err, ok, type Result } from "neverthrow";
import {
  parseWhen,
  type Span,
  describeMoment as sayMoment,
  describeWhen as saySpan,
  writeWhen,
  type YearName,
} from "./calendar";
import type { Story } from "./story";

export const ERA_DIRECTIONS = ["backward", "forward"] as const;
export type EraDirection = (typeof ERA_DIRECTIONS)[number];

export const ERA_EPOCH_HELP =
  "The world calendar's year that is this era's year 0. With epoch 0, 14 BT counting backward is year -14 and 12 AT counting forward is year 12.";

export interface Era {
  readonly id: string;
  /** What is written beside a year: `BT`. */
  readonly label: string;
  /** What it stands for: `Before Tide`. */
  readonly name: string;
  readonly direction: EraDirection;
  /** The world calendar's year that is this era's year 0. */
  readonly epoch: number;
  /** The year it is now in the world, counted in this era. */
  readonly present?: number;
}

/** The world's one record of its eras, in the order the writer gave them. */
export interface EraConfig {
  readonly eras: readonly Era[];
}

const NONE: readonly Era[] = [];

/** The story's eras, if its clock counts years. */
export const erasOf = (
  story: Pick<Story, "eraConfig" | "timeline">,
): readonly Era[] =>
  story.timeline.worldUnit === "year" ? (story.eraConfig?.eras ?? NONE) : NONE;

const key = (words: string) =>
  words.trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

/** What stops these being the eras of a world, and in which of them. */
export function eraProblem(
  eras: readonly Era[],
): { index: number; message: string } | undefined {
  const ids = new Set<string>();
  const words = new Map<string, number>();
  for (const [index, era] of eras.entries()) {
    const wrong = (message: string) => ({ index, message });
    if (era.id.trim() === "") return wrong("an era needs an ID");
    if (ids.has(era.id)) return wrong(`era ${era.id} is there twice`);
    ids.add(era.id);
    for (const field of ["label", "name"] as const) {
      const said = era[field];
      if (!/\p{L}/u.test(said))
        return wrong(`an era's ${field} needs a letter in it, not "${said}"`);
      if ((words.get(key(said)) ?? index) !== index)
        return wrong(`two eras are called "${said}"`);
      words.set(key(said), index);
    }
    if (!Number.isSafeInteger(era.epoch))
      return wrong(`an era's epoch is a whole year, not ${era.epoch}`);
    if (era.present !== undefined) {
      if (era.direction === "backward") {
        if (!Number.isSafeInteger(era.present) || era.present < 1)
          return wrong(
            `an era's present in ${era.label} is a whole year of 1 or more`,
          );
      } else if (!Number.isFinite(era.present) || era.present < 0) {
        return wrong(`an era's present in ${era.label} is year 0 or later`);
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------- Counting

/**
 * The era a time is said in: the latest forward era that has begun, or else
 * the first backward era still counting down to its epoch.
 */
export function eraAt(at: number, eras: readonly Era[]): Era | undefined {
  const latest = eras
    .filter((era) => era.direction === "forward" && era.epoch <= at)
    .reduce<Era | undefined>(
      (best, era) => (best && best.epoch >= era.epoch ? best : era),
      undefined,
    );
  return (
    latest ??
    eras
      .filter((era) => era.direction === "backward" && era.epoch > at)
      .reduce<Era | undefined>(
        (best, era) => (best && best.epoch <= era.epoch ? best : era),
        undefined,
      )
  );
}

/** A calendar year as the era counts it, and the other way: it is its own inverse for a backward era. */
const yearInEra = ({ direction, epoch }: Era, year: number) =>
  direction === "forward" ? year - epoch : epoch - year;
const yearOfEra = ({ direction, epoch }: Era, year: number) =>
  direction === "forward" ? epoch + year : epoch - year;

/** A calendar year by its era, `312 BT`; undefined when it is in none. */
export const eraYearName =
  (eras: readonly Era[]): YearName =>
  (year) => {
    const era = eraAt(year, eras);
    return era === undefined || !Number.isInteger(year)
      ? undefined
      : `${yearInEra(era, year)} ${era.label}`;
  };

// ----------------------------------------------------------------- Reading

/** The number or date in front of or behind an era's name, whichever it has. */
const NUMBER = /^\d/;

/** `text` without `word` at one end of it, if it is there. */
function besides(text: string, word: string): string | undefined {
  const name = key(word);
  if (name === "") return undefined;
  // Digits that touch belong together: `123rd Age` is no year 12.
  const apart = (a: string, b: string) => !(/\d$/.test(a) && /^\d/.test(b));
  const before = text.slice(0, -name.length);
  const last = key(text.slice(-name.length));
  if (last === name && NUMBER.test(before) && apart(before, name))
    return before.trim();
  const after = text.slice(name.length);
  const first = key(text.slice(0, name.length));
  return first === name && NUMBER.test(after.trim()) && apart(name, after)
    ? after.trim()
    : undefined;
}

/** The era a time names, by its label or name, and the rest of what it says. */
export function eraIn(
  text: string,
  eras: readonly Era[],
): { era: Era; rest: string } | undefined {
  const words = text.trim().replace(/\s+/g, " ");
  let best: { era: Era; rest: string; length: number } | undefined;
  for (const era of eras)
    for (const word of [era.label, era.name]) {
      const length = key(word).length;
      if (best !== undefined && length <= best.length) continue;
      const rest = besides(words, word);
      if (rest !== undefined) best = { era, rest, length };
    }
  return best === undefined ? undefined : { era: best.era, rest: best.rest };
}

const DATED = /^(\d+)(-.*)?$/;

/**
 * A time as `parseWhen` reads it, or with an era's label or name before or
 * after it: `312 BT`, `312-10-04 BT`, `AT 12`, `12 After Tide`. A fraction of
 * a year is only read in a forward era: whether 13.2 years before the tide is
 * in 13 BT or 14 BT would be a guess.
 */
export function parseEraWhen(
  text: string,
  eras: readonly Era[],
): Result<Span, string> {
  const found = eraIn(text, eras);
  if (found === undefined) return parseWhen(text);
  const { era, rest } = found;
  const dated = DATED.exec(rest);
  if (dated !== null) {
    const year = Number(dated[1]);
    if (era.direction === "backward" && year < 1)
      return err(`"${text}" is no year: ${era.label} counts back from 1`);
    // Said in the calendar's own year, so a leap day is where it was.
    return parseWhen(`${yearOfEra(era, year)}${dated[2] ?? ""}`);
  }
  const years = Number(rest);
  if (!Number.isFinite(years)) return parseWhen(rest);
  if (era.direction === "backward")
    return err(
      `"${text}" is a fraction of a year in an era that counts back. Write a whole year or a date: 14 ${era.label}, 14-10-12 ${era.label}`,
    );
  const at = yearOfEra(era, years);
  return ok({ start: at, end: at });
}

// ----------------------------------------------------------------- Writing

/** One time of `writeWhen`'s, in its era if that reads back as the same. */
function inEra(text: string, eras: readonly Era[]): string {
  const span = parseWhen(text).unwrapOr(undefined);
  const era = span && eraAt(span.start, eras);
  const dated = /^(-?\d+)(-.*)?$/.exec(text);
  if (span === undefined || era === undefined) return text;
  const years = dated
    ? `${yearInEra(era, Number(dated[1]))}${dated[2] ?? ""}`
    : String(yearInEra(era, Number(text)));
  const said = `${years} ${era.label}`;
  return parseEraWhen(said, eras)
    .map(({ start, end }) => start === span.start && end === span.end)
    .unwrapOr(false)
    ? said
    : text;
}

/** The span as `parseEraWhen` reads it back exactly (`writeWhen`). */
export function writeEraWhen(
  span: Span,
  eras: readonly Era[],
): { start: string; end?: string } {
  const { start, end } = writeWhen(span);
  return {
    start: inEra(start, eras),
    ...(end === undefined ? {} : { end: inEra(end, eras) }),
  };
}

/** The span in words (`describeWhen`), its years in their eras. */
export const describeEraWhen = (span: Span, eras: readonly Era[]): string =>
  saySpan(span, eraYearName(eras));

/** The moment in words (`describeMoment`), its year in its era. */
export const describeEraMoment = (at: number, eras: readonly Era[]): string =>
  sayMoment(at, eraYearName(eras));

/** One era as a line: `BT, Before Tide: counts back from year 0`. */
export const describeEra = ({
  label,
  name,
  direction,
  epoch,
  present,
}: Era): string =>
  `${label}, ${name}: ${
    direction === "backward"
      ? `counts back from year ${epoch}, so 1 ${label} is year ${epoch - 1}`
      : `counts on from year ${epoch}, so 1 ${label} is year ${epoch + 1}`
  }${present === undefined ? "" : `; it is now ${present} ${label}`}`;
