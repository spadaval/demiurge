/** Populated legacy ownership that the pinned Lighthouse worlds do not exercise. */
import type { StoredDocument, WorldEntry } from "~/storage/types";
import { applyStoryCommand } from "~/story/commands";
import { newStory } from "~/story/story";

export const legacyClaimsStory = ["legacy-scene", "place-collision"].reduce(
  (story, id) => {
    const added = applyStoryCommand(story, {
      type: "addScene",
      id,
      title: id,
      summary: "",
    })._unsafeUnwrap().story;
    return applyStoryCommand(added, {
      type: "setSceneDocument",
      id,
      documentId: id,
    })._unsafeUnwrap().story;
  },
  newStory("Legacy ownership"),
);

export const legacyClaimsDocuments: StoredDocument[] = (
  [
    ["person", "The keeper", "A person article."],
    ["legacy-scene", "The arrival", "Scene with a compatible entry."],
    ["orphan-scene", "Unlinked scene", "Reserved unlinked scene entry."],
    ["place-collision", "The harbour", "Disputed scene and place body."],
  ] as const
).map(([id, title, text]) => ({
  id,
  title,
  content: [{ type: "p", id: "body", children: [{ text }] }],
  updatedAt: 1,
}));

export const legacyClaimsEntries: WorldEntry[] = (
  [
    ["person", "person", "the-keeper", "Keeper"],
    ["legacy-scene", "scene", "the-arrival", "Arrival"],
    ["orphan-scene", "scene", "unlinked-scene", "Unlinked"],
    ["place-collision", "place", "the-harbour", "Harbour"],
  ] as const
).map(([documentId, kind, canonicalName, alias]) => ({
  documentId,
  updatedAt: 1,
  facts: {
    version: 1,
    kind,
    canonicalName,
    aliases: [alias],
    formerNames: [],
    template: null,
    tags: [],
    fields: {},
    relations: [],
  },
}));
