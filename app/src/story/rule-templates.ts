/**
 * Rules to start from. Adding one makes an ordinary rule of the world, which
 * the writer then owns and edits (`addRule`).
 *
 * Each says something only where the story is certain. A place or a holder
 * that story time leaves open isn't a mistake yet.
 */
import type { StoryRule } from "./story";

export type RuleTemplate = Pick<
  StoryRule,
  "id" | "name" | "description" | "code"
>;

/** Text of a rule with its own backticks and `${}` in it. */
const source = (strings: TemplateStringsArray) =>
  String.raw(strings).trim().replaceAll("\\`", "`").replaceAll("\\${", "${");

const ONE_PLACE: RuleTemplate = {
  id: "one-place-at-a-time",
  name: "Nobody is in two places at once",
  description:
    "Finds a person who takes part in two events that happen at the same time in different places.",
  code: source`
(world: RuleWorld): RuleFinding[] => {
  const { actors, participants, timeline } = world.story;
  const events = new Map(timeline.events.map((event) => [event.id, event]));

  // A battle and the war it belongs to happen at once, and that is fine.
  const isPartOf = (id: string, whole: string): boolean => {
    const seen = new Set<string>();
    let parent = events.get(id)?.parentEventId;
    while (parent !== undefined && !seen.has(parent)) {
      if (parent === whole) return true;
      seen.add(parent);
      parent = events.get(parent)?.parentEventId;
    }
    return false;
  };

  const findings: RuleFinding[] = [];
  for (const actor of actors) {
    if (actor.kind !== "person") continue;
    const at = participants
      .filter(({ who }) => who.kind === "actor" && who.id === actor.id)
      .flatMap(({ event }) => events.get(event) ?? []);
    at.forEach((one, i) => {
      for (const other of at.slice(i + 1)) {
        const here = one.location;
        const there = other.location;
        if (here === undefined || there === undefined) continue;
        if (here.kind === there.kind && here.id === there.id) continue;
        if (world.compareEvents(one.id, other.id) !== "concurrent") continue;
        if (isPartOf(one.id, other.id) || isPartOf(other.id, one.id)) continue;
        findings.push({
          message: \`\${actor.name} is at "\${one.label}" and "\${other.label}", which happen at the same time in different places.\`,
          refs: [\`actor:\${actor.id}\`, \`event:\${one.id}\`, \`event:\${other.id}\`],
        });
      }
    });
  }
  return findings;
}`,
};

const IN_HAND: RuleTemplate = {
  id: "object-in-hand",
  name: "An object is where its holder is",
  description:
    "Finds an object that is part of an event while the one who holds it isn't there.",
  code: source`
(world: RuleWorld): RuleFinding[] => {
  const { actors, entityStates, objects, participants, timeline } = world.story;
  const nameOf = (id: string) => actors.find((a) => a.id === id)?.name ?? id;

  const findings: RuleFinding[] = [];
  for (const event of timeline.events) {
    const there = participants.filter((each) => each.event === event.id);
    const people = there.filter(({ who }) => who.kind === "actor");
    // Without people, the event doesn't say who was there.
    if (people.length === 0) continue;
    for (const { who } of there) {
      if (who.kind !== "object") continue;
      // It changes hands here, so its last holder needn't be there.
      const taken = entityStates.some(
        ({ subject, attribute, event: at }) =>
          at === event.id &&
          attribute === "heldBy" &&
          subject.kind === "object" &&
          subject.id === who.id,
      );
      const held = world.valueOf(event.id, who, "heldBy");
      if (taken || held?.status !== "holds") continue;
      const holder = held.value.value;
      if (typeof holder === "string" || holder.kind !== "actor") continue;
      if (people.some(({ who: person }) => person.id === holder.id)) continue;
      const object = objects.find(({ id }) => id === who.id);
      findings.push({
        message: \`"\${object?.name ?? who.id}" is part of "\${event.label}", but \${nameOf(holder.id)} holds it and isn't there.\`,
        refs: [\`object:\${who.id}\`, \`event:\${event.id}\`, \`actor:\${holder.id}\`],
      });
    }
  }
  return findings;
}`,
};

const ANCHOR: RuleTemplate = {
  id: "canon-needs",
  name: "A fixed event has what it needs",
  description:
    'Finds an event marked canon that comes before something it needs. Say what one needs with tags: "needs:" and the ID of the other event.',
  code: source`
(world: RuleWorld): RuleFinding[] => {
  const { events } = world.story.timeline;
  const findings: RuleFinding[] = [];
  for (const anchor of events) {
    if (!anchor.canon) continue;
    for (const tag of anchor.tags ?? []) {
      if (!tag.startsWith("needs:")) continue;
      const id = tag.slice("needs:".length).trim().replace(/^event:/, "");
      const needed = events.find((event) => event.id === id);
      if (needed === undefined) {
        findings.push({
          message: \`"\${anchor.label}" needs "\${id}", which isn't an event of this story.\`,
          refs: [\`event:\${anchor.id}\`],
        });
        continue;
      }
      const order = world.compareEvents(needed.id, anchor.id);
      // "unordered" says only that the story doesn't tell which came first.
      if (order === "before" || order === "unordered") continue;
      findings.push({
        message: \`"\${anchor.label}" needs "\${needed.label}" to have happened, but it isn't over by then.\`,
        refs: [\`event:\${anchor.id}\`, \`event:\${needed.id}\`],
      });
    }
  }
  return findings;
}`,
};

export const RULE_TEMPLATES: readonly RuleTemplate[] = [
  ONE_PLACE,
  IN_HAND,
  ANCHOR,
];
