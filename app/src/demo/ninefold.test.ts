/**
 * The demo world is seeded the way a real world is built: the bible holds
 * its scenes and World Wiki, and nothing goes into the legacy outline,
 * timeline or world entries.
 */
import { expect, test } from "bun:test";
import { loadStory } from "~/story/store";
import { STARTER_FOLDERS, starterFolderId, wikiTree } from "~/story/wiki";
import { seedDemoWorld } from "./ninefold";

const seeded = async () => {
  const demo = await seedDemoWorld("w", { allLayers: false });
  const story = (await loadStory(demo.storage))._unsafeUnwrap();
  return { demo, story };
};

test("the demo writes no legacy outline, timeline or world entries", async () => {
  const { demo } = await seeded();
  expect((await demo.storage.outlines.list())._unsafeUnwrap()).toEqual([]);
  expect((await demo.storage.timelines.list())._unsafeUnwrap()).toEqual([]);
  expect((await demo.storage.worldEntries.list())._unsafeUnwrap()).toEqual([]);
});

test("the demo has the starter folders, with its articles filed in them", async () => {
  const { story } = await seeded();
  expect(story.wikiSeeded).toBe(true);
  expect(wikiTree(story).folders.map((f) => f.folder.id)).toEqual(
    STARTER_FOLDERS.map((f) => f.id),
  );
  const tree = wikiTree(story);
  const inFolder = (slug: string) =>
    tree.folders
      .find((f) => f.folder.id === starterFolderId(slug))
      ?.articles.map((a) => a.record.name);
  expect(inFolder("people")).toEqual(["Aldric II", "Ardelia Vane", "Kesh"]);
  expect(inFolder("places")).toEqual(["The Salt Gate"]);
  expect(inFolder("objects")).toEqual(["The door key", "The sealed door"]);
  expect(tree.articles).toEqual([]);
});

test("each article's prose is a document it links, and every scene's too", async () => {
  const { demo, story } = await seeded();
  const linked = [
    ...story.actors,
    ...story.objects,
    ...story.entities,
    ...story.scenes,
  ].flatMap((record) =>
    record.documentId === undefined ? [] : [record.documentId],
  );
  expect(linked).toEqual(
    expect.arrayContaining([
      "entry-ardelia",
      "entry-aldric",
      "entry-salt-gate",
    ]),
  );
  const stored = (await demo.storage.documents.list())._unsafeUnwrap();
  expect(stored.map((d) => d.id).sort()).toEqual([...linked].sort());
  expect(story.scenes.every((scene) => scene.documentId === scene.id)).toBe(
    true,
  );
});
