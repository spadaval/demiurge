/**
 * A world with eras for the pictures of the Timeline: a long past, a war with
 * its days and hours inside it, and events nobody has dated yet. The nine days
 * at Low Gate have all that the event editor can show.
 */
import { applyStoryCommands, type StoryCommand } from "../src/story/commands";
import { storyToRecords } from "../src/story/store";
import { newStory, type Story } from "../src/story/story";
import { WORLD_FRAME } from "../src/time/timeline";

/** JavaScript that makes `story` the story of the world a page has open. */
export const seedStory = (story: Story) => `(async () => {
  const world = new URLSearchParams(location.search).get("world");
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("worldcrafter-" + world);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = db.transaction("storyRecords", "readwrite");
  for (const record of ${JSON.stringify(storyToRecords(story)._unsafeUnwrap())})
    tx.objectStore("storyRecords").put({ ...record, updatedAt: 1 });
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  return true;
})()`;

interface Entry {
  readonly id: string;
  readonly label: string;
  /** The world's own years: `BL` counts back from 0, `LY` on from it. */
  readonly at?: readonly [start: number, end?: number, precision?: string];
  readonly in?: string;
  readonly who?: readonly string[];
  readonly because?: string;
}

const EVENTS: readonly Entry[] = [
  {
    id: "salt",
    label: "The salt road is cut through the Hessel hills",
    at: [-912],
  },
  {
    id: "kilns",
    label: "Forty kilns burn on the north shore",
    at: [-640, -611],
  },
  { id: "war", label: "The Kiln War", at: [-41, -37], who: ["senna", "ovrin"] },
  {
    id: "march",
    label: "The potters march on Quay Hessel",
    at: [-41, -40, "spring"],
    in: "war",
  },
  {
    id: "siege",
    label: "The nine days at Low Gate",
    at: [-39],
    in: "war",
    because: "march",
    who: ["senna", "ovrin", "guard"],
  },
  {
    id: "first",
    label: "The first day: the gate is glazed shut",
    at: [-39],
    in: "siege",
  },
  { id: "ninth", label: "The ninth day", at: [-39], in: "siege" },
  {
    id: "dawn",
    label: "Senna climbs the flue before dawn",
    at: [-39],
    in: "ninth",
    who: ["senna"],
  },
  {
    id: "bell",
    label: "Someone rings the noon bell at the wrong hour",
    at: [-39],
    in: "ninth",
  },
  {
    id: "count",
    label: "The defenders are counted, and one is missing",
    in: "siege",
  },
  {
    id: "terms",
    label: "Terms are signed on an unfired plate",
    at: [-38],
    in: "war",
    because: "siege",
  },
  {
    id: "lamps",
    label: "The harbour lamps are lit for the first time",
    at: [1],
    because: "terms",
  },
  {
    id: "ferry",
    label: "Ovrin’s daughter buys the last ferry",
    at: [212, 213, "late autumn"],
    who: ["tamsin"],
  },
  {
    id: "dark",
    label: "One lamp goes dark and nobody admits to it",
    at: [240],
    who: ["tamsin"],
    because: "ferry",
  },
  { id: "letter", label: "A letter arrives in Senna’s hand", who: ["tamsin"] },
  { id: "plate", label: "The unfired plate goes missing" },
  { id: "flood", label: "The lower town floods" },
  {
    id: "sluice",
    label: "The sluice at Low Gate gives way",
    at: [231],
    in: "flood",
  },
];

const people = {
  senna: "Senna Varr",
  ovrin: "Ovrin Pask",
  tamsin: "Tamsin Pask",
  guard: "The Harbour Guard",
};

/** What the siege is told of, and what it changes. */
const SIEGE = {
  summary:
    "The potters hold the gate for nine days against the harbour guard, with kiln bricks and wet clay. Nobody agrees on who opened it.",
  roles: {
    senna: "holds the flue door",
    ovrin: "commands the guard",
    guard: "",
  } as Readonly<Record<string, string>>,
} as const;
const event = (id: string) => ({ kind: "event", id }) as const;

const base = newStory("A harbour lit by a war its people won’t speak of.");
const eventful: Story = {
  ...base,
  wikiSeeded: true,
  eraConfig: {
    eras: [
      {
        id: "before",
        label: "BL",
        name: "Before the Lamps",
        direction: "backward",
        epoch: 0,
      },
      {
        id: "lamp",
        label: "LY",
        name: "Lamp Years",
        direction: "forward",
        epoch: 0,
        present: 240,
      },
    ],
  },
  actors: Object.entries(people).map(([id, name]) => ({
    id,
    name,
    notes: "",
    kind: id === "guard" ? "organization" : "person",
  })),
  participants: EVENTS.flatMap(({ id, who = [] }) =>
    who.map((person) => ({
      event: id,
      who: { kind: "actor" as const, id: person },
      role: id === "siege" ? (SIEGE.roles[person] ?? "") : "",
    })),
  ),
  versions: [
    {
      id: "flue",
      event: "siege",
      text: "The gate was never opened. The guard came up through the flue.",
      by: ["senna"],
    },
    {
      id: "key",
      event: "siege",
      text: "A potter sold the key on the eighth night.",
      by: ["ovrin", "guard"],
    },
  ],
  objects: [{ id: "key", name: "The gate key", notes: "" }],
  relationships: [
    {
      id: "sworn",
      from: { kind: "actor", id: "ovrin" },
      to: { kind: "actor", id: "senna" },
      kind: "protects",
      inverseKind: "protected by",
      note: "",
      until: "siege",
    },
  ],
  entityStates: [
    {
      id: "key-start",
      subject: { kind: "object", id: "key" },
      attribute: "heldBy",
      value: { kind: "actor", id: "ovrin" },
    },
    {
      id: "key-siege",
      subject: { kind: "object", id: "key" },
      attribute: "heldBy",
      event: "siege",
      value: { kind: "actor", id: "senna" },
    },
    {
      id: "senna-siege",
      subject: { kind: "actor", id: "senna" },
      attribute: "status",
      event: "siege",
      value: "wounded",
    },
  ],
  etudes: [
    {
      id: "gate",
      title: "Who opened Low Gate",
      summary: "",
      scope: "world",
      since: "siege",
    },
    {
      id: "water",
      title: "The water comes back",
      summary: "",
      scope: "world",
      since: "sluice",
    },
  ],
  etudeLinks: [
    { etudeId: "gate", target: event("terms") },
    { etudeId: "gate", target: event("letter") },
  ],
  memberships: [
    { id: "ovrin-guard", member: "ovrin", group: "guard", until: "siege" },
  ],
  facts: [
    {
      id: "flue-open",
      text: "The great flue was never bricked up.",
      about: [event("siege")],
    },
  ],
  knowledge: [
    {
      id: "senna-flue",
      actor: "senna",
      how: "knows",
      what: { kind: "fact", id: "flue-open" },
      since: "siege",
    },
    {
      id: "tamsin-siege",
      actor: "tamsin",
      how: "believes",
      what: event("siege"),
    },
  ],
  drives: [
    {
      id: "hold",
      actorId: "senna",
      want: "Hold the gate until the clay dries",
      stakes: "",
      method: "",
      origins: ["march"],
      relations: [],
      turns: [
        {
          how: "replaced",
          at: "siege",
          into: "name",
          note: "Nine days without a kiln lit.",
        },
      ],
    },
    {
      id: "name",
      actorId: "senna",
      want: "Find out who opened it",
      stakes: "",
      method: "",
      origins: ["siege"],
      relations: [],
      turns: [],
    },
  ],
  openQuestions: [
    {
      id: "opened",
      question: "Who opened Low Gate?",
      about: [event("siege")],
      conflict: false,
      candidates: [],
    },
  ],
  causes: EVENTS.flatMap(({ id, because }) =>
    because ? [{ cause: because, effect: id }] : [],
  ),
  timeline: {
    ...base.timeline,
    events: EVENTS.map(({ id, label, in: parentEventId }) => ({
      id,
      label,
      summary: id === "siege" ? SIEGE.summary : "",
      ...(parentEventId ? { parentEventId } : {}),
    })),
    positions: EVENTS.flatMap(({ id, at }) =>
      at
        ? [
            {
              event: id,
              frame: WORLD_FRAME,
              start: at[0],
              end: at[1] ?? at[0] + 1,
              precision: at[2] ?? null,
              authority: { level: "asserted" as const },
            },
          ]
        : [],
    ),
    constraints: (
      [
        ["dawn", "bell"],
        ["dark", "letter"],
        ["letter", "plate"],
      ] as const
    ).map(([a, b]) => ({
      id: `${a}-${b}`,
      a,
      relation: "before",
      b,
      duration: null,
      authority: { level: "asserted" },
    })),
  },
};

const scenes = [
  { id: "clay", title: "Wet clay", depicts: ["siege"] },
  { id: "door", title: "The flue door", depicts: ["siege", "dawn"] },
];
const { story: world } = applyStoryCommands(
  eventful,
  scenes.flatMap(({ id, title, depicts }): StoryCommand[] => [
    { type: "addScene", id, title, summary: "" },
    { type: "setSceneEvents", id, depicts },
  ]),
)._unsafeUnwrap();

export const ERAS_WORLD = seedStory(world);

/** The same, after two devices each put one event inside the other. */
export const LOOPED_WORLD = seedStory({
  ...world,
  timeline: {
    ...world.timeline,
    events: world.timeline.events.map((event) =>
      event.id === "plate"
        ? { ...event, parentEventId: "letter" }
        : event.id === "letter"
          ? { ...event, parentEventId: "plate" }
          : event,
    ),
  },
});
