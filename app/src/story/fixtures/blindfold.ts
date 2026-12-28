/**
 * A world for `../actor-sim.test.ts` and `../../agent/simulate.test.ts`, whose
 * words say who may be given them as the feast opens: a word with `MARA_` in it
 * is for Mara's Player alone, `TAM_` for Tam's, `BOTH_` for either, and `HIDE_`
 * for no Player. Every ID starts with `idx-`, and no Player is given one.
 *
 * The fire comes first, then the vow, the feast, the trial and the wedding.
 * Nothing says when the flood is. Between the fire and the feast come the raid,
 * the swap, the rite, the oath and the theft, in no order among themselves.
 *
 * The guild has a record of one thing of every kind that knowledge can be of
 * (`SECRETS`), which nobody else may have. Mara knows of each record that the
 * guild has it. She also knows that Tam knows of each.
 */
import { emptyTimeline } from "../../time/timeline";
import type { Authority } from "../../world/facts";
import {
  type Knowledge,
  newStory,
  type Ref,
  type Scene,
  type Story,
  type StoryRule,
} from "../story";

const authority: Authority = { level: "asserted" };
const EVENTS = ["fire", "vow", "feast", "trial", "wedding"];
const before = EVENTS.slice(1).map((b, i) => ({
  id: `idx-c${i}`,
  a: `idx-${EVENTS[i]}`,
  b: `idx-${b}`,
  relation: "before" as const,
  duration: null,
  authority,
}));

/** Over by the feast. */
const PAST = ["raid", "swap", "rite", "oath", "theft"];
const between = PAST.flatMap((id) =>
  [
    ["idx-fire", `idx-${id}`],
    [`idx-${id}`, "idx-feast"],
  ].map(([a = "", b = ""]) => ({
    id: `${a}-${b}`,
    a,
    b,
    relation: "before" as const,
    duration: null,
    authority,
  })),
);

/** What knowledge can be of. Nothing stored names a rule (`../ref.ts`). */
export type Knowable = Exclude<Ref["kind"], "rule">;

/** The guild's, one of each kind. A new kind has to be given one here. */
export const SECRETS: Readonly<Record<Knowable, Ref>> = {
  actor: { kind: "actor", id: "idx-cult" },
  drive: { kind: "drive", id: "idx-guild-want" },
  fact: { kind: "fact", id: "idx-curse" },
  readerQuestion: { kind: "readerQuestion", id: "idx-who" },
  event: { kind: "event", id: "idx-theft" },
  scene: { kind: "scene", id: "idx-first" },
  openQuestion: { kind: "openQuestion", id: "idx-why" },
  version: { kind: "version", id: "idx-other-lie" },
  knowledge: { kind: "knowledge", id: "idx-k-cult" },
  object: { kind: "object", id: "idx-knife" },
  entity: { kind: "entity", id: "idx-crypt" },
  count: { kind: "count", id: "idx-debts" },
  candidate: { kind: "candidate", questionId: "idx-why", id: "idx-because" },
  beat: { kind: "beat", sceneId: "idx-feast", id: "idx-toast" },
};
const nested = Object.values(SECRETS).flatMap((what): Knowledge[] => {
  const [guild, tam] = [`idx-guild-${what.kind}`, `idx-tam-${what.kind}`];
  const knows = (id: string, who: string, of: Ref): Knowledge => ({
    id,
    actor: who,
    how: "knows",
    what: of,
  });
  return [
    knows(guild, "idx-guild", what),
    knows(tam, "idx-tam", { kind: "knowledge", id: guild }),
    knows(`idx-mara-of-${guild}`, "idx-mara", { kind: "knowledge", id: guild }),
    knows(`idx-mara-of-${tam}`, "idx-mara", { kind: "knowledge", id: tam }),
  ];
});

const actor = (id: string): Ref => ({ kind: "actor", id: `idx-${id}` });
const ref = (
  kind: "fact" | "event" | "version" | "object",
  id: string,
): Ref => ({
  kind,
  id: `idx-${id}`,
});

const scene = (id: string, more: Partial<Scene> = {}): Scene => ({
  id: `idx-${id}`,
  title: `HIDE_scene_title_${id}`,
  summary: `HIDE_scene_summary_${id}`,
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...more,
});

const rule: StoryRule = {
  id: "idx-rule",
  name: "HIDE_rule_name",
  description: "HIDE_rule_description",
  enabled: true,
  code: `(world) => world.story.facts.some((f) => f.text.includes("NEVER"))
    ? [{ message: "HIDE_rule_message", refs: [] }] : [] // HIDE_rule_code`,
};

export const blindfold: Story = {
  ...newStory("HIDE_premise"),
  actors: [
    {
      id: "idx-mara",
      name: "BOTH_Mara",
      kind: "person",
      summary: "MARA_summary",
      notes: "HIDE_mara_notes",
      aliases: ["HIDE_mara_alias"],
      tags: ["HIDE_mara_tag"],
      status: "HIDE_mara_article_status",
    },
    {
      id: "idx-tam",
      name: "BOTH_Tam",
      kind: "person",
      summary: "TAM_summary",
      notes: "HIDE_tam_notes",
    },
    {
      id: "idx-guild",
      name: "BOTH_guild",
      kind: "organization",
      summary: "HIDE_guild_summary",
      notes: "HIDE_guild_notes",
    },
    {
      id: "idx-cult",
      name: "HIDE_group_joined_later",
      kind: "organization",
      notes: "",
    },
  ],
  objects: [
    {
      id: "idx-ring",
      name: "MARA_ring",
      summary: "HIDE_ring_summary",
      notes: "HIDE_ring_notes",
    },
    { id: "idx-poison", name: "HIDE_uncertain_item", notes: "" },
    { id: "idx-crown", name: "HIDE_item_from_this_event", notes: "" },
    { id: "idx-letter", name: "TAM_letter", notes: "" },
    { id: "idx-knife", name: "HIDE_pacing_plant", notes: "" },
    { id: "idx-cup", name: "HIDE_paid_plant", notes: "" },
  ],
  entities: [
    {
      id: "idx-hall",
      name: "MARA_hall",
      kind: "place",
      notes: "HIDE_hall_notes",
    },
    { id: "idx-crypt", name: "HIDE_crypt", kind: "place", notes: "" },
  ],
  drives: [
    {
      id: "idx-guild-want",
      actorId: "idx-guild",
      want: "HIDE_guild_want",
      stakes: "HIDE_guild_stakes",
      method: "HIDE_guild_method",
      origins: [],
      relations: [],
      turns: [],
    },
    {
      id: "idx-revenge",
      actorId: "idx-mara",
      want: "MARA_want",
      stakes: "MARA_stakes",
      method: "MARA_method",
      origins: ["idx-fire"],
      relations: [{ to: "idx-escape", type: "opposes" }],
      turns: [
        {
          how: "flipped",
          at: "idx-trial",
          into: "idx-mercy",
          note: "HIDE_future_turn_note",
        },
      ],
    },
    {
      id: "idx-mercy",
      actorId: "idx-mara",
      want: "HIDE_future_want",
      stakes: "HIDE_future_stakes",
      method: "",
      origins: ["idx-trial"],
      relations: [],
      turns: [],
    },
    {
      id: "idx-marry",
      actorId: "idx-mara",
      want: "MARA_past_want",
      stakes: "HIDE_past_stakes",
      method: "HIDE_past_method",
      origins: [],
      relations: [],
      turns: [{ how: "renounced", at: "idx-vow", note: "HIDE_past_turn_note" }],
    },
    {
      id: "idx-swim",
      actorId: "idx-mara",
      want: "HIDE_uncertain_want",
      stakes: "",
      method: "",
      origins: ["idx-flood"],
      relations: [],
      turns: [],
    },
    {
      id: "idx-escape",
      actorId: "idx-tam",
      want: "TAM_want",
      stakes: "TAM_stakes",
      method: "TAM_method",
      origins: [],
      relations: [],
      turns: [],
    },
  ],
  facts: [
    { id: "idx-will", text: "MARA_fact", about: [actor("tam")] },
    { id: "idx-heir", text: "TAM_secret_fact", about: [actor("mara")] },
    { id: "idx-curse", text: "HIDE_unrecorded_fact", about: [actor("mara")] },
    { id: "idx-exile", text: "HIDE_fact_learned_later", about: [] },
    { id: "idx-old", text: "HIDE_fact_forgotten", about: [] },
    { id: "idx-river", text: "HIDE_fact_learned_whenever", about: [] },
  ],
  timeline: {
    ...emptyTimeline,
    events: [
      {
        id: "idx-fire",
        label: "HIDE_true_label",
        summary: "HIDE_true_summary",
        tags: ["HIDE_event_tag"],
        location: { kind: "entity", id: "idx-hall" },
      },
      { id: "idx-vow", label: "BOTH_vow", summary: "BOTH_vow_summary" },
      {
        id: "idx-feast",
        label: "HIDE_outcome_label",
        summary: "HIDE_outcome_summary",
      },
      {
        id: "idx-trial",
        label: "HIDE_trial_label",
        summary: "HIDE_trial_summary",
        canon: true,
      },
      {
        id: "idx-wedding",
        label: "HIDE_wedding_label",
        summary: "HIDE_wedding_summary",
      },
      {
        id: "idx-flood",
        label: "HIDE_flood_label",
        summary: "HIDE_flood_summary",
      },
      // Mara was there. She has forgotten the raid, and only learns at the
      // trial what the swap was.
      {
        id: "idx-raid",
        label: "HIDE_forgotten_label",
        summary: "HIDE_forgotten_summary",
      },
      {
        id: "idx-swap",
        label: "HIDE_realized_later_label",
        summary: "HIDE_realized_later_summary",
      },
      // Her guild took part in the oath, and the cult, which she joins later,
      // in the rite.
      { id: "idx-oath", label: "MARA_oath", summary: "MARA_oath_summary" },
      {
        id: "idx-rite",
        label: "HIDE_rite_label",
        summary: "HIDE_rite_summary",
      },
      {
        id: "idx-theft",
        label: "HIDE_theft_label",
        summary: "HIDE_theft_summary",
      },
    ],
    constraints: [...before, ...between],
  },
  participants: [
    { event: "idx-fire", who: actor("mara"), role: "HIDE_role" },
    { event: "idx-vow", who: actor("mara"), role: "" },
    { event: "idx-vow", who: actor("tam"), role: "" },
    { event: "idx-feast", who: actor("mara"), role: "" },
    { event: "idx-trial", who: actor("mara"), role: "" },
    { event: "idx-flood", who: actor("mara"), role: "" },
    { event: "idx-raid", who: actor("mara"), role: "" },
    { event: "idx-swap", who: actor("mara"), role: "" },
    { event: "idx-oath", who: actor("guild"), role: "" },
    { event: "idx-rite", who: actor("cult"), role: "" },
  ],
  versions: [
    {
      id: "idx-lie",
      event: "idx-fire",
      text: "MARA_false_telling",
      by: ["idx-tam"],
    },
    {
      id: "idx-other-lie",
      event: "idx-fire",
      text: "HIDE_version_unheard",
      by: ["idx-guild"],
    },
    {
      id: "idx-foretold",
      event: "idx-wedding",
      text: "HIDE_version_of_the_future",
      by: [],
    },
  ],
  knowledge: [
    {
      id: "idx-k-lie",
      actor: "idx-mara",
      how: "believes",
      what: ref("version", "lie"),
      since: "idx-vow",
    },
    {
      id: "idx-k-will",
      actor: "idx-mara",
      how: "knows",
      what: ref("fact", "will"),
    },
    {
      id: "idx-k-heir",
      actor: "idx-tam",
      how: "knows",
      what: ref("fact", "heir"),
    },
    // She knows that he has a secret, which doesn't tell her the secret.
    {
      id: "idx-k-k",
      actor: "idx-mara",
      how: "knows",
      what: { kind: "knowledge", id: "idx-k-heir" },
    },
    {
      id: "idx-k-exile",
      actor: "idx-mara",
      how: "knows",
      what: ref("fact", "exile"),
      since: "idx-feast",
    },
    {
      id: "idx-k-old",
      actor: "idx-mara",
      how: "knows",
      what: ref("fact", "old"),
      until: "idx-vow",
    },
    {
      id: "idx-k-river",
      actor: "idx-mara",
      how: "knows",
      what: ref("fact", "river"),
      since: "idx-flood",
    },
    // Records without a date, of what hasn't happened yet.
    {
      id: "idx-k-wedding",
      actor: "idx-mara",
      how: "knows",
      what: ref("event", "wedding"),
    },
    {
      id: "idx-k-foretold",
      actor: "idx-mara",
      how: "believes",
      what: ref("version", "foretold"),
    },
    {
      id: "idx-k-count",
      actor: "idx-mara",
      how: "knows",
      what: { kind: "count", id: "idx-guards" },
    },
    {
      id: "idx-k-hall",
      actor: "idx-mara",
      how: "knows",
      what: { kind: "entity", id: "idx-hall" },
    },
    {
      id: "idx-k-scene",
      actor: "idx-mara",
      how: "knows",
      what: { kind: "scene", id: "idx-after" },
    },
    {
      id: "idx-k-raid",
      actor: "idx-mara",
      how: "knows",
      what: ref("event", "raid"),
      until: "idx-vow",
    },
    {
      id: "idx-k-swap",
      actor: "idx-mara",
      how: "knows",
      what: ref("event", "swap"),
      since: "idx-trial",
    },
    {
      id: "idx-k-cult",
      actor: "idx-cult",
      how: "knows",
      what: ref("fact", "old"),
    },
    ...nested,
  ],
  memberships: [
    { id: "idx-m1", member: "idx-mara", group: "idx-guild", since: "idx-fire" },
    { id: "idx-m2", member: "idx-mara", group: "idx-cult", since: "idx-trial" },
  ],
  relationships: [
    {
      id: "idx-tie",
      from: actor("tam"),
      to: actor("mara"),
      kind: "hide_secret_father_of",
      note: "HIDE_tie_note",
    },
  ],
  entityStates: [
    {
      id: "idx-s1",
      subject: actor("mara"),
      attribute: "status",
      value: "MARA_status",
      note: "HIDE_state_note",
    },
    {
      id: "idx-s2",
      subject: actor("mara"),
      attribute: "status",
      event: "idx-feast",
      value: "HIDE_status_after_this_event",
    },
    {
      id: "idx-s3",
      subject: actor("mara"),
      attribute: "mood",
      event: "idx-flood",
      value: "HIDE_uncertain_state",
    },
    {
      id: "idx-s4",
      subject: actor("mara"),
      attribute: "location",
      value: { kind: "entity", id: "idx-hall" },
    },
    {
      id: "idx-s5",
      subject: actor("tam"),
      attribute: "status",
      value: "TAM_status",
    },
    {
      id: "idx-s6",
      subject: ref("object", "ring"),
      attribute: "heldBy",
      event: "idx-vow",
      value: actor("mara"),
    },
    {
      id: "idx-s7",
      subject: ref("object", "poison"),
      attribute: "heldBy",
      event: "idx-flood",
      value: actor("mara"),
    },
    {
      id: "idx-s8",
      subject: ref("object", "crown"),
      attribute: "heldBy",
      event: "idx-feast",
      value: actor("mara"),
    },
    {
      id: "idx-s9",
      subject: ref("object", "letter"),
      attribute: "heldBy",
      value: actor("tam"),
    },
  ],
  counts: [
    {
      id: "idx-guards",
      label: "MARA_guards",
      notes: "HIDE_count_notes",
      threshold: 10,
      values: [
        { at: "idx-vow", value: 9, note: "HIDE_count_value_note" },
        { at: "idx-feast", value: 77, note: "" },
      ],
    },
    {
      id: "idx-debts",
      label: "HIDE_debts",
      notes: "",
      values: [{ at: "idx-vow", value: 5, note: "" }],
    },
  ],
  etudes: [
    {
      id: "idx-war",
      title: "HIDE_front_title",
      summary: "HIDE_front_summary",
      scope: "world",
      since: "idx-fire",
      trajectory: "HIDE_front_trajectory",
    },
  ],
  readerQuestions: [
    {
      id: "idx-who",
      question: "HIDE_reader_question",
      opensAt: "idx-first",
    },
  ],
  openQuestions: [
    {
      id: "idx-why",
      question: "HIDE_open_question",
      about: [],
      candidates: [
        { id: "idx-because", answer: "HIDE_candidate", touches: [] },
      ],
      conflict: false,
    },
  ],
  causes: [{ cause: "idx-fire", effect: "idx-trial" }],
  scenes: [
    scene("first", {
      depicts: ["idx-vow"],
      plants: [ref("object", "knife"), ref("object", "cup")],
    }),
    scene("second", { paysOff: [ref("object", "cup")] }),
    scene("feast", {
      actors: ["idx-mara", "idx-tam"],
      viewpoint: "idx-mara",
      depicts: ["idx-feast"],
      beats: ["idx-toast", "idx-unmask"],
    }),
    scene("after", {
      depicts: ["idx-trial"],
      reveals: [ref("fact", "curse"), ref("event", "fire")],
    }),
    // It shows nothing, so nothing says when it is.
    scene("unplaced"),
    // It shows two events that no order tells apart.
    scene("unordered", { depicts: ["idx-flood", "idx-vow"] }),
    ...["a", "b", "c"].map((id) => scene(id)),
  ],
  beats: [
    {
      id: "idx-toast",
      sceneId: "idx-feast",
      name: "HIDE_beat_name",
      summary: "HIDE_beat_summary",
      purpose: "HIDE_beat_purpose",
    },
    {
      id: "idx-unmask",
      sceneId: "idx-feast",
      name: "HIDE_later_beat_name",
      summary: "HIDE_later_beat_summary",
      purpose: "",
      learns: "HIDE_later_beat_learns",
      holdsBack: "HIDE_later_beat_holds_back",
      reveals: [ref("fact", "curse")],
    },
  ],
  rules: [rule],
};
