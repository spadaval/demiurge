---
schema: atelier.review
schema_version: 3
round: 1
commit: 8db55c40a0c2cfd3976eb3da2e254e4563e0a6fe
reviewers:
- thread:delegated-task:command%3Amcp%3A4cad7daf-9371-458f-bd83-85c2b6882b0b%3Adelegate-task%3Af1f2bcaf-1800-4876-9d0d-5b429b784e21
model: null
verdict: changes
created_at: 2026-12-21T18:44:52.622Z
---

## Summary

I reviewed the mission plan at `8db55c40a0c2cfd3976eb3da2e254e4563e0a6fe`: `mission.md`, `decisions.md`, and all seven items (`worldcrafter-skjo`, `worldcrafter-pdd6`, `worldcrafter-rub3`, `worldcrafter-ub73`, `worldcrafter-7vtj`, `worldcrafter-sgwl`, `worldcrafter-b8lv`). I cross-checked the plan against `docs/shaping/demiurge-ia-authoring-rework.md`, `PRODUCT.md`, `DESIGN.md`, and the codebase at `8db55c40a0c2cfd3976eb3da2e254e4563e0a6fe` (`app/src/storage/types.ts`, `indexeddb.ts`, `memory.ts`, `fixtures/lighthouse-v{1,2,3}.json`; `app/src/story/store.ts`, `trash.ts`, `wiki.ts`, `containers.ts`; `app/src/content/projections.ts`, `markdown.ts`, `writer-notes.ts`, `schema.ts`; `app/src/workspace/document-session.ts`, `workspace.ts`, `connected-storage.ts`; `app/src/generate/generator.ts`, `editor/ai-segment.ts`, `editor/document-editor.ts`; `app/src/app/bible.ts`, `world.ts`, `manuscript.ts`, `article-drafts.ts`, `world-home-page.tsx`, `container-page.tsx`, `pages.tsx`, `rail.tsx`, `shell.tsx`). I did not read any other round-1 reviewer's file before writing this assessment or issuing my verdict. I could not check whether the owner has answered the open question about `[[writer notes]]` outside the repository.

- **Complexity:** high — introduces a new coherent multi-store read contract on `StorageAdapter`, a live workspace overlay/caching service across split panes and pending links, a shared word/Markdown projection layer, and three user-facing features (counts, Markdown export, global Find).
- **Value:** high — delivers Mission 5 of the owner's settled authoring rework (`docs/shaping/demiurge-ia-authoring-rework.md#6`): offline global search, accurate word counts without Markdown syntax tokens, and a readable manuscript export free of private working material.
- **Risk of merging it:** medium — merging only locks the plan rather than shipping code, so changes remain reversible, but the two unblocked starting items (`worldcrafter-skjo`, `worldcrafter-pdd6`) bake in an unsettled owner fork and three concrete contract gaps against the current codebase that would otherwise cause rework or broken behavior on migrated worlds and recovered generations.

The overall mission decomposition (two enablers, one end-to-end walking skeleton on World home, four delivery items) and the scope exclusions fit the shaping brief well. Four fix-now issues in `decisions.md` and the two unblocked starting items need resolution before starting implementation.

## Finding 1: Important: Unsettled owner fork on `[[writer notes]]` is committed into unblocked `worldcrafter-pdd6` and conflicts with Search

Recommendation: fix now

`decisions.md` ("Decisions for the plan", §2) proposes omitting closed `[[writer notes]]` across marks and links in the new manuscript view—reversing `worldcrafter-wknl`'s documented rule that export keeps literal notes (`app/src/content/writer-notes.ts:4-5`)—and explicitly notes *"The owner has been asked about this default."* However:

1. `worldcrafter-pdd6` has `blocked_by: []` and locks cross-mark inline note stripping directly into its `Ready for review` checklist (*"Test headings, quotes, rules, lists, links, placeholders, cross-mark inline notes and unclosed brackets"*), before the owner's decision is recorded. That conflicts with `mission.md` Authority (*"Ask the owner before changing product direction"*) and risks reworking `pdd6` and downstream fixtures.
2. `decisions.md` §2 states *"Use the same selected tree for plain scene matches, counts and readable Markdown."* Stripping `[[writer notes]]` from that shared tree silently makes remembered `[[writer notes]]` in scenes unsearchable—contradicting Explore note 3 (*"Writer notes `[[ … ]]` stay in `projectPlain`, so a remembered note is findable; they are not manuscript counts"*)—without deciding whether scene notes should be unsearchable or whether Wiki articles and loose drafts in `worldcrafter-sgwl` keep or strip `[[writer notes]]`.
3. `writerNoteCuts` (`app/src/content/writer-notes.ts:42`) operates on flat block text, not Plate `Inline[]` trees with marks and `Link` nodes. The plan does not specify what happens when a note spans a link boundary or consumes an entire link label (`[ [[todo]] ](url)`).

Suggested fix: Record the owner's answer on `[[writer notes]]` in `decisions.md` before `worldcrafter-pdd6` starts (or keep note stripping explicitly behind a settled owner decision). State explicitly whether Search indexes `[[writer notes]]` consistently across scenes, Wiki articles and loose drafts (keeping search text separate from manuscript counts/export if notes stay searchable). If cross-link note stripping stays in `worldcrafter-pdd6`, specify the behavior for notes spanning a link edge or emptying a link label.

## Finding 2: Important: Legacy `WorldEntry` ownership rules in `worldcrafter-skjo` risk falsely disputing migrated articles and legacy scenes

Recommendation: fix now

`decisions.md` (§1) and `worldcrafter-skjo` require reading `storyRecords`, `documents`, and `worldEntries` together, accounting for all owners before filtering, and withholding any disputed document from every result. In the codebase, however, `prepareWiki` (`app/src/story/wiki.ts:17-20, 169-215`) intentionally leaves every migrated `WorldEntry` record in `storage.worldEntries` alongside the new `Actor`/`StoryObject`/`WorldEntity` record (recording its `documentId` in `story.migratedEntries`, while `loadLegacyAliases` in `app/src/app/world.ts:75-85` still reads legacy aliases from `worldEntries`). Legacy worlds can also hold `WorldEntry` records with `facts.kind === "scene"` pointing to the same `documentId` as a `Scene` (`app/src/story/wiki.ts:169`).

Neither `decisions.md` nor `worldcrafter-skjo` distinguishes compatible `WorldEntry` records (a `kind: "scene"` entry alongside its `Scene`, or a non-scene entry alongside its migrated `Article`) from genuine conflicts (a non-scene `WorldEntry` colliding with a `Scene`, any `WorldEntry` on the Scratchpad ID, or an unlinked `WorldEntry` claiming a document so it cannot appear as a loose draft, as in `app/src/story/store.ts:825`). Moreover, `worldcrafter-skjo`'s check (*"test it against the legacy world fixture"*) will not catch a false-dispute bug because all three pinned fixtures (`app/src/storage/fixtures/lighthouse-v1.json`, `lighthouse-v2.json`, and `lighthouse-v3.json`) contain `"worldEntries": []`.

Suggested fix: Specify the `WorldEntry` compatibility vs. conflict rules in `decisions.md` and `worldcrafter-skjo`'s contract, and add a `worldcrafter-skjo` Ready-for-review test fixture with populated `worldEntries` covering migrated articles, `kind: "scene"` entries, unmigrated entries and conflicting scene/entry claims.

## Finding 3: Important: Reopening a scene does not settle a stored `"generating"` segment, leaving manuscript export blocked

Recommendation: fix now

`decisions.md` (Explore proposal 2 and §2) and `worldcrafter-7vtj` specify blocking manuscript download on unresolved stored `"generating"` segments and offering *"reopening by the writer"* to settle them, while writer downloads must flush open sessions, reread storage, and never mutate source documents during export (`decisions.md` §1).

In the current editor/session implementation, `"generating"` is session-only (`app/src/generate/generator.ts:56-59`): when a writer reopens a document with a stored `status: "generating"` segment, `createDocumentEditor` runs `normalizeNode` during construction and flips `status` to `"ready"` in memory (`app/src/editor/ai-segment.ts:487-494`) *before* `createSession` captures `seen = editor.children` (`app/src/workspace/document-session.ts:268`). Because `version === savedVersion`, `status` starts as `{ kind: "saved" }` and `hasUnsavedChanges()` returns `false`. Reopening the scene never writes `"ready"` back to storage, and `flushAll()` before download is a no-op. A writer who follows the prompt to reopen the scene sees a normal `ready`, `Saved` segment, returns to World home (or closes the tab), and hits the same blocked download on reread until they happen to edit, accept, or delete the segment.

Suggested fix: Align the recovery contract in `decisions.md` (and `worldcrafter-pdd6` / `worldcrafter-rub3` / `worldcrafter-7vtj`) with actual session persistence: either persist the `"generating"` → `"ready"` recovery when a writer opens the document in a writable session so reopening actually settles storage, or treat stored-only `"generating"` segments without an active live generation consistently with `generator.ts:56-59`, or explicitly instruct the writer to accept, edit, or discard the recovered segment rather than promising that reopening settles it.

## Finding 4: Important: The shared selection contract in `worldcrafter-skjo` and `worldcrafter-rub3` omits non-scene pages needed by `worldcrafter-sgwl`

Recommendation: fix now

`worldcrafter-skjo` already reads `storyRecords`, `documents`, and `worldEntries` in one coherent storage step and classifies ownership across all document types—including withholding disputed bodies from *"apparent loose writing"* (`worldcrafter-skjo` Ready for review). Yet `worldcrafter-skjo`'s Goal, Ready-for-review contract, and `worldcrafter-rub3`'s workspace service only expose active scene prose, while `worldcrafter-sgwl` says *"Use the shared active selection for scene hits. Add local page and draft results under the scope in decisions.md."*

If `worldcrafter-skjo` and `worldcrafter-rub3` discard or omit the classified non-manuscript active pages (books/chapters, Wiki folders, active articles including legacy `WorldEntry` aliases per `PRODUCT.md:65` / `app/src/app/world.ts:75`—which `decisions.md` §3 narrows to *"authored aliases"*—genuinely loose drafts, and withheld/problem records) and live open article/draft editor overlays (including unsaved first prose in `articleDrafts.editor(subject)`), then `worldcrafter-sgwl` will either have to perform a second uncoordinated storage read (breaking single-snapshot coherence across moves, Trash, and scene/article transfers) or rework `skjo` and `rub3` mid-mission.

Suggested fix: Define `worldcrafter-skjo`'s typed selection to surface both the ordered active manuscript scenes and the classified non-manuscript active world pages (containers, Wiki folders, active articles with authored and legacy aliases, genuinely loose drafts, and ownership/read problems) from the same coherent read, and note in `worldcrafter-rub3` / `worldcrafter-sgwl` how live overlays for open article and loose-draft editors (including `articleDrafts`) flow through the shared workspace service.

## Finding 5: Useful: Markdown export heading depth and grouping-break syntax are unspecified across `worldcrafter-pdd6` and `worldcrafter-7vtj`

Recommendation: defer

`decisions.md` §2 requires escaped single-line headings by durable book and chapter runs, then scene, *"with body headings subordinate"*, and *"Explicitly break a prior grouping when the next scene has no such parent."* CommonMark supports at most six heading levels (`#`–`######`), and Demiurge prose permits `h1`–`h3` (`app/src/content/schema.ts:66`): Book (`#`), Chapter (`##`), Scene (`###`), and body `h1`–`h3` (`####`–`######`) already reach level 6 with no headroom for a World title `#` heading. Meanwhile, `worldcrafter-pdd6` owns the formatted manuscript scene body (`exportReadableMarkdown` emits `#`–`###`) without specifying a heading-level offset/clamping API, and `decisions.md` leaves the Markdown representation of a grouping break (direct book scene after a chapter, or unassigned scene after a book—without colliding with prose `---` dividers) unspecified.

Suggested fix: Have `worldcrafter-pdd6`'s manuscript Markdown body projection accept a base heading depth (clamped to CommonMark level 6), and record in `decisions.md` before `worldcrafter-7vtj` starts the exact heading-level mapping (including whether a world title heading is emitted) and how grouping breaks are rendered in Markdown.
