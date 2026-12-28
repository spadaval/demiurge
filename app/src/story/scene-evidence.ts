/** Render only resolved values. A snapshot also contains candidates, history
 * and eventual outcomes, so never serialize a whole record into a prose slip. */
import { compileChronology } from "../time/chronology";
import { describe, formatRef } from "./refs";
import { BEAT_LINK_KINDS, type Ref, type StoryView } from "./story";
import {
  beatWorldContext,
  type SceneWorldContext,
  sceneWorldContext,
} from "./world-state";

/** What the scene can be written from, or `beat` of it when that is given. */
export function projectScene(
  story: StoryView,
  id: string,
  beat?: string,
): SceneWorldContext {
  const chronology = compileChronology(story.timeline, []);
  return (
    (beat === undefined
      ? undefined
      : beatWorldContext(story, chronology, id, beat)) ??
    sceneWorldContext(story, chronology, id)
  );
}

/** A knowledge label expands its subject recursively. At the opening,
 * "Mara knows that Ivo knows" must not assert a belief Ivo gains later.
 * Scene links and reader history are independent of this check. */
function openingKnowledge(context: SceneWorldContext) {
  const inactive = new Set<string>();
  for (const { drive, state } of context.drives)
    if (state.status !== "holds") inactive.add(`drive:${drive.id}`);
  for (const { count, state } of context.counts)
    if (state.status !== "holds") inactive.add(`count:${count.id}`);
  const mentions = new Map<string, string[]>();
  for (const { record, state } of context.knowledge) {
    const key = `knowledge:${record.id}`;
    if (state.status !== "holds") inactive.add(key);
    const subject = formatRef(record.what);
    const refs = mentions.get(subject) ?? [];
    refs.push(key);
    mentions.set(subject, refs);
  }
  for (const key of inactive)
    for (const ref of mentions.get(key) ?? []) inactive.add(ref);
  return context.knowledge.filter(
    ({ record }) => !inactive.has(`knowledge:${record.id}`),
  );
}

export function sceneEvidence(story: StoryView, context: SceneWorldContext) {
  const { scene } = context;
  const visible = (r: Ref) => !context.concealed.has(formatRef(r));
  const name = (r: Ref) => (visible(r) ? describe(story, r) : formatRef(r));
  const actor = (id: string): Ref => ({ kind: "actor", id });
  const cards = new Map<string, string[]>();
  const add = (key: string, line: string) => {
    if (context.concealed.has(key)) return;
    const lines = cards.get(key) ?? [];
    lines.push(line);
    cards.set(key, lines);
  };
  for (const [subject, fields] of context.entityStates) {
    for (const [key, state] of fields) {
      if (state.status !== "holds") continue;
      const { value } = state.value;
      if (typeof value !== "string" && !visible(value)) continue;
      add(
        subject,
        `${key}: ${typeof value === "string" ? value : name(value)}`,
      );
      if (
        key === "heldBy" &&
        typeof value !== "string" &&
        visible(state.value.subject)
      )
        add(formatRef(value), `Inventory: ${name(state.value.subject)}`);
    }
  }
  for (const { membership: m, state } of context.memberships) {
    if (
      state.status !== "holds" ||
      !visible(actor(m.member)) ||
      !visible(actor(m.group))
    )
      continue;
    add(`actor:${m.member}`, `Member of ${name(actor(m.group))}`);
    add(`actor:${m.group}`, `Member: ${name(actor(m.member))}`);
  }
  for (const { relationship: r, state } of context.relationships) {
    if (state.status !== "holds" || !visible(r.from) || !visible(r.to))
      continue;
    add(formatRef(r.from), `${r.kind} ${name(r.to)}`);
    add(formatRef(r.to), `${r.inverseKind ?? r.kind} ${name(r.from)}`);
  }
  const depicted = scene.depicts.flatMap((event) => {
    const found = story.timeline.events.find((e) => e.id === event);
    if (!found || !visible({ kind: "event", id: event })) return [];
    return [
      `event:${event}`,
      `label: ${found.label}`,
      found.summary,
      ...(found.location && visible(found.location)
        ? [`location: ${name(found.location)}`]
        : []),
      ...story.participants
        .filter((p) => p.event === event && visible(p.who))
        .map((p) => `${name(p.who)} ${p.role}`),
    ].filter(Boolean);
  });
  const lines: string[] = [
    // An Etude's trajectory stays out: it is how things would go on after this.
    ...BEAT_LINK_KINDS.flatMap((how) =>
      (scene[how] ?? [])
        .filter((r) => !context.hidden.has(formatRef(r)))
        .map((r) => `${how}: ${name(r)}`),
    ),
    ...scene.pressures.map((id) => name({ kind: "drive", id })),
  ];
  if (context.placementHint) lines.push(context.placementHint.message);
  for (const { count, state } of context.counts) {
    if (state.status !== "holds" || context.concealed.has(`count:${count.id}`))
      continue;
    const line = `${count.label}: ${state.value}`;
    lines.push(line);
    for (const ref of count.about ?? []) add(formatRef(ref), line);
  }
  for (const { etude, status } of [
    ...context.worldEtudes,
    ...context.storyEtudes,
  ]) {
    if (status !== "active") continue;
    const line = `Active ${etude.scope} Etude: ${etude.title}`;
    lines.push(line);
    for (const link of story.etudeLinks)
      if (link.etudeId === etude.id) add(formatRef(link.target), line);
  }
  for (const { record } of openingKnowledge(context)) {
    if (
      visible(actor(record.actor)) &&
      !context.concealed.has(`knowledge:${record.id}`)
    )
      add(`actor:${record.actor}`, `${record.how} ${name(record.what)}`);
  }
  const drives = context.drives.flatMap(({ drive, state }) =>
    state.status === "holds" && !context.concealed.has(`drive:${drive.id}`)
      ? [drive]
      : [],
  );
  const people = new Set([
    ...scene.actors,
    ...(scene.viewpoint ? [scene.viewpoint] : []),
  ]);
  const peopleLines = story.actors
    .filter((a) => people.has(a.id) && visible(actor(a.id)))
    .flatMap((a) => [
      name(actor(a.id)),
      a.notes,
      ...(cards.get(`actor:${a.id}`) ?? []),
      ...drives.filter((d) => d.actorId === a.id).map((d) => d.want),
    ])
    .filter(Boolean);
  return { cards, lines, peopleLines, drives, visible, depicted, name };
}
