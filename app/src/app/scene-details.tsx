/**
 * What the story holds about a scene, beside its text: its summary and
 * viewpoint, what it is linked to, what it cites, and what is known as it
 * opens. A scene with no text yet has these on a page (`./record-page.tsx`).
 */
import { useMemo } from "react";
import type { StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import { sceneOfDocument } from "~/story/scenes";
import type { Actor, Ref, Scene } from "~/story/story";
import { activeStory } from "~/story/trash";
import type { DocumentSession } from "~/workspace/document-session";
import { worldTab } from "~/workspace/tabs";
import { useBibleEdits } from "./bible-edit";
import { Citations } from "./citations";
import { SheetTab } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import { EditReport, Gaps, RecordText } from "./inspector-edits";
import { recordTouches } from "./inspector-model";
import {
  actor,
  KIND_GROUPS,
  quoted,
  RecordRef,
  useInspector,
} from "./inspector-parts";
import { SceneCheck } from "./scene-check";
import { WorldLinks } from "./sources";
import { sceneArticleLinks } from "./sources-model";
import { StorySheet } from "./story-sheet";
import { linkWords } from "./story-words";
import { ToolSection, ToolTitle } from "./tool-panel";

/** The Details tool. A loose draft has only what it cites. */
export function SceneDetails({
  session,
  active,
}: {
  session: DocumentSession;
  /** It is the open tool. What isn't seen isn't worked out again. */
  active: boolean;
}) {
  const { bible } = useServices();
  const state = useStore(bible.state);
  const story = useMemo(
    () => (state.kind === "ready" ? activeStory(state.story) : null),
    [state],
  );
  const scene = story ? sceneOfDocument(story, session.documentId) : undefined;
  return (
    <section className="tool sources scene-details" aria-label="Details">
      <ToolTitle>Details</ToolTitle>
      {story && scene ? (
        // What is half written here belongs to the scene's record, as on its
        // own page, and Home's way back to it is the record's address.
        <SheetTab value={worldTab(`scene:${scene.id}`)}>
          <StorySheet story={story} sheet={`scene:${scene.id}`}>
            {active && <SceneFields scene={scene} />}
            <WorldLinks session={session} story={story} scene={scene} />
            {active && <SceneRecords scene={scene} />}
            <Citations session={session} frame={ToolSection} />
            {active && (
              <>
                <Gaps
                  subject={{ kind: "scene", id: scene.id }}
                  frame={ToolSection}
                />
                <SceneCheck sceneId={scene.id} />
              </>
            )}
            <EditReport />
          </StorySheet>
        </SheetTab>
      ) : (
        <Citations session={session} frame={ToolSection} />
      )}
    </section>
  );
}

/** How a scene's summary is asked for and saved, wherever it is written. */
export const summaryOf = ({ id, summary }: Scene) => ({
  field: "summary",
  label: "Summary",
  placeholder: "Add a summary",
  value: summary,
  command: (text: string): StoryCommand => ({
    type: "updateScene",
    id,
    summary: text,
  }),
});

function SceneFields({ scene }: { scene: Scene }) {
  return (
    <div className="scene-fields">
      <RecordText
        subject={{ kind: "scene", id: scene.id }}
        {...summaryOf(scene)}
      />
      <div className="scene-viewpoint">
        <span>Viewpoint</span>
        <Viewpoint scene={scene.id} />
      </div>
    </div>
  );
}

/** The actor whose eyes a scene is told through, chosen from the cast. */
export function Viewpoint({ scene }: { scene: string }) {
  const { story } = useInspector();
  const { writable, pending, edit } = useBibleEdits();
  const viewpoint = story.scenes.find((x) => x.id === scene)?.viewpoint;
  if (!writable)
    return viewpoint === undefined ? (
      <span className="gap">Not set</span>
    ) : (
      <RecordRef subject={actor(viewpoint)} />
    );
  const name = quoted(story, { kind: "scene", id: scene });
  const people = story.actors.filter((a) => a.kind === "person");
  const groups = story.actors.filter((a) => a.kind !== "person");
  const option = (a: Actor) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  );
  return (
    <select
      className="property-select"
      aria-label={`Viewpoint of ${name}`}
      value={viewpoint ?? ""}
      disabled={pending}
      onChange={(e) => {
        const chosen = e.target.value === "" ? null : e.target.value;
        void edit(
          { type: "setSceneViewpoint", id: scene, actor: chosen },
          chosen === null
            ? `Cleared the viewpoint of ${name}.`
            : `Told ${name} through ${quoted(story, actor(chosen))}.`,
        );
      }}
    >
      <option value="">Not set</option>
      {people.length > 0 && (
        <optgroup label="People">{people.map(option)}</optgroup>
      )}
      {groups.length > 0 && (
        <optgroup label="Organizations">{groups.map(option)}</optgroup>
      )}
    </select>
  );
}

/** The scene's events, facts, motivations and the rest, but for its articles. */
function SceneRecords({ scene }: { scene: Scene }) {
  const { story } = useInspector();
  const groups = useMemo(() => {
    const found = recordTouches(story, { kind: "scene", id: scene.id });
    const articles = new Set(
      sceneArticleLinks(story, scene).map(({ key }) => key),
    );
    const byKind = new Map<
      Ref["kind"],
      Map<string, { ref: Ref; how: Set<string> }>
    >();
    // Linked both ways, a record is still one row.
    for (const { kind, touches } of [
      ...(found?.touches ?? []),
      ...(found?.touchedBy ?? []),
    ])
      for (const { ref, how } of touches) {
        const key = formatRef(ref);
        if (articles.has(key)) continue;
        const rows = byKind.get(kind) ?? new Map();
        const row = rows.get(key) ?? { ref, how: new Set() };
        for (const each of how) row.how.add(linkWords(each));
        byKind.set(kind, rows.set(key, row));
      }
    return [...byKind];
  }, [story, scene]);
  return groups.map(([kind, rows]) => (
    <ToolSection key={kind} title={KIND_GROUPS[kind]} count={rows.size}>
      <ul className="tool-list">
        {[...rows].map(([key, { ref, how }]) => (
          <li key={key} className="tool-row">
            <span className="tool-row-main sources-row-main">
              <RecordRef subject={ref} className="" />
              <small>{[...how].join(" · ")}</small>
            </span>
          </li>
        ))}
      </ul>
    </ToolSection>
  ));
}
