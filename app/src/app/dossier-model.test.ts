import { expect, test } from "bun:test";
import { newStory, type Story } from "~/story/story";
import type { Position } from "~/time/timeline";
import { type DossierEvent, dossierOf, eyeLine } from "./dossier-model";

const at = (event: string, start: number, end = start + 1): Position => ({
  event,
  frame: "world",
  start,
  end,
  precision: null,
  authority: { level: "asserted" },
});

const MARA = { kind: "actor", id: "mara" } as const;

const TIDES: NonNullable<Story["eraConfig"]> = {
  eras: [
    // Not in the order of time, as a writer may well name them.
    {
      id: "after",
      label: "AT",
      name: "After Tide",
      direction: "forward",
      epoch: 0,
    },
    {
      id: "before",
      label: "BT",
      name: "Before Tide",
      direction: "backward",
      epoch: 0,
    },
  ],
};

function story(
  events: Record<string, { in?: string; mara?: string }>,
  positions: Position[],
  eras: NonNullable<Story["eraConfig"]> | null = TIDES,
): Story {
  const empty = newStory("");
  return {
    ...empty,
    ...(eras ? { eraConfig: eras } : {}),
    actors: [{ id: "mara", kind: "person", name: "Mara", notes: "" }],
    participants: Object.entries(events).flatMap(([event, { mara }]) =>
      mara === undefined ? [] : [{ event, who: MARA, role: mara }],
    ),
    timeline: {
      ...empty.timeline,
      worldUnit: "year",
      events: Object.entries(events).map(([id, { in: parent }]) => ({
        id,
        label: id,
        summary: "",
        ...(parent === undefined ? {} : { parentEventId: parent }),
      })),
      positions,
    },
  };
}

/** Event names as an outline: `siege(dawn night)`. */
const outline = (events: readonly DossierEvent[]): string =>
  events
    .map(
      ({ event, nested }) =>
        event.id + (nested.length > 0 ? `(${outline(nested)})` : ""),
    )
    .join(" ");

test("an event that changes something about the article is told, named in it or not", () => {
  const base = story({ siege: {}, night: { in: "siege" }, chart: {} }, [
    at("siege", 12),
    at("night", 12),
    at("chart", 15),
  ]);
  const { chapters } = dossierOf(
    {
      ...base,
      entityStates: [
        {
          id: "hurt",
          subject: MARA,
          attribute: "status",
          event: "night",
          value: "wounded",
        },
      ],
    },
    MARA,
  );
  expect(chapters.map(({ events }) => outline(events))).toEqual(["night"]);
  const [night] = chapters[0]?.events ?? [];
  expect(night?.role).toBeNull();
  expect(night?.within).toBe("siege");
  expect(night?.predicates.map(({ parts }) => parts)).toEqual([
    [{ kind: "verb", text: "wounded", tone: "danger" }],
  ]);

  // Inside an event the article is named in, it opens that one.
  const named = dossierOf(
    {
      ...base,
      participants: [{ event: "siege", who: MARA, role: "" }],
      entityStates: [
        {
          id: "hurt",
          subject: MARA,
          attribute: "status",
          event: "night",
          value: "wounded",
        },
      ],
    },
    MARA,
  );
  const [siege] = named.chapters[0]?.events ?? [];
  expect(outline(siege ? [siege] : [])).toBe("siege(night)");
  expect(siege?.opens).toBe(true);
});

test("events are told era by era, in the order of time, and the undated last", () => {
  const { chapters, span } = dossierOf(
    story(
      {
        rumour: { mara: "" },
        siege: { mara: "holds the gallery" },
        sluice: { mara: "" },
        oath: { mara: "" },
        elsewhere: {},
      },
      [at("siege", 12), at("sluice", -1), at("oath", -14), at("elsewhere", 3)],
    ),
    MARA,
  );
  expect(chapters.map((c) => [c.title, outline(c.events), c.span])).toEqual([
    ["Before Tide", "oath sluice", "14 BT – 1 BT"],
    ["After Tide", "siege", null],
    ["Unplaced", "rumour", null],
  ]);
  expect(span).toBe("14 BT – 12 AT");
  expect(chapters[1]?.events[0]).toMatchObject({
    date: "12 AT",
    moment: null,
    role: "holds the gallery",
  });
});

test("an event that names the article is shown in the one around it, which opens", () => {
  const { chapters } = dossierOf(
    story(
      {
        siege: { mara: "" },
        night: { in: "siege" },
        dawn: { in: "siege" },
        mirror: { in: "night", mara: "breaks it" },
        feast: { mara: "" },
        toast: { in: "feast" },
      },
      [at("siege", 12), at("dawn", 12, 12.1), at("night", 12.4, 12.5)],
    ),
    MARA,
  );
  expect(chapters.map((c) => outline(c.events))).toEqual([
    "siege(dawn night(mirror))",
    "feast(toast)",
  ]);
  const [siege] = chapters[0]?.events ?? [];
  expect(siege?.opens).toBe(true);
  expect(siege?.nested.map(({ opens }) => opens)).toEqual([false, true]);
  expect(chapters[1]?.events[0]?.opens).toBe(false);
});

test("an undated event falls in the era of what it is part of, or of what is in it", () => {
  const { chapters } = dossierOf(
    story(
      {
        war: {},
        march: { in: "war", mara: "" },
        voyage: { mara: "" },
        landfall: { in: "voyage" },
      },
      [at("war", -20, -15), at("landfall", 4)],
    ),
    MARA,
  );
  expect(chapters.map((c) => [c.title, outline(c.events)])).toEqual([
    ["Before Tide", "march"],
    ["After Tide", "voyage(landfall)"],
  ]);
  expect(chapters[0]?.events[0]).toMatchObject({ date: null, within: "war" });
});

test("an undated event runs from the first date inside it to the last", () => {
  const { chapters, span } = dossierOf(
    story(
      {
        voyage: { mara: "" },
        leg: { in: "voyage" },
        // Exactly at the turn of a year, with no length of its own.
        landfall: { in: "leg" },
        departure: { in: "voyage" },
      },
      [at("landfall", 9, 9), at("departure", 3)],
    ),
    MARA,
  );
  expect(span).toBe("3 AT – 9 AT");
  expect(chapters.map((c) => [c.title, c.span])).toEqual([
    ["After Tide", "3 AT – 9 AT"],
  ]);
  expect(chapters[0]?.events[0]).toMatchObject({ date: null, moment: null });
});

test("an undated event is told where the first date inside it falls", () => {
  const { chapters } = dossierOf(
    story(
      {
        oath: { mara: "" },
        siege: { mara: "" },
        voyage: { mara: "" },
        landfall: { in: "voyage" },
      },
      [at("oath", 2), at("siege", 5), at("landfall", 9)],
    ),
    MARA,
  );
  expect(chapters.map((c) => outline(c.events))).toEqual([
    "oath siege voyage(landfall)",
  ]);
  expect(chapters[0]?.events[2]).toMatchObject({ date: null });
});

test("an undated event goes by the dates inside it before those around it", () => {
  const { chapters } = dossierOf(
    story(
      {
        war: {},
        march: { in: "war", mara: "" },
        crossing: { in: "march" },
        oath: { mara: "" },
      },
      [at("war", 2, 12), at("crossing", 9), at("oath", 5)],
    ),
    MARA,
  );
  expect(chapters.map((c) => [outline(c.events), c.span])).toEqual([
    ["oath march(crossing)", "5 AT – 9 AT"],
  ]);
});

test("events starting together, and those with no date, keep the story's order", () => {
  const { chapters } = dossierOf(
    story(
      {
        a: { mara: "" },
        b: { mara: "" },
        inB: { in: "b" },
        c: { mara: "" },
        lost: { mara: "" },
        adrift: { mara: "" },
      },
      [at("a", 4), at("inB", 4), at("c", 4)],
    ),
    MARA,
  );
  const ordered = chapters.map((c) => outline(c.events));
  // The story has those with a date of their own first, then by name.
  expect(ordered).toEqual(["a c b(inB)", "adrift lost"]);
});

test("nested events are in order too, and one with no date keeps its place", () => {
  const { chapters } = dossierOf(
    story(
      {
        war: { mara: "" },
        leg: { in: "war" },
        landfall: { in: "leg" },
        muster: { in: "war" },
        oath: { in: "war" },
        siege: { in: "war" },
      },
      [at("oath", 2), at("siege", 5), at("landfall", 9)],
    ),
    MARA,
  );
  const nested = chapters[0]?.events[0]?.nested ?? [];
  expect(nested.map((e) => e.event.id).filter((id) => id !== "muster")).toEqual(
    ["oath", "siege", "leg"],
  );
  expect(nested).toHaveLength(4);
});

test("events a sync left inside each other are all still told, once", () => {
  const { chapters } = dossierOf(
    story(
      {
        a: { in: "c", mara: "" },
        b: { in: "a" },
        c: { in: "b", mara: "" },
        self: { in: "self", mara: "" },
        lost: { in: "gone", mara: "" },
      },
      [],
    ),
    MARA,
  );
  expect(chapters.map((c) => outline(c.events))).toEqual(["c(a(b)) lost self"]);
});

test("a world with no eras has one chapter, and one outside them says so", () => {
  const events = { oath: { mara: "" }, siege: { mara: "" } };
  const dates = [at("oath", -14), at("siege", 1200, 1203)];
  const plain = dossierOf(story(events, dates, null), MARA);
  expect(plain.chapters.map((c) => [c.title, c.span])).toEqual([
    ["Events", "-14 – 1202"],
  ]);
  expect(plain.chapters[0]?.events[1]?.date).toBe("1200 – 1202");
  const onlyAfter = TIDES.eras.slice(0, 1);
  expect(
    dossierOf(story(events, dates, { eras: onlyAfter }), MARA).chapters.map(
      (c) => c.title,
    ),
  ).toEqual(["Outside any era", "After Tide"]);
});

test("the line being read passes over the whole of the window, never back", () => {
  for (const room of [1, 300, 900, 5000]) {
    const page = { room, height: 900 };
    expect(eyeLine(0, page)).toBe(0);
    expect(eyeLine(room, page)).toBe(900);
    // A document's own height: how far down it the eye is.
    const down = Array.from({ length: 51 }, (_, i) => (room * i) / 50).map(
      (at) => at + eyeLine(at, page),
    );
    expect(down).toEqual([...down].sort((a, b) => a - b));
  }
  expect(eyeLine(2000, { room: 5000, height: 900 })).toBe(270);
  expect(eyeLine(0, { room: 0, height: 900 })).toBe(0);
});
