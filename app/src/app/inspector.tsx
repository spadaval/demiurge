/**
 * The World tab: a planning page, an article or a record, by the tab's `at`.
 * Each kind of page has a file of its own; this one reads the world, picks
 * the page, and gives it the shared story, edits and report.
 */
import { type ReactNode, useEffect, useMemo } from "react";
import { storyContradictions } from "~/story/contradictions";
import { formatRef } from "~/story/refs";
import { refExists, resolveRef, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { ArticleSummary, isArticleSubject } from "./article";
import { ArticlePage } from "./article-page";
import { BibleEditsProvider } from "./bible-edit";
import { useServices, useStore } from "./hooks";
import { EditReport } from "./inspector-edits";
import {
  atText,
  type InspectorAt,
  type InspectorView,
  parseAt,
  viewTitle,
} from "./inspector-model";
import { InspectorContext, recordName } from "./inspector-parts";
import { manuscriptView } from "./manuscript";
import { CastPage } from "./planning-cast";
import { ContradictionsPage, QuestionsPage } from "./planning-questions";
import { SceneOrderPage } from "./planning-scene-order";
import { TimelinePage } from "./planning-timeline";
import { NoticePage, RecordPage } from "./record-page";

export { articleKindLabel, ViewLink } from "./inspector-parts";
export { Empty, LedgerGroup, LedgerRow } from "./ledger";

/** The World tab's sheet: the view or record its `at` names. */
export function WorldPage({
  at: text,
  live = true,
}: {
  at: string;
  /**
   * False in a pane that shows prose another pane is editing (the split
   * shell's one-editor rule): an article's prose then reads as a mirror.
   */
  live?: boolean;
}) {
  const { bible, articles } = useServices();
  const state = useStore(bible.state);
  const summaries = useStore(articles.pendingNames);
  const parsed = parseAt(text);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each visit reads the bible again
  useEffect(() => {
    void bible.refresh();
  }, [bible, text]);
  // A failed read is a Notice under the masthead (`BibleNotice`), not
  // the sheet's to say.
  if (state.kind !== "ready") return null;
  // A link to a folded record opens the record it was folded into.
  const at = resolveAt(activeStory(state.story), parsed);
  const formerSummary =
    parsed.kind === "record" &&
    at.kind === "record" &&
    isArticleSubject(parsed.ref) &&
    formatRef(parsed.ref) !== formatRef(at.ref) &&
    summaries.has(formatRef(parsed.ref))
      ? parsed.ref
      : null;
  return (
    <>
      {formerSummary && (
        <section
          className="page-sheet former-summary"
          aria-label="Unfinished former article summary"
        >
          <h2 className="section-title">
            Unfinished summary for the former article
          </h2>
          <ArticleSummary subject={formerSummary} />
        </section>
      )}
      <Inspector story={activeStory(state.story)} at={at} live={live} />
    </>
  );
}

/** `at`, with a record ref that names a folded record followed to its heir. */
function resolveAt(story: Story, at: InspectorAt): InspectorAt {
  return at.kind === "record"
    ? { kind: "record", ref: resolveRef(story, at.ref) }
    : at;
}

/** The World tab's title: the view's or the record's name. */
export function worldTabTitle(story: Story | null, at: InspectorAt): string {
  if (at.kind === "view") return viewTitle(at.view);
  if (at.kind === "unknown" || story === null) return "World";
  story = activeStory(story);
  const ref = resolveRef(story, at.ref);
  return refExists(story, ref) ? recordName(story, ref) : "Removed record";
}

const planning = {
  cast: CastPage,
  timeline: TimelinePage,
  "reader-order": SceneOrderPage,
  questions: QuestionsPage,
  contradictions: ContradictionsPage,
} satisfies Record<InspectorView, () => ReactNode>;

function Inspector({
  story,
  at,
  live,
}: {
  story: Story;
  at: InspectorAt;
  live: boolean;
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
      <BibleEditsProvider sheet={atText(at)}>
        <article className="inspector-sheet" aria-label="World">
          <Page at={at} live={live} story={story} />
          <EditReport />
        </article>
      </BibleEditsProvider>
    </InspectorContext>
  );
}

function Page({
  story,
  at,
  live,
}: {
  story: Story;
  at: InspectorAt;
  live: boolean;
}) {
  if (at.kind === "unknown")
    return (
      <NoticePage title="Nothing here">
        “{at.text}” is not a page of this world.
      </NoticePage>
    );
  if (at.kind === "view") {
    const View = planning[at.view];
    return (
      <div className="page-sheet page-sheet-wide" data-view={at.view}>
        <View />
      </div>
    );
  }
  return isArticleSubject(at.ref) && refExists(story, at.ref) ? (
    <ArticlePage subject={at.ref} live={live} />
  ) : (
    // Keyed, so nothing half written carries to the next record.
    <RecordPage key={formatRef(at.ref)} subject={at.ref} />
  );
}
