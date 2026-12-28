/**
 * What the event editor (`./event-editor.tsx`) reads of the story: what an
 * event can be linked with, and what names it that the editor has no field
 * for. No React, so tests call it directly.
 */

import { eraAt, erasOf } from "~/story/eras";
import type { EventChange } from "~/story/event-changes";
import { eventsInStoryOrder } from "~/story/order";
import { formatRef } from "~/story/refs";
import { storyWithBeatLinks } from "~/story/scene-links";
import { numberedScene } from "~/story/scene-numbers";
import {
  type Ref,
  SCENE_LINK_KINDS,
  SCENE_LINK_WORDS,
  type Story,
} from "~/story/story";
import { refLabel, TOUCH_KINDS, type Touch } from "~/story/touches";
import { eventWithin, resolveEventHierarchy } from "~/time/hierarchy";
import { type TouchList, worldPosition } from "./inspector-model";

/** What a list offers to choose from, under a heading where it has several. */
export interface Choices {
  readonly title: string;
  readonly choices: readonly {
    readonly value: string;
    readonly name: string;
  }[];
}

const eventChoice = (story: Story, id: string) => ({
  value: id,
  name: refLabel(story, { kind: "event", id }),
});

/** What the event is part of. A loop that sync made counts as cut. */
export const parentOf = (story: Story, id: string): string | undefined =>
  resolveEventHierarchy(story.timeline.events).parents.get(id);

/** The events directly inside it, in the order they happen. */
export function insideOf(story: Story, id: string): string[] {
  const inside = new Set(
    resolveEventHierarchy(story.timeline.events).children.get(id),
  );
  return eventsInStoryOrder(story)
    .map((e) => e.id)
    .filter((each) => inside.has(each));
}

/**
 * The events this one can be part of: not itself, and nothing inside it. The
 * one it is part of now is always there, also where a loop was cut.
 */
export function parentChoices(story: Story, id: string): Choices["choices"] {
  const { events } = story.timeline;
  const now = parentOf(story, id);
  return eventsInStoryOrder(story)
    .filter((e) => e.id === now || !eventWithin(events, e.id, id))
    .map((e) => eventChoice(story, e.id));
}

/** The events that aren't its cause, or its effect, already. */
export function causeChoices(
  story: Story,
  id: string,
  end: "cause" | "effect",
): Choices["choices"] {
  const taken = new Set(
    story.causes.flatMap((c) =>
      end === "cause"
        ? c.effect === id
          ? c.cause
          : []
        : c.cause === id
          ? c.effect
          : [],
    ),
  );
  return eventsInStoryOrder(story)
    .filter((e) => e.id !== id && !taken.has(e.id))
    .map((e) => eventChoice(story, e.id));
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

/** Every article that isn't in the event yet, by kind. */
export const participantChoices = (story: Story, id: string): Choices[] =>
  articleChoices(
    story,
    story.participants.filter((p) => p.event === id).map(({ who }) => who),
  );

/** Every article but those `taken`, by kind. */
export function articleChoices(story: Story, taken: readonly Ref[]): Choices[] {
  const there = new Set(taken.map(formatRef));
  const of = (
    title: string,
    kind: "actor" | "object" | "entity",
    records: readonly { readonly id: string }[],
  ): Choices => ({
    title,
    choices: records
      .map((record): Ref => ({ kind, id: record.id }))
      .filter((ref) => !there.has(formatRef(ref)))
      .map((ref) => ({ value: formatRef(ref), name: refLabel(story, ref) }))
      .sort(byName),
  });
  return [
    of("People and groups", "actor", story.actors),
    of("Objects", "object", story.objects),
    of("World", "entity", story.entities),
  ].filter(({ choices }) => choices.length > 0);
}

/** Who could tell an account, without those who do. */
export const tellerChoices = (
  story: Story,
  telling: readonly string[],
): Choices["choices"] =>
  story.actors
    .filter((a) => !telling.includes(a.id))
    .map((a) => ({
      value: a.id,
      name: refLabel(story, { kind: "actor", id: a.id }),
    }))
    .sort(byName);

/** The scenes it doesn't happen in yet, as the manuscript has them. */
export const sceneChoices = (story: Story, id: string): Choices["choices"] =>
  story.scenes
    .filter((s) => !s.depicts.includes(id))
    .map((s) => ({ value: s.id, name: numberedScene(story, s) }));

/** The era a first date starts in: that of what the event is part of. */
export function firstEra(story: Story, id: string): string | undefined {
  const parent = parentOf(story, id);
  const at = parent === undefined ? undefined : worldPosition(story, parent);
  return (
    (at && eraAt(at.start, erasOf(story))?.id) ?? story.eraConfig?.eras[0]?.id
  );
}

/**
 * The records that name the event in a way the editor has no field for: a
 * fact about it, knowledge of it, a scene that hints at it, a question. Those
 * already among `changes` aren't said again.
 */
export function eventMentions(
  story: Story,
  id: string,
  changes: readonly EventChange[],
): TouchList {
  const names = (refs: readonly Ref[]) =>
    refs.some((ref) => ref.kind === "event" && ref.id === id);
  const said = new Set(
    changes.flatMap(({ record }) => (record ? formatRef(record) : [])),
  );
  const found = new Map<string, Touch>();
  const add = (ref: Ref, how: string) => {
    const key = formatRef(ref);
    if (said.has(key)) return;
    const touch = found.get(key);
    if (touch) touch.how.push(how);
    else found.set(key, { ref, label: refLabel(story, ref), how: [how] });
  };
  for (const fact of story.facts)
    if (names(fact.about))
      add({ kind: "fact", id: fact.id }, "a fact about it");
  for (const k of story.knowledge)
    if (names([k.what]))
      add({ kind: "knowledge", id: k.id }, `someone who ${k.how} it`);
  for (const scene of storyWithBeatLinks(story).scenes)
    for (const how of SCENE_LINK_KINDS)
      if (names(scene[how]))
        add(
          { kind: "scene", id: scene.id },
          `a scene that ${SCENE_LINK_WORDS[how]} it`,
        );
  for (const question of story.openQuestions) {
    if (names(question.about))
      add(
        { kind: "openQuestion", id: question.id },
        "an open question about it",
      );
    for (const candidate of question.candidates)
      if (names(candidate.touches))
        add(
          { kind: "candidate", questionId: question.id, id: candidate.id },
          "a candidate answer that would touch it",
        );
  }
  return TOUCH_KINDS.flatMap((kind) => {
    const touches = [...found.values()].filter(({ ref }) => ref.kind === kind);
    return touches.length > 0 ? [{ kind, touches }] : [];
  });
}
