---
schema: atelier.review
schema_version: 3
round: 1
commit: 085b37e2663aaf1e23ae5e97bde6a8da606e58a7
reviewers:
- thread:delegated-task:command%3Amcp%3Abadcd87d-f73e-46ce-92ad-4b44a3d2e621%3Adelegate-task%3A5fd9781c-4f5b-4939-aaa3-0c2173f6bc72
model: null
verdict: changes
created_at: 2026-12-21T13:54:08.356Z
---

## Summary

Reviewed `master...085b37e2663aaf1e23ae5e97bde6a8da606e58a7` across all 15 changed files (`DESIGN.md`, `PRODUCT.md`, `docs/rebuild/document-work.md`, `app/src/app/document-work.ts`, `app/src/app/writing-work.ts`, `app/src/app/writing-tools.tsx`, `app/src/app/document-tools.tsx`, `app/src/app/world-home-page.tsx`, `app/src/app/passages-controller.ts`, `app/src/app/services.ts`, `app/src/app/trash.ts`, `app/src/app/work-guards.ts`, `app/src/app/hooks.tsx`, `app/src/app/writing-work.test.tsx`, and `.atelier/items/worldcrafter-6i2j/item.md`) against every Ready for review criterion, mission `worldcrafter-b62u`, and `docs/rebuild/document-work.md`.

**Sizing**
- **Complexity:** high — introduces a new world/version/document-scoped `DocumentWork` slot registry (`document-work.ts`) and writing-work state/recheck controller (`writing-work.ts`) that future document tools (`worldcrafter-gs2x`, `worldcrafter-z2ab`) and shared departure, unload, checkpoint, and Trash guards depend on.
- **Value:** high — directly enables returning to writing directions and previews across tabs, collapsed panels, and split panes without losing work or misapplying stale suggestions.
- **Risk of merging it:** high — passive editor selection sync breaks explicit discard and raises false departure/unload guards while the panel is collapsed, `reconcileWork` can permanently invalidate brand-new scenes/articles before `workspace.documents` refreshes, restored documents remain locked against fresh requests after per-draft discard, and `Draft beat` / `Keep as alternative` mis-send hidden excerpts or misreport pre-mutation refusals.

The scope matches the mission's enabler contract and no `Shrink:` or `Reject:` finding applies. The core architecture—independent tool slots with separate guards, session leases held only during active operations and failed-save retries, canonical fingerprinting, once-only segment/provenance IDs, and Trash rollback vs post-commit invalidation—is solid once the four `fix now` bugs below are fixed.

**What was checked and how**
- **Automated checks:** ran `atelier check`, `git diff --check master...085b37e2663aaf1e23ae5e97bde6a8da606e58a7`, `bun test src/app/writing-work.test.tsx` (52 pass, 0 fail), and full `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` across 417 files clean, and 3,662 pass / 0 fail across 150 test files).
- **Code audit:** checked offscreen slot lifetime and independent payload/guard isolation (`document-work.ts`, `work-guards.ts`, `history-control.tsx`), canonical source fingerprinting and rechecks across editor disposal / same-ID edits / block ranges / beats / alternatives / owners (`writing-work.ts`, `passages-controller.ts`), once-only insertion/provenance and alternative retry across storage failure and lost acknowledgements (`document-session.ts`, `workspace.ts`, `writing-work.ts`), Trash prepare/rollback/commit/restore and orphan reconciliation (`trash.ts`, `services.ts`, `article-drafts.ts`, `scene-creation.ts`), and reader/world isolation.
- **Live reproductions:** executed targeted `bun -e` reproductions against the branch's real services, `DocumentTools`, `WritingTools`, `PassagesController`, `Trash`, and `preventDeparture`, reproducing Findings 1–4 directly.
- **Not verified:** live browser / Chromium runs at 320/860/1400 px (owned by parent per item report), live providers, physical phones, Safari, deployed workers, and cross-device sync.

## Finding 1: Critical: Editor selection sync in `WritingTools` breaks explicit discard and raises false pending guards while collapsed

Recommendation: fix now

This breaks Ready for review line 4 ("Verify explicit discard releases guards") and line 5 ("Indicate pending work on the collapsed toolbar").

`writingSlot` marks a slot pending whenever `s.excerpt` is truthy (`app/src/app/writing-work.ts:124-132`). Meanwhile, `WritingTools` (`app/src/app/writing-tools.tsx:72-78`) unconditionally syncs any non-empty editor selection into the slot via a `useEffect`:
```tsx
useEffect(() => {
  if (selectedText && selectedText !== cleared)
    patch({
      excerpt: selectedText,
      selection: selection ? structuredClone(selection) : null,
    });
}, [selectedText, cleared, selection, patch]);
```
Because `DocumentTools` (`app/src/app/document-tools.tsx:84-85`) keeps `<WritingTools>` mounted inside `<div hidden={active !== i}>` once visited, this produces two reproduced failures in normal use:

1. **Explicit discard fails to release guards:** Select text in the editor (e.g. `"Rain"`), open Write & revise, click `Clear excerpt` (`cleared` becomes `"Rain"`), enter a direction, and click `Discard writing work` (`slot.discard()`). `slot.discard()` resets `cleared` to `""`. `WritingTools` re-renders with `cleared` changed from `"Rain"` to `""`, immediately re-runs the `useEffect`, and writes `excerpt: "Rain"` back into `slot.state`. Reproduced live: right after clicking `Discard writing work`, `slot.pending()` is `true`, `slot.state.get().excerpt` is `"Rain"`, and `preventDeparture(services, "leaving this world")` still refuses departure (`"Finish or discard pending document work from World home before leaving this world."`). Even when `cleared` was already `""`, `<q>{excerpt}</q>` continues displaying the selection after discard and the next selection change immediately turns `slot.pending()` back to `true`.
2. **Passive text selection while collapsed triggers false pending guards and overwrites retained targets:** After opening Write & revise once and collapsing it (`active === null`), highlighting any words in the document to copy, format, or delete triggers the hidden `<WritingTools>` effect. Reproduced live: selecting `"tapped"` while Write & revise is collapsed sets `slot.pending() === true`, flips the collapsed button to `"Write & revise · Pending"`, adds an entry to World home's `Unfinished writing`, and blocks Versions checkout, world departure, and browser reload—even though the writer never entered a direction or ran a request. If the writer already had a retained excerpt/target, highlighting another passage while the panel is collapsed silently overwrites `slot.state.excerpt` and `slot.state.selection`.

**Suggested direction:**
- Do not let a hidden/collapsed `<WritingTools>` panel observe selection changes and mutate `slot.state`, and do not treat passive editor selection alone as unsaved/pending work that blocks departure/reload.
- Ensure explicit `slot.discard()` releases all guards even when text remains selected in the editor (for example, keep live selection ephemeral until the writer actually types a direction, selects a beat/non-default intent, or runs a request—or capture `cleared` across discard without immediately re-pending).
- Add tests covering explicit discard while text is selected (both before and after `Clear excerpt`) and selecting text while the Write & revise panel is collapsed.

## Finding 2: Important: `reconcileWork` permanently invalidates newly created documents before `workspace.documents` refreshes

Recommendation: fix now

In normal use, creating a new World Wiki article's first prose or a new scene can permanently mark its Write & revise slot as removed/invalidated even though nothing was ever trashed or deleted.

`app/src/app/services.ts:180-189` runs `reconcileWork` on both `bible.state` and `workspace.documents` updates, passing `new Set(workspace.documents.get().map((d) => d.id))` to `documentWork.reconcile`. In `app/src/app/document-work.ts:141-151`, any slot whose `documentId` is not in `available` is marked `status = "missing"` and `entry.invalidated.set(true)`; once `invalidated` is set to `true`, a later `"available"` reconciliation never clears it.

In the app, `bible.state` can refresh before `workspace.documents` contains a newly stored document:
- In `app/src/app/article-drafts.ts:226-261`, `addArticleDocument` writes through `bible.storage` (triggering `bible.refresh()`), fires `void workspace.refreshDocuments()` without awaiting it, and runs `handOff` (opening the session and enabling `DocumentTools`) in parallel.
- In `app/src/app/scene-creation.ts:136-137`, `await bible.refresh()` explicitly completes before `await workspace.refreshDocuments()`.

Reproduced live: creating a document via `addSceneWithDocument`, opening `writingSlot(services.documentWork, "doc2")`, and running `bible.refresh()` before `workspace.refreshDocuments()` sets `availability = "missing"` and `invalidated = true`. Once `workspace.refreshDocuments()` completes, `availability` returns to `"available"`, **but `invalidated` remains `true` permanently**, showing `"The source was removed or restored..."` and disabling `runWriting` on the new document.

**Suggested direction:**
- Do not mark a document `"missing"` from a stale `workspace.documents` list during a `bible.state` notification (or while `workspace.session(entry.documentId)` is open), and do not permanently invalidate an empty slot that holds no pending drafts/targets (or only infer `"missing"` on confirmed document-list refreshes after the document was previously seen or confirmed absent).
- Add a regression test exercising a newly created article/scene where `bible.refresh()` resolves before `workspace.refreshDocuments()`.

## Finding 3: Important: After Trash restoration, discarding stale drafts leaves Write & revise stuck invalidated and blocks a fresh request

Recommendation: fix now

In normal recovery after restoring a trashed document, discarding the stale draft(s) does not allow the writer to start a fresh request—contradicting `docs/rebuild/document-work.md:45-46` and `DESIGN.md` ("Restoration makes the draft available for copy or discard and a fresh request; it cannot authorize the old target").

`slot.invalidated` is a slot-wide flag (`app/src/app/document-work.ts:13,137`) that blocks both `applyWriting` (`app/src/app/writing-work.ts:306`) and `runWriting` (`app/src/app/writing-work.ts:213`, `app/src/app/writing-tools.tsx:182`). The only code path that resets `slot.invalidated` to `false` is `slot.discard()` (`app/src/app/document-work.ts:84`, wired to `"Discard writing work"`). Each draft's own `"Discard"` button (`app/src/app/writing-tools.tsx:265-274`) only calls `patch({ drafts: drafts.filter((d) => d !== draft) })`.

Reproduced live: after trashing and restoring a scene with a pending draft, discarding the draft via the per-draft discard path and clearing the inputs leaves `slot.pending() === false`, yet `slot.invalidated.get()` stays `true`. The `"The source was removed or restored..."` warning never clears, the primary action button stays disabled, and `runWriting` refuses to send a fresh request (`calls === 1`) unless the writer also clicks `"Discard writing work"` on an already-empty slot.

**Suggested direction:**
- Track removal invalidation per captured draft/target (or stamp drafts/captured targets as invalidated on removal while allowing a fresh `runWriting` request once `availability === "available"`), so pre-removal drafts can never authorize Insert or Keep after restoration while a writer can discard stale drafts and immediately run a fresh request on the restored document.
- Test restoration -> per-draft discard (and/or fresh request) -> new draft succeeds while old pre-removal draft still refuses Insert and Keep.

## Finding 4: Important: `Draft beat` sends a hidden stale excerpt, exposes `Keep as alternative` for unanchored beats, and misreports pre-mutation `Keep` refusals

Recommendation: fix now

Normal `Draft beat` and `Keep as alternative` flows regress two behaviors from pre-change `writing-tools.tsx` and misreport pre-mutation refusals:

1. **Hidden excerpt sent on `Draft beat` (`app/src/app/writing-work.ts:263,282`):** `WritingTools` hides the excerpt whenever a beat is selected (`const excerpt = beat ? "" : ...`, `app/src/app/writing-tools.tsx:67`), matching the previous UI. However, `runWriting` passes `input.excerpt` unconditionally into `briefOf(input.job, input.excerpt, ...)` and saves `quote: input.excerpt`. Reproduced live: when a writer previously had text selected (`slot.state.excerpt = "STALE HIDDEN EXCERPT"`) and then chose `Draft beat` + a beat, the UI showed no excerpt, yet the request sent to the model still contained `Excerpt:\nSTALE HIDDEN EXCERPT`.
2. **Unanchored beats expose a broken `Keep as alternative` button (`app/src/app/writing-work.ts:231-233`):** Previously `rewriteTarget` was `null` when `anchored.length === 0`. Now `runWriting` sets `target = { kind: "beat", beatId: beat.id }` even for unanchored beats, so `WritingTools` renders `Keep as alternative`. Clicking it fails in `branchBeat` with `empty_target` (`Beat "..." has no anchored prose to branch.`), leaving `draft.alternative === false`.
3. **Pre-mutation `Keep as alternative` refusals always tell the writer to retry (`app/src/app/writing-work.ts:407-409`):** Whenever `offerRewriteAlternative` returns `err(...)`, `applyWriting` ignores `result.error` and whether `onMutation` ran (`draft.alternative`), always reporting `"Could not save this version. Retry to save the same attempt."`. Reproduced live for an unanchored beat; the same wrong message appears if `options.valid()` refuses a passage edited during async setup or if `branchBlocks` returns `mixedBeats`. Likewise, if the post-`validDraft` `fingerprint` check (`writing-work.ts:374`) or missing-`after` check (`writing-work.ts:419`) fails, `applyWriting` returns silently after clearing `problem` on line 363.

**Suggested direction:**
- In `runWriting`, pass `beat ? "" : input.excerpt` as the excerpt/quote, and set `target` for a beat to `anchored.length ? { kind: "beat", beatId: beat.id } : null`.
- In `applyWriting`, distinguish pre-mutation refusals (`!draft.alternative`, reporting the changed-passage message or `result.error.reason`) from post-mutation save failures (`draft.alternative`, instructing the writer to retry saving the same attempt), and set a clear `problem` message instead of returning silently at lines 374 and 419.

## Finding 5: Useful: World home `PendingDocumentWork` opens World articles at `/doc/$documentId` with raw document titles

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in e80b438 and verified in 2-0y34. World home used the renamed article title and reopened its owner page at all three Chromium widths.

In `app/src/app/world-home-page.tsx:393-407`, `PendingDocumentWork` derives the source label solely from `workspace.documents` (`documents.find((d) => d.id === entry.documentId)?.title || "Source document"`) and always navigates to `/doc/$documentId`. Unlike `Recent writing` on the same page (`world-home-page.tsx:253-269`, backed by `homeRecents`), it ignores renamed scene/article owner titles in `bible.state` and opens World articles as a raw document tab rather than `/world?at=<kind>:<id>` (and `app/src/app/writing-work.test.tsx:514-585` exercises `"article"` only via `/doc/doc`, not the Article sheet). Opening `/doc/$documentId` still shares the live editor safely, so this can be deferred or tightened alongside the fixes above.
