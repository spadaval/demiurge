/** Read-only evidence for a scene. Never infer tellings from prose or beat notes. */
import { compareEvents, compileChronology } from "../time/chronology";
import {
  sceneSpan,
  tellingOrder,
  toldBefore,
  viewpointGap,
  viewpointTurns,
} from "./learning";
import { eventsInStoryOrder } from "./order";
import { formatRef } from "./refs";
import { type Knowledge, type Ref, refExists, type Story } from "./story";
import { activeStory } from "./trash";

export function sceneCheck(source: Story, sceneId: string) {
  const story = activeStory(source);
  const index = story.scenes.findIndex((s) => s.id === sceneId);
  const scene = story.scenes[index];
  if (!scene) return undefined;
  const chronology = compileChronology(story.timeline, []);
  const events = eventsInStoryOrder(story);
  const span = sceneSpan(story, scene);
  const startOrder = (a: string, b: string) => {
    const p = chronology.point(a, "start");
    const q = chronology.point(b, "start");
    return p === undefined || q === undefined
      ? "unordered"
      : chronology.comparePoints(p, q);
  };
  // sceneSpan gives a stable display order, including unordered events. Do
  // not turn that display tie-break into evidence of an opening instant.
  const opens =
    span &&
    scene.depicts.every((id) =>
      ["before", "same"].includes(startOrder(span.opens, id)),
    )
      ? span.opens
      : undefined;
  const before = toldBefore(story, index);
  const telling = tellingOrder(story)[index]?.told ?? [];
  const refs = new Map<string, Ref>();
  const add = (ref: Ref) => {
    if (refExists(story, ref)) refs.set(formatRef(ref), ref);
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
      if (refs.has(formatRef({ kind: "event", id: v.event })))
        add({ kind: "version", id: v.id });
    for (const f of story.facts)
      if (f.about.some((r) => refs.has(formatRef(r))))
        add({ kind: "fact", id: f.id });
  } while (size !== refs.size);

  const holding = (k: Knowledge) => {
    if (!opens) return "uncertain";
    const since = k.since === undefined ? "before" : startOrder(k.since, opens);
    const until = k.until === undefined ? "after" : startOrder(k.until, opens);
    if (since === "same" || since === "after") return "later";
    if (until === "before") return "ended";
    if (since === "before" && (until === "same" || until === "after"))
      return "holds";
    return "uncertain";
  };
  const viewpoint = story.actors.find((a) => a.id === scene.viewpoint);
  // Existing fallback rules use story-order ranks. Only label their result
  // as a holding when time is actually ordered, rather than alphabetic.
  const ordered =
    opens !== undefined &&
    events.every((e) =>
      ["before", "same", "after"].includes(startOrder(e.id, opens)),
    );
  const knowledge = [...refs.values()].map((ref) => {
    const versions = story.versions.filter(
      (v) => ref.kind === "event" && v.event === ref.id,
    );
    const records = story.knowledge.filter(
      (k) =>
        formatRef(k.what) === formatRef(ref) ||
        (k.what.kind === "version" && versions.some((v) => v.id === k.what.id)),
    );
    const own = records.filter((k) => k.actor === viewpoint?.id);
    const evidence = own.map((record) => ({ record, state: holding(record) }));
    const direct = evidence.filter(
      (e) => formatRef(e.record.what) === formatRef(ref),
    );
    const held = direct.filter((e) => e.state === "holds");
    const accounts = evidence.filter(
      (e) => e.state === "holds" && e.record.what.kind === "version",
    );
    const gap = viewpoint
      ? viewpointGap(story, viewpoint.id, ref, opens, index)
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
                  : !ordered
                    ? "Opening knowledge uncertain"
                    : gap === undefined
                      ? "Held by recorded participation or disclosure"
                      : "No holding established at opening";
    return {
      ref,
      status,
      evidence,
      // Tracking by another person is evidence of tracking, not ignorance.
      trackedBy: records.filter((k) => k.actor !== viewpoint?.id),
      turns: viewpoint ? viewpointTurns(story, viewpoint.id, ref, scene) : [],
    };
  });
  const places = new Map(events.map((e, i) => [e.id, i]));
  const changes = [
    ...new Map(
      knowledge
        .flatMap((row) => row.turns)
        .map((turn) => [
          `${formatRef(turn.what)}:${turn.event}:${turn.turn}:${turn.how}`,
          turn,
        ]),
    ).values(),
  ].sort((a, b) => (places.get(a.event) ?? 0) - (places.get(b.event) ?? 0));
  return {
    story,
    scene,
    index,
    opens,
    viewpoint,
    timeProblems: chronology.problems,
    happened: opens
      ? events.filter(
          (e) => compareEvents(chronology, e.id, opens) === "before",
        )
      : [],
    uncertainEvents: events.filter(
      (e) =>
        !opens ||
        ["unordered", "contradictory"].includes(startOrder(e.id, opens)),
    ),
    depicted: events.filter((e) => scene.depicts.includes(e.id)),
    before,
    telling,
    knowledge,
    changes,
  };
}
