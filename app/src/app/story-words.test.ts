import { expect, test } from "bun:test";
import { ninefoldStory } from "~/demo/ninefold-story";
import { storyGaps } from "~/story/gaps";
import { sceneCheck } from "~/story/scene-check";
import { whatThisTouches } from "~/story/touches";
import {
  fieldWords,
  gapWords,
  heldWords,
  linkWords,
  REVIEW_HEADINGS,
} from "./story-words";

// The story model's own terms, which mean something else to a writer.
const TERMS =
  /\b(actor|drive|constraint|pressure|payoff|recorded|holding|establish)/i;

test("links, gaps and what is known are said without the story model's terms or a record's ID", () => {
  const story = ninefoldStory();
  const subjects = [
    ...story.actors.map((r) => ({ kind: "actor" as const, id: r.id })),
    ...story.drives.map((r) => ({ kind: "drive" as const, id: r.id })),
    ...story.scenes.map((r) => ({ kind: "scene" as const, id: r.id })),
    ...story.versions.map((r) => ({ kind: "version" as const, id: r.id })),
    ...story.timeline.events.map((r) => ({
      kind: "event" as const,
      id: r.id,
    })),
  ];
  const ids = story.drives.map((d) => d.id);
  const links = subjects.flatMap((ref) => {
    const { direct, further } = whatThisTouches(story, ref)._unsafeUnwrap();
    return [direct, further].flatMap((groups) =>
      Object.values(groups).flatMap((touches) => touches.flatMap((t) => t.how)),
    );
  });
  expect(links.length).toBeGreaterThan(20);
  for (const how of links) {
    const words = linkWords(how);
    expect(words).not.toMatch(TERMS);
    for (const id of ids) expect(words).not.toContain(id);
  }
  for (const gap of storyGaps(story)) expect(gapWords(gap)).not.toMatch(TERMS);
  for (const scene of story.scenes)
    for (const row of sceneCheck(story, scene.id)?.knowledge ?? [])
      expect(heldWords(row.status)).not.toMatch(TERMS);
});

test("a scene that tests a motivation an event gave rise to doesn't name the motivation by its ID", () => {
  expect(
    linkWords("a scene that puts drive-9, a drive it created, under pressure"),
  ).toBe("a scene that tests a motivation it created");
  expect(linkWords("a scene its actor Kesh is in")).toBe("a scene Kesh is in");
});

test("a review's headings and fields are said without the story model's terms", () => {
  for (const heading of Object.values(REVIEW_HEADINGS))
    expect(heading).not.toMatch(TERMS);
  for (const [kind, fields] of Object.entries({
    actor: ["name", "kind", "notes", "folderId"],
    drive: ["actorId", "want", "stakes", "method"],
    membership: ["since", "until"],
    fact: ["text", "about"],
    event: ["label", "summary"],
    folder: ["name", "parentId"],
  }))
    for (const field of fields) {
      expect(fieldWords(kind, field)).not.toMatch(TERMS);
      expect(fieldWords(kind, field)).not.toMatch(/id$/i);
    }
});
