/**
 * What a page or a panel about the story's records needs around it: the story
 * it reads, and a place for the edits made on it.
 */
import { type ReactNode, useMemo } from "react";
import { storyContradictions } from "~/story/contradictions";
import type { Story } from "~/story/story";
import { BibleEditsProvider } from "./bible-edit";
import { InspectorContext } from "./inspector-parts";
import { manuscriptView } from "./manuscript";

export function StorySheet({
  story,
  sheet,
  children,
}: {
  /** Without what is in Trash (`activeStory`). */
  story: Story;
  /** What it is about; another one clears the last edit's report. */
  sheet: string;
  children: ReactNode;
}) {
  const data = useMemo(
    () => ({
      story,
      contradictions: storyContradictions(story),
      sceneNumbers: manuscriptView(story, { position: () => undefined })
        .allScenes,
    }),
    [story],
  );
  return (
    <InspectorContext value={data}>
      <BibleEditsProvider sheet={sheet}>{children}</BibleEditsProvider>
    </InspectorContext>
  );
}
