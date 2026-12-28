/** Read-only evidence for a scene. Never infer tellings from prose or beat notes. */
import { compareEvents, compileChronology } from "../time/chronology";
import {
  sceneLearning,
  tellingOrder,
  toldBefore,
  type ViewpointTurn,
} from "./learning";
import { eventsInStoryOrder } from "./order";
import { refKey } from "./refs";
import { openingEvents, storyWithBeatLinks } from "./scene-links";
import { type Knowledge, type Ref, refExists, type StoryView } from "./story";

export function sceneCheck(source: StoryView, sceneId: string) {
  const story = storyWithBeatLinks(source);
  const index = story.scenes.findIndex((s) => s.id === sceneId);
  const scene = story.scenes[index];
  if (!scene) return undefined;
  const chronology = compileChronology(story.timeline, []);
  const events = eventsInStoryOrder(story, chronology);
  const learning = sceneLearning(story, events);
  const pointOrder = (a: string, b: string, end: "start" | "end" = "start") => {
    const p = chronology.point(a, end);
    const q = chronology.point(b, "start");
    return p === undefined || q === undefined
      ? "unordered"
      : chronology.comparePoints(p, q);
  };
  const startOrder = (a: string, b: string) => pointOrder(a, b);
  // Search all depicted events: display order cannot establish the opening.
  // A containing interval may start no later than a nested event without
  // establishing a strict start order (the `during` constraint).
  const depicted = openingEvents(story, scene);
  const opens = depicted.find((candidate) =>
    depicted.every((id) =>
      ["before", "same", "same_or_before"].includes(startOrder(candidate, id)),
    ),
  );
  const before = toldBefore(story, index);
  const telling = tellingOrder(story)[index]?.told ?? [];
  const refs = new Map<string, Ref>();
  const add = (ref: Ref) => {
    if (refExists(story, ref)) refs.set(refKey(ref), ref);
  };
  for (const { ref } of [...before.told, ...telling]) add(ref);
  for (const ref of before.withheld) add(ref);
  for (const id of scene.actors) add({ kind: "actor", id });
  if (scene.viewpoint) add({ kind: "actor", id: scene.viewpoint });
  for (const p of story.participants)
    if (scene.depicts.includes(p.event)) add(p.who);
  for (const k of story.knowledge) if (k.actor === scene.viewpoint) add(k.what);
  // Expand typed references only. Free-text beat intentions never enter here.
  let size: number;
  do {
    size = refs.size;
    for (const ref of refs.values()) {
      if (ref.kind === "knowledge") {
        const k = story.knowledge.find((k) => k.id === ref.id);
        if (k) add(k.what);
      }
      if (ref.kind === "version") {
        const v = story.versions.find((v) => v.id === ref.id);
        if (v) add({ kind: "event", id: v.event });
      }
    }
    for (const v of story.versions)
      if (refs.has(refKey({ kind: "event", id: v.event })))
        add({ kind: "version", id: v.id });
    for (const f of story.facts)
      if (f.about.some((r) => refs.has(refKey(r))))
        add({ kind: "fact", id: f.id });
  } while (size !== refs.size);

  const holding = (k: Knowledge) => {
    if (!opens) return "uncertain";
    const since =
      k.since === undefined ? "before" : pointOrder(k.since, opens, "end");
    const until = k.until === undefined ? "after" : startOrder(k.until, opens);
    if (["same", "after", "same_or_after"].includes(since)) return "later";
    if (until === "before") return "ended";
    if (
      since === "before" &&
      ["same", "after", "same_or_after"].includes(until)
    )
      return "holds";
    return "uncertain";
  };
  const viewpoint = story.actors.find((a) => a.id === scene.viewpoint);
  // Reuse the shared typed learning sources, but prove their story-time
  // boundaries. Never use manuscript position or display ranks as evidence.
  const completion = (id: string) => {
    if (!opens) return "uncertain";
    const order = pointOrder(id, opens, "end");
    if (order === "before") return "before";
    if (["same", "after", "same_or_after"].includes(order)) return "atOrAfter";
    return "uncertain";
  };
  const prior = (ids: readonly string[]) => {
    if (ids.length === 0) return "uncertain";
    const times = ids.map(completion);
    if (times.every((time) => time === "before")) return "holds";
    return times.includes("atOrAfter") ? "later" : "uncertain";
  };
  const presence =
    (possible: boolean) => (id: string, ids: readonly string[]) => {
      if (id === viewpoint?.id) return true;
      return story.memberships.some((m) => {
        if (m.member !== viewpoint?.id || m.group !== id) return false;
        if (ids.length === 0) return possible || (!m.since && !m.until);
        // Require membership throughout the evidence interval. An uncertain
        // overlap can support uncertainty, never a definite holding.
        const begins = m.since;
        const ends = m.until;
        const definite = ids.every(
          (event) =>
            (begins === undefined ||
              pointOrder(begins, event, "end") === "before") &&
            (ends === undefined ||
              ["before", "same", "same_or_before"].includes(
                pointOrder(event, ends, "end"),
              )),
        );
        if (definite || !possible) return definite;
        return !ids.every(
          (event) =>
            (begins !== undefined &&
              compareEvents(chronology, event, begins) === "before") ||
            (ends !== undefined &&
              compareEvents(chronology, ends, event) === "before"),
        );
      });
    };
  const fallback = (ref: Ref) => {
    if (!viewpoint || !opens) return "uncertain";
    const sources = (possible: boolean) =>
      learning.evidence(viewpoint.id, ref, index, presence(possible));
    const timing = (source: ReturnType<typeof sources>[number]) =>
      prior("event" in source ? [source.event] : source.scene.depicts);
    if (sources(false).some((e) => timing(e) === "holds")) return "holds";
    return sources(true).some((e) => timing(e) !== "later")
      ? "uncertain"
      : "absent";
  };
  const knowledge = [...refs.values()].map((ref) => {
    const versions = story.versions.filter(
      (v) => ref.kind === "event" && v.event === ref.id,
    );
    const records = story.knowledge.filter(
      (k) =>
        refKey(k.what) === refKey(ref) ||
        (k.what.kind === "version" && versions.some((v) => v.id === k.what.id)),
    );
    const own = records.filter((k) => k.actor === viewpoint?.id);
    const evidence = own.map((record) => ({ record, state: holding(record) }));
    const direct = evidence.filter(
      (e) => refKey(e.record.what) === refKey(ref),
    );
    const held = direct.filter((e) => e.state === "holds");
    const accounts = evidence.filter(
      (e) => e.state === "holds" && e.record.what.kind === "version",
    );
    const inferred =
      direct.length === 0 && accounts.length === 0 && records.length > 0
        ? fallback(ref)
        : undefined;
    const status = !viewpoint
      ? "No viewpoint recorded"
      : ref.kind === "knowledge"
        ? "Knowledge record; subject checked separately"
        : records.length === 0
          ? "Untracked knowledge"
          : !opens || evidence.some((e) => e.state === "uncertain")
            ? "Opening knowledge uncertain"
            : held.length > 0
              ? [
                  ...new Set(
                    held.map((e) =>
                      e.record.how === "knows" ? "Known" : "Believed",
                    ),
                  ),
                ].join(" and ")
              : accounts.length > 0
                ? "Holds a competing account"
                : direct.length > 0
                  ? "No current holding recorded"
                  : inferred === "uncertain"
                    ? "Opening knowledge uncertain"
                    : inferred === "holds"
                      ? "Held by recorded participation or disclosure"
                      : "No holding established at opening";
    return {
      ref,
      status,
      evidence,
      // Tracking by another person is evidence of tracking, not ignorance.
      trackedBy: records.filter((k) => k.actor !== viewpoint?.id),
      turns: viewpoint ? learning.turns(viewpoint.id, ref, scene) : [],
    };
  });
  const places = new Map(events.map((e, i) => [e.id, i]));
  const changes = [
    ...new Map(
      knowledge
        .flatMap((row) => row.turns)
        .map((turn) => [viewpointTurnKey(turn), turn]),
    ).values(),
  ].sort((a, b) => (places.get(a.event) ?? 0) - (places.get(b.event) ?? 0));
  // Both lists answer whether the event finished before opening. An
  // earlier start alone leaves the end of a containing event uncertain.
  const happened: typeof events = [];
  const uncertainEvents: typeof events = [];
  for (const event of events) {
    const timing = completion(event.id);
    if (timing === "before") happened.push(event);
    if (timing === "uncertain") uncertainEvents.push(event);
  }
  return {
    story,
    scene,
    index,
    opens,
    viewpoint,
    timeProblems: chronology.problems,
    happened,
    uncertainEvents,
    depicted: events.filter((e) => scene.depicts.includes(e.id)),
    before,
    telling,
    knowledge,
    changes,
  };
}

/** Structural fields keep valid separators inside IDs from collapsing changes. */
export const viewpointTurnKey = (turn: ViewpointTurn) =>
  JSON.stringify([refKey(turn.what), turn.event, turn.turn, turn.how]);
