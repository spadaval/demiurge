/**
 * The World tab: a planning page, an article or a record, by the tab's `at`.
 * Each kind of page has a file of its own; this one reads the world, picks
 * the page, and gives it the shared story, edits and report.
 */
import { type ReactNode, useEffect, useState } from "react";
import { formatRef } from "~/story/refs";
import { refExists, resolveRef, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { worldTab } from "~/workspace/tabs";
import { ArticleSummary, isArticleSubject } from "./article";
import { ArticlePage } from "./article-page";
import { useServices, useStore } from "./hooks";
import { EditReport } from "./inspector-edits";
import {
  atText,
  type InspectorAt,
  type InspectorView,
  parseAt,
  viewTitle,
} from "./inspector-model";
import { recordName } from "./inspector-parts";
import { peopleTab } from "./motivations";
import { ContinuityPage } from "./planning-continuity";
import { EtudesPage } from "./planning-etudes";
import { QuestionsPage } from "./planning-questions";
import { SceneOrderPage } from "./planning-scene-order";
import { TimelinePage } from "./planning-timeline";
import { NoticePage, RecordPage } from "./record-page";
import { RuleAddress, RulesPage } from "./rules-page";
import { StorySheet } from "./story-sheet";

export { articleKindLabel, ViewLink } from "./inspector-parts";

/** The World tab's sheet: the view or record its `at` names. */
export function WorldPage({ at: text }: { at: string }) {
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
      <Inspector story={activeStory(state.story)} at={at} />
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
  if (at.kind === "people") return "People";
  if (at.kind === "unknown" || story === null) return "World";
  story = activeStory(story);
  const ref = resolveRef(story, at.ref);
  return refExists(story, ref) ? recordName(story, ref) : "Removed record";
}

const planning = {
  timeline: TimelinePage,
  "reader-order": SceneOrderPage,
  questions: QuestionsPage,
  contradictions: ContinuityPage,
  rules: RulesPage,
  etudes: EtudesPage,
} satisfies Record<InspectorView, () => ReactNode>;

function Inspector({ story, at }: { story: Story; at: InspectorAt }) {
  return (
    <StorySheet story={story} sheet={atText(at)}>
      <article className="inspector-sheet" aria-label="World">
        <Page at={at} story={story} />
        <EditReport />
      </article>
    </StorySheet>
  );
}

/**
 * A written scene has its details beside its text, so an address of its record
 * turns into that. One that got its text while it was on screen, as when the
 * writer starts it here, opens on the text alone.
 */
function WrittenScene({
  tab,
  documentId,
  details,
}: {
  tab: string;
  documentId: string;
  details: boolean;
}) {
  const { documentWork, workspace } = useServices();
  useEffect(() => {
    if (details) documentWork.open(documentId, "links");
    workspace.commands.replaceTab(tab, documentId);
  }, [documentWork, workspace, tab, documentId, details]);
  return null;
}

/** An address of the old Cast page turns into where its people are now. */
function PeoplePage({ story, tab }: { story: Story; tab: string }) {
  const { workspace } = useServices();
  const people = peopleTab(story);
  useEffect(
    () => workspace.commands.replaceTab(tab, people),
    [workspace, tab, people],
  );
  return null;
}

function ScenePage({
  story,
  at,
  id,
}: {
  story: Story;
  at: string;
  id: string;
}) {
  const { workspace } = useServices();
  const documents = useStore(workspace.documents);
  const documentId = story.scenes.find((s) => s.id === id)?.documentId;
  const [planned] = useState(documentId === undefined);
  return documentId !== undefined &&
    documents.some((d) => d.id === documentId) ? (
    <WrittenScene
      tab={worldTab(at)}
      documentId={documentId}
      details={!planned}
    />
  ) : (
    <RecordPage subject={{ kind: "scene", id }} />
  );
}

function Page({ story, at }: { story: Story; at: InspectorAt }) {
  if (at.kind === "unknown")
    return (
      <NoticePage title="Nothing here">
        “{at.text}” is not a page of this world.
      </NoticePage>
    );
  if (at.kind === "people")
    return <PeoplePage story={story} tab={worldTab(atText(at))} />;
  if (at.kind === "view") {
    const View = planning[at.view];
    return (
      // Scene order has columns to fill the wider page, and a rule its code.
      <div
        className={
          at.view === "reader-order" || at.view === "rules"
            ? "page-sheet page-sheet-wide"
            : "page-sheet"
        }
        data-view={at.view}
      >
        <View />
      </div>
    );
  }
  if (isArticleSubject(at.ref) && refExists(story, at.ref))
    return <ArticlePage subject={at.ref} />;
  if (at.ref.kind === "rule" && refExists(story, at.ref))
    return <RuleAddress id={at.ref.id} tab={worldTab(atText(at))} />;
  // Keyed, so nothing half written carries to the next record.
  const key = formatRef(at.ref);
  return at.ref.kind === "scene" ? (
    <ScenePage key={key} story={story} at={atText(at)} id={at.ref.id} />
  ) : (
    <RecordPage key={key} subject={at.ref} />
  );
}
