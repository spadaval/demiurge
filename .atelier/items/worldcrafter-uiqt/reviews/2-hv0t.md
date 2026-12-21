---
schema: atelier.review
schema_version: 3
round: 2
commit: f5f708b24bb118d942f4d25c777ccdd8e07f817c
reviewers:
- thread:delegated-task:command%3Amcp%3Adcabdeb8-626c-485e-9f51-5c11bfbb6f6f%3Adelegate-task%3A2b59efd7-205d-4a6e-a777-2a892bb1867b
model: null
verdict: approve
created_at: 2026-12-21T16:35:14.013Z
---

## Summary

Reviewed the full change `master...f5f708b24bb118d942f4d25c777ccdd8e07f817c` with focus on the round 2 commits (`04705bbc..f5f708b24bb118d942f4d25c777ccdd8e07f817c`) against the item brief, `.atelier/missions/worldcrafter-b62u/mission.md`, `.atelier/missions/worldcrafter-b62u/decisions.md` (§3), `PRODUCT.md`, and `DESIGN.md`.

What was checked and how:
- **Prompt edit protection (`app/src/app/generation.ts`, `app/src/app/generation-ui.tsx`, `app/src/app/pending-edits.ts`, `app/src/generate/context-viewer.tsx`, `app/src/app/generate.app.test.tsx`):** Verified `holdPromptEdits` integrates with `createPendingEdits()` so mounted unsent Prompt edits (chat messages, completion prompt, and parameters including invalid JSON) hold replacement requests in `openRequest`, `selectSections`, and `showSegmentRequest` both before and after asynchronous reads, showing an info notice until the writer sends or clicks `Discard edits`. Verified `<fieldset className="context-viewer-fields" disabled={sending || assembling}>` pauses field edits while rebuilding, `BibleSections` disables `Pin`/`Leave out` when `edited` and uses `aria-disabled` + click guard while `assembling`, and `ArticleRequest` (`app/src/app/article.tsx`) already focuses only on open (`[visible]`). Verified the new tests in `generate.app.test.tsx` cover user-message and invalid-JSON parameter edits, direct `selectSections`/`openRequest` calls, `Discard edits`, and held section rebuilds.
- **Keyboard focus during section rebuilds (`app/src/app/gloss.tsx`, `app/src/generate/context-viewer.tsx`, `app/src/app/generate.app.test.tsx`):** Verified `Gloss` now keys its auto-focus `useLayoutEffect` on `slipOpen` (`slip !== null`) rather than `slip.record.id` and checks `document.activeElement === opener && !element.contains(opener)` on the animation frame, preventing section rebuilds from stealing focus to `Send` while keeping `ResizeObserver` attached and `slipKey` re-measuring layout. Independently ran a DOM probe of `ContextViewer` across a `record` swap (`Leave out People in it`, where `record.request` changes) and a local Playwright/Chromium check confirming synchronous `disabled` attribute toggle within the layout commit preserves button focus in Chromium (see Finding 1 below for the non-blocking transient flicker).
- **Round 1 useful findings, responsive CSS, and docs (`app/src/app/styles.css`, `app/src/generate/ui.test.tsx`, `PRODUCT.md`, `DESIGN.md`):** Verified `.context-viewer-section-actions` wraps unconditionally, `:is(:disabled, [aria-disabled="true"])` styles both paused and edit-locked states, and the 44px minimum target rules now cover `@container pane (max-width: 900px)` as well as `@media (max-width: 900px), (any-pointer: coarse)`, including `.writing-body > article > button` (`Discard attempt`). Verified `ui.test.tsx` explicitly asserts `"Original assembly breakdown, before edits"` on a stored `RevisionRecord` with `breakdown` and renames the local-edit test accurately. Verified `PRODUCT.md` and `DESIGN.md` match the implemented behavior.
- **Core invariants and full check suite:** Spot-checked `builder.ts`, `requests.ts`, `writing-work.ts`, `writing-tools.tsx`, `request-explanation.test.ts`, and `writing-work.test.tsx`. Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` on 427 files, and `bun test`: 3,883 pass, 0 fail across 153 files), `atelier check`, and `git diff --check master...f5f708b24bb118d942f4d25c777ccdd8e07f817c`; all passed.

What could not be checked here:
- Full interactive Chromium sessions of the built app at 320/860/1,400px viewports and 560px split panes (verified in the lead's round 2 report), physical touch devices, Firefox/Safari focus fixup behavior, assistive technology, and live model providers.

## Finding 1: Useful: Section rebuilds that change the request body briefly toggle `edited` and `disabled` before `useLayoutEffect` resets `draft`

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 56bbed68 and verified in 3-yz1o. Rebuilt requests acquire no edit guard. Leave out and Include kept focus with zero disabled attribute changes at all three widths.

In `app/src/generate/context-viewer.tsx` (lines 110–120, 469, 481), `draft` is reset to `draftOf(record.request)` inside `useLayoutEffect(..., [record])` rather than derived for the current `record` during render. When a section action changes the assembled request body (for example, `Leave out People in it`, unlike `Pin The scene` when `The scene` is already included), the first render pass with the new `record` compares the previous record's `draft` against the new `record.request`, making `edited` momentarily `true`. Reproducing that transition on `ContextViewer` confirmed it synchronously sets `disabled=""` on the focused section button and acquires `holdEdits`, then removes `disabled` and releases `holdEdits` inside the layout effect before paint (`setAttr:disabled=`, `hold:1`, `remAttr:disabled`, `release:0`). In Chromium and happy-dom focus stays on the button because focus fixup does not blur synchronously within the same turn, so this does not block merge; storing `{ record, draft }` in state and falling back to `draftOf(record.request)` whenever `state.record !== record` would eliminate the transient `disabled` mutation (safer across Safari/Firefox) and avoid the extra layout-effect hold/release cycle.
