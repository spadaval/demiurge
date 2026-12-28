/**
 * The Etudes page's reading of the story: each Etude with how it stands at a
 * moment, when it runs, and what it is linked with. Pure functions of a
 * `Story`; `./planning-etudes.tsx` sets them.
 */

import { etudeEnds, etudeTitle } from "~/story/event-changes";
import { eventsInStoryOrder } from "~/story/order";
import { formatRef } from "~/story/refs";
import { storyWithBeatLinks } from "~/story/scene-links";
import {
  type Etude,
  type Ref,
  refExists,
  type Scene,
  type Story,
} from "~/story/story";
import { sceneWorldContext, worldStateAt } from "~/story/world-state";
import { compileChronology } from "~/time/chronology";
import type { EventId, Timeline } from "~/time/timeline";
import { worldPosition } from "./inspector-model";
import { coordinate } from "./timeline-model";

/** `uncertain` when the order of events doesn't say. */
export type EtudeStatus = "active" | "dormant" | "ended" | "uncertain";

/** The kinds of record an Etude is linked with, as its page groups them. */
export const ETUDE_LINKS = {
  events: ["event"],
  scenes: ["scene"],
  involved: ["actor", "object", "entity"],
  drives: ["drive"],
  questions: ["openQuestion"],
} as const satisfies Record<string, readonly Ref["kind"][]>;
export type EtudeLinkGroup = keyof typeof ETUDE_LINKS;

/** One end of an Etude's time: its event, and its date where it has one. */
export interface EtudeEnd {
  readonly event: EventId;
  readonly date: string | null;
}

export interface EtudeEntry {
  readonly etude: Etude;
  readonly title: string;
  readonly status: EtudeStatus;
  /** What a World Etude runs between; a Story one has neither. */
  readonly since: EtudeEnd | null;
  readonly until: EtudeEnd | null;
  /** The first and last scene linked with it, as the book has them. */
  readonly scenes: readonly [first: Scene, last: Scene] | null;
  readonly links: Readonly<Record<EtudeLinkGroup, readonly Ref[]>>;
}

/** After every event and every scene. */
export const AT_THE_END = "";

/** The moment the page opens on: where the writing has got to in the world,
 * which is the last scene that something happens in. */
export const latestMoment = (story: Story): string =>
  storyWithBeatLinks(story)
    .scenes.filter((s) => s.depicts.length > 0)
    .at(-1)?.id ?? AT_THE_END;

/** The timeline with one more event, later than every other. */
function withEnd(timeline: Timeline): { timeline: Timeline; end: EventId } {
  const { events } = timeline;
  let end = "the-end";
  while (events.some(({ id }) => id === end)) end += "-";
  return {
    end,
    timeline: {
      ...timeline,
      events: [...events, { id: end, label: "", summary: "" }],
      constraints: [
        ...timeline.constraints,
        ...events.map(({ id }, i) => ({
          id: `${end}/${i}`,
          a: end,
          relation: "after" as const,
          b: id,
          duration: null,
          authority: { level: "asserted" as const },
        })),
      ],
    },
  };
}

/** How each Etude stands as `scene` opens, or at the end of everything. */
export function etudeStatuses(
  story: Story,
  scene: string,
): ReadonlyMap<string, EtudeStatus> {
  if (story.scenes.some(({ id }) => id === scene)) {
    const { worldEtudes, storyEtudes } = sceneWorldContext(
      story,
      compileChronology(story.timeline, []),
      scene,
    );
    return new Map(
      [...worldEtudes, ...storyEtudes].map(({ etude, status }) => [
        etude.id,
        status,
      ]),
    );
  }
  const { timeline, end } = withEnd(story.timeline);
  const { worldEtudes } = worldStateAt(
    { ...story, timeline },
    compileChronology(timeline, []),
    end,
  );
  const world = new Map(worldEtudes.map((e) => [e.etude.id, e.status]));
  // Past the last scene, whatever a scene has told of is told.
  const told = new Set(
    story.etudeLinks.flatMap(({ etudeId, target }) =>
      target.kind === "scene" && refExists(story, target) ? etudeId : [],
    ),
  );
  return new Map(
    story.etudes.map(({ id }) => [
      id,
      world.get(id) ?? (told.has(id) ? "ended" : "dormant"),
    ]),
  );
}

const STATUS_ORDER: readonly EtudeStatus[] = [
  "active",
  "uncertain",
  "dormant",
  "ended",
];

/** Every Etude: those under way first, then by when they begin. */
export function etudeEntries(story: Story, scene: string): EtudeEntry[] {
  const statuses = etudeStatuses(story, scene);
  const events = new Map(eventsInStoryOrder(story).map(({ id }, i) => [id, i]));
  const order = new Map<string, number>([
    ...[...events].map(([id, i]) => [`event:${id}`, i] as const),
    ...story.scenes.map(({ id }, i) => [`scene:${id}`, i] as const),
  ]);
  const place = (ref: Ref) => order.get(formatRef(ref)) ?? 0;
  const linked = new Map<string, Ref[]>();
  for (const { etudeId, target } of story.etudeLinks)
    if (refExists(story, target))
      linked.set(etudeId, [...(linked.get(etudeId) ?? []), target]);
  const end = (event: EventId | undefined): EtudeEnd | null => {
    if (event === undefined || !events.has(event)) return null;
    const position = worldPosition(story, event);
    return { event, date: position ? coordinate(story, position) : null };
  };
  const begins = ({ since }: EtudeEntry) =>
    since ? (events.get(since.event) ?? 0) : -1;
  return story.etudes
    .map((etude): EtudeEntry => {
      const refs = linked.get(etude.id) ?? [];
      const of = (group: EtudeLinkGroup) =>
        refs
          .filter(({ kind }) =>
            (ETUDE_LINKS[group] as readonly string[]).includes(kind),
          )
          .sort((a, b) => place(a) - place(b));
      const told = of("scenes").flatMap(
        ({ id }) => story.scenes.find((s) => s.id === id) ?? [],
      );
      const [first, last] = [told[0], told.at(-1)];
      const ends = etudeEnds(etude);
      return {
        etude,
        title: etudeTitle(etude),
        status: statuses.get(etude.id) ?? "uncertain",
        since: end(ends.since),
        until: end(ends.until),
        scenes: first && last ? [first, last] : null,
        links: {
          events: of("events"),
          scenes: of("scenes"),
          involved: of("involved"),
          drives: of("drives"),
          questions: of("questions"),
        },
      };
    })
    .sort(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        begins(a) - begins(b) ||
        a.title.localeCompare(b.title),
    );
}

/** The Etudes an event is linked with, by name. */
export const etudesOfEvent = (story: Story, event: EventId): Etude[] =>
  story.etudes
    .filter(({ id }) =>
      story.etudeLinks.some(
        ({ etudeId, target }) =>
          etudeId === id && target.kind === "event" && target.id === event,
      ),
    )
    .sort((a, b) => etudeTitle(a).localeCompare(etudeTitle(b)));

/** The events of an Etude: those linked with it, and a World one's two ends. */
export function eventsOfEtude(
  story: Story,
  id: string,
): ReadonlySet<EventId> | null {
  const etude = story.etudes.find((e) => e.id === id);
  if (!etude) return null;
  const { since, until } = etudeEnds(etude);
  return new Set([
    ...story.etudeLinks.flatMap(({ etudeId, target }) =>
      etudeId === id && target.kind === "event" ? [target.id] : [],
    ),
    ...[since, until].filter((e) => e !== undefined),
  ]);
}

// ── The form ─────────────────────────────────────────────────────────────

/** An Etude as its form has it. An empty `since` or `until` names no event. */
export interface EtudeFields {
  readonly title: string;
  readonly summary: string;
  readonly scope: Etude["scope"];
  readonly since: string;
  readonly until: string;
  readonly outcome: NonNullable<Etude["outcome"]>;
}

export const etudeFields = (etude?: Etude): EtudeFields => ({
  title: etude?.title ?? "",
  summary: etude?.summary ?? "",
  scope: etude?.scope ?? "world",
  since: etude?.since ?? "",
  until: etude?.until ?? "",
  outcome: etude?.outcome ?? "resolved",
});

/**
 * `etude` with what the form changed and nothing else, so that what another
 * device set meanwhile stays.
 */
export function withFields(
  etude: Etude | undefined,
  id: string,
  was: EtudeFields,
  now: EtudeFields,
): Etude {
  const all = etudeFields(etude);
  const next: EtudeFields = {
    title: now.title === was.title ? all.title : now.title.trim(),
    summary: now.summary === was.summary ? all.summary : now.summary.trim(),
    scope: now.scope === was.scope ? all.scope : now.scope,
    since: now.since === was.since ? all.since : now.since,
    until: now.until === was.until ? all.until : now.until,
    outcome: now.outcome === was.outcome ? all.outcome : now.outcome,
  };
  // How it ended is only said of one that did, and once it is said.
  const said =
    etude?.outcome !== undefined ||
    now.outcome !== was.outcome ||
    now.until !== was.until;
  return {
    id,
    title: next.title,
    summary: next.summary,
    scope: next.scope,
    ...(next.since === "" ? {} : { since: next.since }),
    ...(next.until === "" ? {} : { until: next.until }),
    ...(next.until !== "" && said ? { outcome: next.outcome } : {}),
    // The form doesn't show it, and saves the whole Etude.
    ...(etude?.trajectory === undefined
      ? {}
      : { trajectory: etude.trajectory }),
  };
}
