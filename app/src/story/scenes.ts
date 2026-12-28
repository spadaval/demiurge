/**
 * The scenes that touch a record, in telling order: the scenes it is in or
 * told through the eyes of, that depict it or put it under pressure, that
 * open or answer it, that rely on it, and that reveal, imply or withhold it,
 * or a version of an event or what an actor knows or believes. A scene's prose
 * isn't read: only what its record declares counts.
 */

import { err, ok, type Result } from "neverthrow";
import { storyWithBeatLinks } from "./scene-links";
import {
  describeRef,
  type Ref,
  refExists,
  SCENE_LINK_KINDS,
  SCENE_LINK_WORDS,
  type Scene,
  type SceneView,
  type Story,
  type StoryView,
  sameRef,
} from "./story";
import type { UnknownRef } from "./touches";
import { activeStory } from "./trash";

/** A scene that touches the record, to read (`storyWithBeatLinks`), its place in the telling, and each way. */
export type SceneTouch = { scene: SceneView; index: number; how: string[] };

/** Every scene that touches `ref`, in telling order; one with none is left out. */
export function scenesTouching(
  story: StoryView,
  ref: Ref,
): Result<SceneTouch[], UnknownRef> {
  story = storyWithBeatLinks(story);
  if (!refExists(story, ref)) {
    return err({
      kind: "unknown_ref",
      message: `${describeRef(ref)} does not exist`,
    });
  }
  return ok(
    story.scenes.flatMap((scene, index) => {
      const how = sceneHow(story, scene, ref);
      return how.length === 0 ? [] : [{ scene, index, how }];
    }),
  );
}

function sceneHow(story: StoryView, scene: SceneView, ref: Ref): string[] {
  const how: string[] = [];
  const { id } = ref;
  if (ref.kind === "actor" && scene.actors.includes(id)) how.push("is in it");
  if (ref.kind === "actor" && scene.viewpoint === id) {
    how.push("is told through their eyes");
  }
  if (ref.kind === "event" && scene.depicts.includes(id)) {
    how.push("depicts it");
  }
  if (ref.kind === "drive" && scene.pressures.includes(id)) {
    how.push("puts it under pressure");
  }
  if (ref.kind === "readerQuestion") {
    const question = story.readerQuestions.find((q) => q.id === id);
    if (question?.opensAt === scene.id) how.push("opens it");
    if (question?.answeredAt === scene.id) how.push("answers it");
  }
  if (scene.reliesOn?.some((linked) => sameRef(linked, ref)))
    how.push("relies on it");
  for (const kind of SCENE_LINK_KINDS) {
    for (const linked of scene[kind]) {
      if (sameRef(linked, ref)) how.push(`${SCENE_LINK_WORDS[kind]} it`);
      // What a scene does with an answer, it does with that answer's question.
      else if (
        ref.kind === "openQuestion" &&
        linked.kind === "candidate" &&
        linked.questionId === id
      ) {
        how.push(`${SCENE_LINK_WORDS[kind]} its candidate ${linked.id}`);
      }
      // A version or knowledge stands for its event and its actors.
      if (linked.kind === "version") {
        const version = story.versions.find((v) => v.id === linked.id);
        if (ref.kind === "event" && version?.event === id) {
          how.push(`${SCENE_LINK_WORDS[kind]} its version ${linked.id}`);
        }
        if (ref.kind === "actor" && version?.by.includes(id)) {
          how.push(
            `${SCENE_LINK_WORDS[kind]} the version ${linked.id} they tell`,
          );
        }
      }
      if (linked.kind === "knowledge") {
        const k = story.knowledge.find((x) => x.id === linked.id);
        if (ref.kind === "actor" && k?.actor === id) {
          how.push(
            `${SCENE_LINK_WORDS[kind]} what they ${k.how === "knows" ? "know" : "believe"} (${linked.id})`,
          );
        }
      }
    }
  }
  return how;
}

/**
 * The scene whose prose `documentId` holds, if one does. While the link
 * exists the scene's title is the document's name: the document's own
 * stored title is not read. It is the scene as stored, since the pages that
 * ask for it edit it.
 */
export function sceneOfDocument(
  story: Story,
  documentId: string,
): Scene | undefined {
  return activeStory(story).scenes.find(
    (scene) => scene.documentId === documentId,
  );
}
