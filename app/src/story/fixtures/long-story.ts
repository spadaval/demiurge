import type { TimeEvent } from "../../time/timeline";
import { WORLD_FRAME } from "../../time/timeline";
import {
  type Beat,
  type EntityState,
  newStory,
  type Scene,
  type Story,
} from "../story";

/**
 * A long book for trials of size: `scenes` scenes, half as many events again,
 * each placed on the calendar but for one in five, and people who move about
 * and learn of them.
 */
export function longStory(scenes = 200): Story {
  const count = Math.round(scenes * 1.5);
  const people = Array.from({ length: 30 }, (_, i) => `p${i}`);
  const spots = Array.from({ length: 12 }, (_, i) => `l${i}`);
  const pick = <T>(list: readonly T[], i: number) => list[i % list.length] as T;
  const story = newStory("The long story");
  const events = Array.from(
    { length: count },
    (_, i): TimeEvent => ({
      id: `e${i}`,
      label: `Event ${i}`,
      summary: "Something happens that matters to several people. ".repeat(3),
      location: { kind: "entity", id: pick(spots, i * 7) },
    }),
  );
  return {
    ...story,
    actors: people.map((id) => ({
      id,
      name: `Person ${id}`,
      kind: "person",
      notes: "Someone with a past. ".repeat(20),
    })),
    entities: spots.map((id) => ({
      id,
      name: `Place ${id}`,
      kind: "place",
      notes: "A place with a history. ".repeat(20),
    })),
    timeline: {
      ...story.timeline,
      events,
      positions: events.flatMap(({ id }, i) =>
        i % 5 === 4
          ? []
          : [
              {
                event: id,
                frame: WORLD_FRAME,
                start: i,
                end: i,
                precision: null,
                authority: { level: "asserted" as const },
              },
            ],
      ),
    },
    participants: events.flatMap(({ id }, i) =>
      [0, 1, 2].map((n) => ({
        event: id,
        who: { kind: "actor" as const, id: pick(people, i * 3 + n) },
        role: "there",
      })),
    ),
    entityStates: events.flatMap(({ id }, i): EntityState[] => [
      {
        id: `s${i}`,
        subject: { kind: "actor", id: pick(people, i * 3) },
        attribute: "location",
        value: { kind: "entity", id: pick(spots, i * 7) },
        event: id,
      },
    ]),
    knowledge: events.map(({ id }, i) => ({
      id: `k${i}`,
      actor: pick(people, i * 3 + 1),
      what: { kind: "event" as const, id },
      how: "knows" as const,
      since: id,
    })),
    facts: events.map(({ id }, i) => ({
      id: `f${i}`,
      text: `Fact ${i} about what happened there.`,
      about: [{ kind: "event" as const, id }],
    })),
    scenes: Array.from(
      { length: scenes },
      (_, i): Scene => ({
        id: `s${i}`,
        title: `Scene ${i}`,
        summary: "What the author means it to do. ".repeat(6),
        actors: [pick(people, i * 3), pick(people, i * 3 + 1)],
        depicts: i % 10 === 9 ? [] : [pick(events, i).id],
        pressures: [],
        reveals: [{ kind: "fact", id: `f${i}` }],
        implies: [],
        withholds: [],
        plants: [],
        paysOff: [],
      }),
    ),
    beats: Array.from(
      { length: scenes * 3 },
      (_, i): Beat => ({
        id: `b${i}`,
        sceneId: `s${Math.floor(i / 3)}`,
        name: `Beat ${i}`,
        summary: "A step of the scene.",
        purpose: "",
      }),
    ),
  };
}

/**
 * `longStory` with `each` typed beats in every scene, and everything else that
 * is read of a story as a whole: counts, motivations, causes, set-ups and
 * their payoffs, reader questions and fixed events.
 */
export function longTypedStory(scenes = 200, each = 10): Story {
  const story = longStory(scenes);
  const { events } = story.timeline;
  const event = (i: number) => `e${i % events.length}`;
  const fact = (i: number) => ({
    kind: "fact" as const,
    id: `f${i % events.length}`,
  });
  return {
    ...story,
    timeline: {
      ...story.timeline,
      events: events.map((e, i) => (i % 25 === 0 ? { ...e, canon: true } : e)),
    },
    causes: events
      .slice(1)
      .map(({ id }, i) => ({ cause: `e${i}`, effect: id })),
    counts: Array.from({ length: 5 }, (_, n) => ({
      id: `c${n}`,
      label: `Count ${n}`,
      notes: "",
      values: Array.from({ length: 20 }, (_, i) => ({
        at: event(n + i * 10),
        value: i,
        note: "",
      })),
    })),
    drives: Array.from({ length: 30 }, (_, n) => ({
      id: `d${n}`,
      actorId: `p${n}`,
      want: `Want ${n}`,
      stakes: "",
      method: "",
      origins: [event(n)],
      relations: [],
      turns: [],
    })),
    readerQuestions: Array.from({ length: 40 }, (_, n) => ({
      id: `q${n}`,
      question: `What of ${n}?`,
      opensAt: `s${(n * 4) % scenes}`,
      ...(n % 5 === 0 ? {} : { answeredAt: `s${(n * 4 + 3) % scenes}` }),
    })),
    scenes: story.scenes.map((scene, i) => ({
      ...scene,
      beats: Array.from({ length: each }, (_, n) => `b${i * each + n}`),
    })),
    beats: story.scenes.flatMap(({ id: sceneId }, i) =>
      Array.from({ length: each }, (_, n): Beat => {
        const at = i * each + n;
        return {
          id: `b${at}`,
          sceneId,
          name: `Beat ${at}`,
          summary: "A step of the scene.",
          purpose: "",
          depicts: [event(i)],
          pressures: [`d${at % 30}`],
          reveals: [fact(at)],
          ...(n === 0 ? { plants: [fact(i + 7)] } : {}),
          ...(n === each - 1 ? { paysOff: [fact(i + 5)] } : {}),
        };
      }),
    ),
  };
}
