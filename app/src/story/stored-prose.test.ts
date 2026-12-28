import { expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import { beatsAnnotationId, PASSAGE_BEATS_KIND } from "./beats-migration";
import type { StoryCommand } from "./commands";
import { executeStoryCommand, loadStory } from "./store";
import { storedProse } from "./stored-prose";

test("a scene's prose says which beat each paragraph was written for", async () => {
  const storage = createMemoryStorage();
  const paragraph = (id: string, text: string) => ({
    type: "p",
    id,
    children: [{ text }],
  });
  const commands: StoryCommand[] = [
    { type: "addScene", id: "s", title: "S", summary: "" },
    { type: "addScene", id: "plain", title: "Plain", summary: "" },
  ];
  for (const command of commands)
    (await executeStoryCommand(storage, command))._unsafeUnwrap();
  for (const scene of ["s", "plain"]) {
    (
      await storage.documents.save({
        id: `${scene}-doc`,
        title: scene,
        updatedAt: 1,
        content: [
          paragraph("p1", "Gulls."),
          paragraph("p2", "The storm."),
          paragraph("p3", "Nothing."),
        ],
      })
    )._unsafeUnwrap();
    (
      await executeStoryCommand(storage, {
        type: "setSceneDocument",
        id: scene,
        documentId: `${scene}-doc`,
      })
    )._unsafeUnwrap();
  }
  (
    await executeStoryCommand(storage, {
      type: "addBeat",
      sceneId: "s",
      id: "b",
      name: "B",
      summary: "",
      purpose: "",
    })
  )._unsafeUnwrap();
  (
    await storage.annotations.save({
      id: beatsAnnotationId("s-doc"),
      documentId: "s-doc",
      kind: PASSAGE_BEATS_KIND,
      updatedAt: 1,
      data: { version: 1, beats: [], anchors: { p2: "b", p3: null } },
    })
  )._unsafeUnwrap();
  const story = (await loadStory(storage))._unsafeUnwrap();
  const { prose } = (await storedProse(storage, story))._unsafeUnwrap();
  expect(prose.find((p) => p.scene === "s")?.beats).toEqual(
    new Map([[3, "b"]]),
  );
  expect(prose.find((p) => p.scene === "plain")).toEqual({
    scene: "plain",
    text: "Gulls.\n\nThe storm.\n\nNothing.",
  });
});
