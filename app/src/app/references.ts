import { useNavigate } from "@tanstack/react-router";
import type { Reference } from "~/agent/inspect";
import { parseRef } from "~/story/refs";
import { refLabel } from "~/story/touches";
import { useServices, useStore } from "./hooks";
import { recordName } from "./inspector-parts";

/**
 * Following a reference from what was sent to a model: a record's page, or a
 * scene's prose. What was sent stays open beside it.
 */
export function useReferences() {
  const { talk, workspace } = useServices();
  const story = useStore(talk.story);
  const documents = useStore(workspace.documents);
  const navigate = useNavigate();
  const sceneOf = (id: string) => story?.scenes.find((s) => s.id === id);
  const sceneName = (id: string) => {
    if (story === null) return `scene:${id}`;
    return sceneOf(id) === undefined
      ? `scene:${id}`
      : recordName(story, { kind: "scene", id });
  };
  const describe = (reference: Reference): string => {
    if (reference.kind === "prose") {
      const words = reference.text.trim().split(/\s+/);
      const excerpt =
        words.length <= 6
          ? reference.text.trim()
          : `${words.slice(0, 6).join(" ")}…`;
      const name = sceneName(reference.scene);
      return excerpt === "" ? name : `${name} · “${excerpt}”`;
    }
    const ref = parseRef(reference.ref);
    if (ref.isErr() || story === null) return reference.ref;
    return ref.value.kind === "scene"
      ? sceneName(ref.value.id)
      : refLabel(story, ref.value);
  };
  const openDocument = (documentId: string | null | undefined) =>
    documentId != null && documents.some((d) => d.id === documentId)
      ? documentId
      : null;
  const open = (reference: Reference) => {
    const scene =
      reference.kind === "prose"
        ? reference.scene
        : parseRef(reference.ref).match(
            (ref) => (ref.kind === "scene" ? ref.id : null),
            () => null,
          );
    const documentId =
      reference.kind === "prose"
        ? openDocument(
            reference.documentId ?? sceneOf(reference.scene)?.documentId,
          )
        : scene === null
          ? null
          : openDocument(sceneOf(scene)?.documentId);
    if (documentId !== null) {
      void navigate({ to: "/doc/$documentId", params: { documentId } });
      return;
    }
    const at =
      reference.kind === "prose" ? `scene:${reference.scene}` : reference.ref;
    void navigate({ to: "/world", search: { at } });
  };
  return { describe, open };
}
