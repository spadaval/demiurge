---
schema: atelier.review
schema_version: 3
round: 1
commit: fec5f9997ced66266dc98ba0f7138f77e532a2d4
reviewers:
- thread:delegated-task:command%3Amcp%3Aa2cfa2b8-2b56-4df5-a438-a4864e49f449%3Adelegate-task%3A60ff4561-fd13-4b68-bbad-e78caddcc385
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T18:55:59.604951559Z
---

## Summary

Complexity: high. The change adds first-write article draft state, document-session leases without tabs, and a shared-editor identity across article and document tabs.
Value: high. Article prose, structured facets and bidirectional scene links are required by the mission's Wiki outcome.
Risk of merging: high. Leaving during the first save can silently lose prose, and the workspace reports no unsaved changes.

I reviewed `git diff master...fec5f9997ced66266dc98ba0f7138f77e532a2d4`, the item, the mission's architecture (especially section 5), and the surrounding story queue, bible refresh, document sessions, title drafts, name resolution and apparatus builders. I checked the Article sheet/title, lazy atomic creation, Infobox controls, backlink ordering/navigation, folded refs, documentId-based RecordActions, and the added tests against the Done when lines.

`cd app && bun run check` passed: typecheck, Biome, and 1,912 tests, zero failures. The fresh-world test covers the main write/reload/fact-edit/backlink round trip; the store tests cover atomic failure, and the pane test covers one mounted prose editor. Those tests do not cover leaving during the first save or the linked document tab's naming behavior. Temporary reproductions outside the checkout, in `/tmp/v21q-review-mlyci5g2/article-review.test.tsx`, reproduced the three problems below. They use the existing app-test harness and controlled storage completion, without a server. I did not check browser layout, real IndexedDB timing, or deployment. No application files were changed.

The value warrants finishing these fixes. No Done when line needs shrinking to reach the Outcome.

## Finding 1: Critical: Leaving during the first save loses prose typed after that save began
Recommendation: fix now

Done when line 2 requires that the article's prose survives a reload. `app/src/app/article.tsx:399-417` takes one content snapshot for `addArticleDocument`, then hands the still-editable draft to an in-memory map. Only the mounted `ProseEditor` effect at `article.tsx:309-321` copies any later typing into a document session. If the writer switches sheets before the first save finishes, that effect never runs. The draft is not included in `Workspace.hasUnsavedChanges()` or `flushAll()`, so the later typing has no save owner and closing/reloading receives no unsaved-change warning.

Reproduction: open a fresh place, hold the first batch containing `saveDocument`, type `Grey stone.`, type ` Gulls.` while the batch is held, navigate to `/world?at=timeline`, release the batch, and call `workspace.flushAll()`. Storage contains only `Grey stone.` and `workspace.hasUnsavedChanges()` returns false. Recreating app services and reopening the article displays `Grey stone.`, losing ` Gulls.`. This is an ordinary tab switch while storage is busy, not a failed write.

Make the first-write handoff and any remaining save belong to a service/session that outlives the mounted article. Completing the batch must transfer and persist the latest draft even when no article editor mounts, and pending/failed first-write work must participate in the workspace's unsaved/flush lifecycle. Add a regression that types more during a held first write, leaves, and reloads after flushing; all typed prose must remain. Reopening the article should not be required to save it.

## Finding 2: Important: Opening the article in its own tab restores a second, independently editable name
Recommendation: fix now

The new action at `app/src/app/inspector.tsx:2206-2214` opens an article through `DocumentPage`, whose `TitleField` reads `useSessionName` and calls `manuscript.rename`. `app/src/app/names.ts:12-48` resolves only scenes, and `app/src/app/manuscript.ts:165-174` treats a Wiki article as a loose document. Consequently, this action displays the stale `StoredDocument.title` and renames that separate value instead of the actor/object/entity. This violates the mission's architecture section 5, which explicitly applies one-name ownership to Wiki articles; the Report's proposed follow-up leaves the new user flow incorrect now.

Reproduction: write the Saltcombe article, rename its entity to `Saltcombe Haven`, then click `Open the article in its own tab`. Its title field reads `Saltcombe`. Edit that field to `Saltcombe Quay` and blur: the saved document title becomes `Saltcombe Quay`, while the entity remains `Saltcombe Haven`. Returning to the Article sheet restores `Saltcombe Haven`. The two title fields also use different draft keys (`article:<ref>` versus the document ID), so they cannot share pending/refused renames.

Resolve linked actor/object/entity names wherever the linked document is displayed, and route its document-tab title edits through the same record command and title-draft identity as the Article sheet. Keep the linked record as the sole source of its name; do not synchronize a second title copy. Cover reading, renaming, and pending draft/refusal behavior when switching between the Article sheet and its document tab, while retaining scene and loose-document behavior.

## Finding 3: Critical: Actor names in Manuscript gloss notes still cannot open their articles
Recommendation: fix now

Done when line 5 requires an entity reference in Manuscript apparatus to open its Article sheet. The new `named()` run supports that, but `app/src/layers/bible.ts:623-636` uses it only for the fact/event being discussed. The viewpoint actor is still emitted through `strong()` with the actor name and knowledge status combined, or interpolated into one plain-text run. `app/src/app/gloss.tsx:633-653` renders those runs as spans/text because they have no `ref`. Similarly, version tellers are flattened into plain text at `bible.ts:526-531`. These names come from known actor IDs, so their target is available without scanning prose.

Reproduction: `bibleScene(ninefoldStory(), "scene-4-2")` produces the Irony body `The reader knows [fact:kesh-sold] ...; Ardelia Vane doesn't know it yet.` The fact run carries `ref: "fact:kesh-sold"`, but the Ardelia run is only `{ text: "Ardelia Vane doesn't know it yet", strong: true }`. There is no `actor:ardelia` reference to follow from that note. The Version note's `Aldric II` has the same problem. Thus the Report's Irony/Viewpoint coverage does not provide the reverse jump for the named actor.

Preserve the actor refs when composing those apparatus runs and use linked name runs for viewpoint actors, their knowledge turns, and version tellers. Keep the surrounding sentence text unchanged. Add coverage that follows an actor name from a gloss note to its Article sheet, alongside the existing fact/place link coverage.
