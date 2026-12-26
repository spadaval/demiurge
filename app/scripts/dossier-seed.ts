/**
 * Puts a world of two eras in the world a page has open, for the screenshots
 * of an article: one with a text, a long life and events inside events, one
 * with notes and no text, motivations between people and of nobody, and the
 * ties, states and Etudes that turn at its events. The demo is a world of one
 * year, which shows none of it.
 */
import type { StoredDocument } from "../src/storage/types";
import { storyToRecords } from "../src/story/store";
import { newStory, type Ref, type Scene, type Story } from "../src/story/story";
import type { Position } from "../src/time/timeline";

const actor = (id: string): Ref => ({ kind: "actor", id });
const THINGS = {
  astrolabe: { kind: "object", id: "astrolabe" },
  light: { kind: "entity", id: "outer-light" },
  office: { kind: "entity", id: "chart-house" },
} as const satisfies Record<string, Ref>;
const state = (
  subject: Ref,
  attribute: string,
  value: Ref | string,
  event?: string,
) => ({
  id: [subject.id, attribute, event ?? "start"].join("-"),
  subject,
  attribute,
  value,
  ...(event ? { event } : {}),
});
const link = (etudeId: string, ...targets: Ref[]) =>
  targets.map((target) => ({ etudeId, target }));

const at = (
  event: string,
  start: number,
  end = start + 1,
  precision: string | null = null,
): Position => ({
  event,
  frame: "world",
  start,
  end,
  precision,
  authority: { level: "asserted" },
});

/** `[id, label, summary, the event it is in]` */
const EVENTS: readonly (readonly [string, string, string, string?])[] = [
  [
    "survey",
    "Sworn into the Harbor Survey",
    "Apprenticed under Corin Hale to chart the sunken shoals.",
  ],
  [
    "sluice",
    "The cracked sluice is found",
    "The first sign that the sea-gate’s foundation was failing.",
  ],
  ["wall", "The harbor wall breaks", "The low quarter is under by morning."],
  [
    "siege",
    "The Glass Siege",
    "Three days of fog, with the inner harbor emptying behind the lantern gallery.",
  ],
  ["beacon", "The outer beacon is lit", "Against Admiralty orders.", "siege"],
  [
    "mirror",
    "The signal mirror shatters",
    "Mara leaves the Harbor Survey.",
    "siege",
  ],
  ["shard", "Glass in the left hand", "", "mirror"],
  ["cutters", "Relief cutters come through the fog", "", "siege"],
  ["chart", "The Reach is charted again", ""],
  ["bell", "She hears the ninth bell", "Nobody else in the boat does."],
];

const POSITIONS: readonly Position[] = [
  at("survey", -14),
  at("sluice", -1),
  at("wall", 0),
  at("siege", 12),
  at("beacon", 12, 12.001, "day 1, dawn"),
  at("mirror", 12.002, 12.003, "day 2, night"),
  at("cutters", 12.004, 12.005, "day 3, noon"),
  at("chart", 15, 19),
];

const MARAS: Record<string, string> = {
  survey: "",
  sluice: "finds it",
  siege: "",
  beacon: "lights it",
  mirror: "holds the gallery",
  chart: "leads it",
  bell: "",
};

const scene = (id: string, title: string, rest: Partial<Scene>): Scene => ({
  id,
  title,
  summary: "",
  actors: ["mara"],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...rest,
});

function story(): Story {
  const empty = newStory("");
  const people = { folderId: "starter-people" } as const;
  return {
    ...empty,
    eraConfig: {
      eras: [
        {
          id: "before",
          label: "BT",
          name: "Before Tide",
          direction: "backward",
          epoch: 0,
        },
        {
          id: "after",
          label: "AT",
          name: "After Tide",
          direction: "forward",
          epoch: 0,
        },
      ],
    },
    actors: [
      {
        id: "mara",
        kind: "person",
        name: "Mara Vance",
        aliases: ["The Bell-Keeper"],
        summary:
          "Cartographer of the Kestrel Reach, who wouldn’t leave the outer lighthouse after the harbor wall broke.",
        notes: "Ink on her cuffs. Left-handed until the siege.",
        documentId: "mara-text",
        ...people,
      },
      {
        id: "corin",
        kind: "person",
        name: "Corin Hale",
        notes:
          "Surveyor, and the last to have walked the old sea-gate dry.\n\nHe teaches by handing over the pencil and saying nothing. He knew about the sluice before Mara did, and it is the one thing he never tells her.",
        ...people,
      },
      {
        id: "ilse",
        kind: "person",
        name: "Ilse Marrow",
        summary: "Harbormaster, and the Admiralty’s ear on the Reach.",
        notes: "",
        ...people,
      },
      {
        id: "survey-office",
        kind: "organization",
        name: "Harbor Survey",
        notes: "",
        folderId: "starter-organizations",
      },
    ],
    memberships: [
      {
        id: "mara-survey",
        member: "mara",
        group: "survey-office",
        since: "survey",
        until: "mirror",
      },
      { id: "corin-survey", member: "corin", group: "survey-office" },
    ],
    objects: [
      {
        id: "astrolabe",
        name: "Brass Astrolabe",
        notes: "",
        folderId: "starter-objects",
      },
    ],
    entities: [
      {
        id: "outer-light",
        kind: "place",
        name: "The Outer Light",
        notes: "",
        folderId: "starter-places",
      },
      {
        id: "chart-house",
        kind: "place",
        name: "The Chart House",
        notes: "",
        folderId: "starter-places",
      },
    ],
    relationships: [
      {
        id: "taught",
        from: actor("corin"),
        to: actor("mara"),
        kind: "mentors",
        inverseKind: "mentored by",
        note: "",
        since: "survey",
        until: "mirror",
      },
      {
        id: "rivals",
        from: actor("ilse"),
        to: actor("mara"),
        kind: "rival of",
        note: "",
      },
    ],
    entityStates: [
      state(THINGS.astrolabe, "heldBy", actor("corin")),
      state(THINGS.astrolabe, "heldBy", actor("mara"), "survey"),
      state(THINGS.astrolabe, "heldBy", actor("ilse"), "mirror"),
      state(actor("mara"), "location", THINGS.office),
      state(actor("mara"), "location", THINGS.light, "wall"),
      state(actor("mara"), "status", "wounded", "mirror"),
      state(actor("mara"), "status", "recovered", "chart"),
    ],
    etudes: [
      {
        id: "subsidence",
        title: "The Quiet Subsidence",
        summary:
          "The Reach is sinking a hand’s breadth a year, and the Admiralty keeps the soundings to itself.",
        scope: "world",
        since: "sluice",
      },
      {
        id: "leaving",
        title: "Learning to leave the light",
        summary: "",
        scope: "story",
      },
      {
        id: "long-siege",
        title: "The fog war",
        summary: "",
        scope: "world",
        since: "siege",
        until: "chart",
        outcome: "resolved",
      },
      { id: "bells", title: "The ninth bell", summary: "", scope: "story" },
    ],
    etudeLinks: [
      ...link(
        "subsidence",
        { kind: "event", id: "wall" },
        actor("corin"),
        THINGS.light,
        { kind: "drive", id: "darken" },
        { kind: "openQuestion", id: "soundings" },
      ),
      ...link(
        "leaving",
        { kind: "scene", id: "s1" },
        { kind: "scene", id: "s2" },
        actor("mara"),
        { kind: "drive", id: "keep-lit" },
      ),
      ...link("long-siege", { kind: "event", id: "beacon" }, actor("ilse")),
    ],
    openQuestions: [
      {
        id: "soundings",
        question: "Who has seen the Admiralty’s soundings?",
        about: [actor("ilse")],
        conflict: false,
        candidates: [],
      },
    ],
    drives: [
      {
        id: "keep-lit",
        actorId: "mara",
        want: "Keep the outer light burning",
        stakes: "The cutters come in blind",
        method: "Rations the oil, and sleeps in the gallery",
        origins: ["wall"],
        relations: [{ to: "darken", type: "opposes" }],
        turns: [],
      },
      {
        id: "true-chart",
        actorId: "mara",
        want: "Draw the one chart nobody has to correct",
        stakes: "",
        method: "",
        origins: [],
        relations: [],
        turns: [],
      },
      {
        id: "darken",
        actorId: "ilse",
        want: "Put out every light on the Reach",
        stakes: "The fleet outside finds the harbor",
        method: "",
        origins: [],
        relations: [],
        turns: [],
      },
      {
        id: "ring",
        actorId: null,
        want: "Ring the drowned bells until someone comes down",
        stakes: "",
        method: "",
        origins: [],
        relations: [],
        turns: [],
      },
    ],
    facts: [
      {
        id: "left-hand",
        text: "Mara can’t close her left hand.",
        about: [actor("mara")],
      },
    ],
    participants: Object.entries(MARAS).map(([event, role]) => ({
      event,
      who: actor("mara"),
      role,
    })),
    scenes: [
      scene("s1", "Low Water", { viewpoint: "mara", depicts: ["sluice"] }),
      scene("s2", "The Lantern Gallery", {
        viewpoint: "mara",
        depicts: ["beacon"],
      }),
      scene("s3", "What Ilse Signed", { actors: ["ilse", "mara"] }),
    ],
    timeline: {
      ...empty.timeline,
      worldUnit: "year",
      events: EVENTS.map(([id, label, summary, parentEventId]) => ({
        id,
        label,
        summary,
        ...(parentEventId ? { parentEventId } : {}),
      })),
      positions: [...POSITIONS],
    },
  };
}

const TEXT: StoredDocument = {
  id: "mara-text",
  title: "Mara Vance",
  updatedAt: 1,
  content: [
    "She came to the Survey with one good coat and a habit of counting under her breath. Corin Hale put a lead line in her hand and sent her out past the breakwater, and by winter there wasn’t a shoal in the Reach she couldn’t find with her eyes shut.",
    "The lighthouse was never hers to keep. The keeper left on the last cart the night the wall went, and somebody had to climb the stairs. She has not altogether come down since.",
  ].map((text, i) => ({
    type: "p",
    id: `mara-p${i}`,
    children: [{ text }],
  })),
};

/** JavaScript that puts it all in the world's own database, as sync would. */
export const seedDossier = () => {
  const records = storyToRecords(story())._unsafeUnwrap();
  return `(async () => {
  const world = new URLSearchParams(location.search).get("world");
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("worldcrafter-" + world);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = db.transaction(["storyRecords", "documents"], "readwrite");
  for (const record of ${JSON.stringify(records)}) tx.objectStore("storyRecords").put({ ...record, updatedAt: 1 });
  tx.objectStore("documents").put(${JSON.stringify(TEXT)});
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  localStorage.setItem("worldcrafter:" + world + ":backend-profile", JSON.stringify({ name: "Stub", kind: "generic", baseUrl: location.origin + "/v1", model: "stub", sampler: {} }));
  return true;
})()`;
};
