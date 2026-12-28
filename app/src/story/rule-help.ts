/**
 * How to write a rule, for the co-author (`read` with `rules`). It is read
 * only when a rule is to be written, so it can be whole without every request
 * carrying it. `RuleWorld` (`./rule-world.ts`) is what it describes.
 */
import { listQuery } from "./queries";
import { RULE_TEMPLATES } from "./rule-templates";
import type { Story } from "./story";

const HELP = `A rule is a law of this world as code. check runs every rule that is on, and lists where the story breaks it.
Write it with rules: [{ref: "rule:short-id", name, description, code, enabled}]. It is on unless enabled is false. Then use check with refs ["rule:short-id"], which runs that rule even when it is off, and put right what it says.

code is ONE TypeScript function, an arrow function or a function expression, with nothing before it:
(world: RuleWorld): RuleFinding[] => { ... }
RuleFinding = {message: string, refs?: (string | Ref)[]}. The message is for the writer, so it names people and events by their names. refs are what it is about, as "event:siege". Return [] when nothing is wrong.
It is synchronous, has 2 seconds, and reaches nothing but world: no import, await, page, storage or network. It can't change the story.

world has:
- story: every record, as stored. actors, objects, entities [{id, name, kind, notes, tags}], timeline.events [{id, label, summary, tags, location?: Ref, canon?: boolean, parentEventId?}], participants [{event, who: Ref, role}], causes, entityStates [{id, subject: Ref, attribute, value: string | Ref, event?}], relationships, memberships, knowledge [{id, actor, what: Ref, how, since?, until?}], drives, counts, facts [{id, text, about: Ref[]}], openQuestions, etudes, scenes in telling order [{id, title, summary, actors, viewpoint?, depicts: event IDs, reveals: Ref[], implies, withholds, plants, paysOff, reliesOn?, tags}], beats. A Ref is {kind, id}. In entityStates, actor, object and entity are kinds. A scene's lists include what its beats add.
- valueOf(event, subject, attribute): the entity state as the event starts, or undefined if it never has one
- inventoryOf(event, holder): the heldBy states of what the holder has, or may have
- stateAt(event): {entityStates, inventory, knowledge: [{record, state}], relationships: [{relationship, state}], memberships: [{membership, state}], drives: [{drive, state}], counts: [{count, state}], worldEtudes: [{etude, status}]}
- sceneAt(scene): the same as the scene opens, and {scene, shows: event IDs, placed: boolean, told: [{ref, tellings}], withheld: Ref[]}: what the scenes before it told the reader and held back
- compareEvents(a, b): "before" | "after" | "concurrent" | "unordered" | "contradictory"
- span(a, b): from the start of a to that of b in the calendar's unit, usually years, or undefined
Events, scenes and subjects are given as IDs or refs ("event:siege", "scene:dawn", "actor:mara"). What isn't there gives undefined.

A state is {status: "holds", value, since} | {status: "absent", since} | {status: "uncertain", candidates: [{value, since}], reasons}. Report only what is certain: skip "uncertain" and "unordered". For an entity state, value is the whole record, so its value is state.value.value. What an event changes holds from its end, so read an event's result at a later one.`;

/** The help, the starter rules, and the rules there are. */
export function ruleHelpLines(story: Story): string[] {
  const [first] = RULE_TEMPLATES.filter(({ id }) => id === "object-in-hand");
  return [
    HELP,
    ...(first ? ["", `An example, "${first.name}":`, first.code] : []),
    "",
    story.rules.length === 0
      ? "This world has no rules yet."
      : "The rules of this world, each to be read by its ref:",
    ...(story.rules.length === 0 ? [] : listQuery(story, "rule").lines),
  ];
}
