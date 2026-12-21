/** Hand counts: books 17 and 6; unfiled writing 2 + 3; world 28. */
import type { StorageAdapter } from "~/storage/types";
import { saveStory } from "~/story/store";
import { newStory, type Scene, type Story } from "~/story/story";

const scene = (
  id: string,
  bookId?: string,
  chapterId?: string,
  plan = false,
): Scene => ({
  id,
  title: "Arrival",
  summary: "A plan",
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...(plan ? {} : { documentId: id }),
  ...(bookId ? { bookId } : {}),
  ...(chapterId ? { chapterId } : {}),
});
export function countedStory(): Story {
  return {
    ...newStory("Private world notes"),
    books: ["first", "second"].map((id, order) => ({
      id,
      title: "The Salt Light",
      synopsis: "",
      notes: "PRIVATE CONTAINER",
      order,
    })),
    chapters: [
      { id: "lamp", bookId: "first" },
      { id: "empty", bookId: "first" },
      { id: "last", bookId: "second" },
      { id: "independent" },
    ].map((c, order) => ({
      ...c,
      title: "The Lamp",
      synopsis: "",
      notes: "",
      order,
    })),
    scenes: [
      scene("ten", "first", "lamp"),
      scene("four", "first", "lamp"),
      scene("plan", "first", "lamp", true),
      scene("direct", "first"),
      scene("six", "second", "last"),
      scene("root", undefined, "independent"),
      scene("loose"),
    ],
    entities: [
      {
        id: "wiki",
        name: "PRIVATE ARTICLE",
        kind: "place",
        notes: "",
        documentId: "article",
      },
    ],
  };
}
export async function seedCounts(
  storage: StorageAdapter,
  story = countedStory(),
) {
  (await saveStory(storage, story))._unsafeUnwrap();
  for (const [id, text] of [
    [
      "ten",
      "Storm season Hold fast The light flickered It went out [[PRIVATE NOTE]]",
    ],
    ["four", "Four more written words"],
    ["direct", "Direct book prose"],
    ["six", "Six words in the other book"],
    ["root", "Independent chapter"],
    ["loose", "Unassigned scene prose"],
    ["article", "PRIVATE ARTICLE BODY"],
    ["draft", "PRIVATE LOOSE DRAFT"],
  ] as const)
    (
      await storage.documents.save({
        id,
        title: "Arrival",
        updatedAt: 1,
        content: [{ type: "p", id: "prose", children: [{ text }] }],
      })
    )._unsafeUnwrap();
}
