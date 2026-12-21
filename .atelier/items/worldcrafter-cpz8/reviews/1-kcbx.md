---
schema: atelier.review
schema_version: 3
round: 1
commit: e95a989aa33c5cd94baf964118e7e2d6591698dd
reviewers:
- thread:delegated-task:command%3Amcp%3Ab9b2666f-9f91-429a-8f99-ef883d0ec4a2%3Adelegate-task%3A714d63f0-eedc-4c22-8e70-71b49b1a8379
model: null
verdict: changes
created_at: 2026-12-21T06:35:51.390Z
---

## Summary

Reviewed `worldcrafter-cpz8` (`master...e95a989aa33c5cd94baf964118e7e2d6591698dd`) against `AGENTS.md`, `worldcrafter-ygt7` `decisions.md` sections 2–3, `item.md`, `docs/rebuild/story-proposals.md`, `PRODUCT.md`, `DESIGN.md`, and the full 20-file diff.

What was checked and how:
- **App check suite:** Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/`. TypeScript (`tsc --noEmit`), Biome (398 files), and all 2,944 tests across 139 files passed with 0 failures. `atelier check` also passed.
- **Held-queue mutation, isolation, forward links, and history (independently reproduced on memory and fake IndexedDB):** Ran an independent script that declined a whole-page proposal, held the story queue via `transactStory`, started a selection `stage` call with `exclusive: true`, mutated the caller's `source.text`, `source.context`, `systemPrompt`, `offered` array, `maxSteps`, `binding.profile.model`, nested `binding.profile.sampler.stop`, `binding.sampler.stop`, and `binding.tools`, then released the queue. Verified multi-step forward references (`addMembership` and `addFact` referencing later `addActor` and `addDrive` with canonical IDs) produced a valid `pending` set, all 3 outgoing requests and the saved selection record (plus JSON export and Git tree/commit round trip) excluded the unselected sentinel and kept the original nested sampler, stale acceptance was refused when an ID became occupied, and `listSessions` stayed empty.
- **Contract and policy inspection:** Verified `PROCESS_TOOLS` offers only the 9 creation/linking/filing commands (`addActor`, `addMembership`, `addDrive`, `addFact`, `addObject`, `addEntity`, `addFolder`, `fileArticle`, `addEvent`) with no queries, updates, removals, or prose commands; `preview.request` matches the first request built in `proposals.ts` with no credentials exposed; `exclusive` serializes concurrent/reopened producers and blocks on `pending`, `collecting`, or invalid/unsupported records; the final `beforeWrite` callback prevents Stop from publishing a `pending` set; `subscribeDocumentEditor` keeps selection observers alive across the first-save `DocumentSession` handoff; readers, split mirrors, and failed/read-only Scratchpad states do not mount `ScratchpadProcess`; and ordinary discussion / live runner code is untouched.
- **Mounted UI and selection boundary checks (independently reproduced):** Exercised mounted Strict Mode `<ScratchpadPage>` flows for post-decision review close + tab/pane return, opening a whole-page preview followed by a lost-selection `Process selection` click, and same-batch content edit + selection before blur. Found two user-facing UI state bugs (`fix now`) and one narrow selection-batch edge case (`defer`).
- **Not checked here:** Real Chromium rendering, physical touch/phone behavior, live LLM providers, builds, dev servers, or sync across devices (out of scope for this review).

### Sizing

- **Complexity:** high — adds the Scratchpad Process producer, reusable selection boundary, synchronous staging snapshot and exclusivity in `proposals.ts`, persistent editor change hooks across first-save handoff, and inline preview/review UI across 20 files.
- **Value:** high — delivers the core Scratchpad-to-story review workflow required by `worldcrafter-ygt7`'s outcome without altering the original writing.
- **Risk of merging it:** medium — core staging isolation, exclusivity, and storage guarantees hold on both adapters, but two UI state bugs reopen closed/decided reviews (re-locking world departure and Versions checkout on tab return) and leave an armed whole-page preview open below a refused selection message.

## Finding 1: Important: Closing or deciding a Process review leaves `process.state.review` set, reopening it and re-locking departure on return to Scratchpad

Recommendation: fix now

In `app/src/app/scratchpad-process.ts` (lines 118–127), `createScratchpadProcess` stores `review: result.value.id` and `message: "Ready to review. The original writing is unchanged."` in the workspace-scoped `process.state` store and never clears them when the review panel is closed or decided. In `app/src/app/scratchpad-process-ui.tsx` (lines 52–61 and 200–209), `ScratchpadProcess` runs:

```tsx
useEffect(() => {
  if (state.review) {
    ...
    setReview(state.review);
  }
}, [state.review]);
```

and `onClose` only calls local `setReview(null)`.

In normal use, once a writer runs Process, accepts or declines the changes (or explicitly clicks **Close review** so they can leave the world or switch versions), switching to another tab (or shifting focus across a split Scratchpad pane so `live` toggles) and returning to Scratchpad remounts `ScratchpadProcess`. On mount, the effect reads the stale workspace `state.review`, automatically reopens `<StoryReviewPanel>` for that already-closed/decided (or failed/stopped) proposal, re-acquires `reviewWork.open.hold()`, re-blocks both `preventDeparture` and `preventSwitch` (`"Close the story review before leaving this world / switching versions"`), and redisplays the stale `"Ready to review. The original writing is unchanged."` status message above an already-applied or declined review.

Reproduced in a mounted Strict Mode run: after completing Process, accepting all changes, and clicking **Close review** (confirming `.story-review` was removed and both `preventDeparture` and `preventSwitch` returned `null`), unmounting and remounting `<ScratchpadPage live={true} />` reopened `.story-review`, made `preventDeparture` and `preventSwitch` block again, and showed `"Ready to review"`.

Clear or acknowledge `state.review` (and clear stale `state.message`) when the review panel closes (and avoid auto-reopening terminal reviews) so closing a review permanently releases the panel and departure/Versions guards across tab and pane switches.

## Finding 2: Important: Clicking Process selection with a lost selection (or an unavailable choice) leaves an open whole-page preview armed and submittable

Recommendation: fix now

In `app/src/app/scratchpad-process-ui.tsx` (lines 65–85), `choose(whole, button)` overwrites `trigger.current` and returns early when `outstanding` is present, `boundary.current?.capture(whole)` returns `null`, or `process.prepare(choice)` returns `Err`, without calling `setPreview(null)`.

If a writer opens **Process whole page** (opening `.process-preview` for the full page) and then clicks **Process selection** without an active selection, the UI displays `"Select the words again, then choose Process selection. Nothing was sent."` while leaving the previous **Send whole page for review** preview and its **Send for review** button mounted and armed right beneath that notice. Clicking **Send for review** then sends the whole page including unselected text. Likewise, if Settings clears the Agent model or an outstanding saved review appears while a preview is open, clicking Process shows the error or opens the review panel without dismissing and invalidating the stale preview.

Reproduced in a mounted Strict Mode run: opening **Process whole page** then clicking **Process selection** with no selection displayed `"Select the words again"` while `.process-preview` remained open, and clicking **Send for review** sent `"OUTSIDE chosen"`.

Call `setPreview(null)` at the start of `choose(...)` so any prior preview is immediately dismissed and closed whenever the writer makes a new Process choice that fails, is blocked, or redirects to an outstanding review.

## Finding 3: Useful: `scratchpadSelection` drops a non-collapsed selection created in the same Slate change batch as a content edit

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in b375a2c and verified in 2-m03a. The observer now captures a selection made in the same batch as an edit before blur

In `app/src/app/scratchpad-selection.ts` (lines 22–33), when `observe()` detects `next !== baseline`, it sets `baseline = next; chosen = null; return;` and skips inspecting `editor.selection`.

If a single Slate change batch modifies content and leaves a non-collapsed selection active (for example Undo restoring a selection, or a batched edit+select via `withoutNormalizing`) and the editor then blurs when moving focus to the toolbar, `chosen` remains `null` and `capture(false)` returns `null` even though a valid non-collapsed range existed in the updated document. Reproduced with `createDocumentEditor`, `withoutNormalizing` (`insertText` + `select`), and `deselect()`.

Because `valid()` already checks `content(editor) === before`, removing the early `return` after resetting `chosen = null` preserves content-edit invalidation for earlier captures while still recording any non-collapsed selection present after the batch.
