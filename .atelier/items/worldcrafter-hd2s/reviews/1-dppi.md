---
schema: atelier.review
schema_version: 3
round: 1
commit: 7f27c0e04e587579e420d41497c069db912e3f68
reviewers:
- thread:delegated-task:command%3Amcp%3Ab3a7f092-0398-4b05-974c-b3e78c34cbd0%3Adelegate-task%3A11a1d1d7-2289-4c14-a55d-2af256dcdefa
model: grok-4.6
verdict: approve
created_at: 2026-12-24T08:13:41.216Z
---

## Summary

- **Complexity:** medium. One layout contract, several owners: the caret row, the selection toolbar, the AI foot (and the beat-adjacent override), story-tree page tools, and discussion Request/Stop.
- **Value:** high. This is the writing UI. Sumeet asked for actions under the passage.
- **Risk of merging it:** medium. It reaches every scene, tree page and discussion. Failures show. A revert undoes it.

The value is worth the rest. No `Shrink:` or `Reject:` finding.

Reviewed `master...7f27c0e04e587579e420d41497c069db912e3f68` (17 files, +417/−315) against the item, `DESIGN.md`, and the Done-when lines. Did not change product source.

Reproduced each line that could fail, against `app/dist/` in headless Chrome:

- Caret row under the paragraph; after the next speaker’s cue when that cue shares the gap (demo “Kesh”, then the row). Hidden while the caret is in beat AI at ≥1080px; Ctrl/⌘+Enter still generates. Official `scene-caret` still shot passed at 1440 and 390.
- Selection toolbar under the last line of the selection, from that line’s start. Goes above when there is no room below the page (bar above the last rect, 7px of pane left). Official `scene-selection` still shot passed.
- AI foot under the words, Accept then Regenerate then Request. Accept leaves the words where they are (dy = 0). Beat-adjacent AI: foot `visibility: hidden` at rest, visible on pointer and at the caret, in the gap under the words. Plate foot (`Text` view) is `position: sticky` and stays in the pane on a long segment. New `scene-ai-caret` still shot passed.
- Story-tree tools under the text. On an 80-repeat page they stick to the pane bottom at open and mid-scroll (1400 and 320) and sit under the last line at the end. An idea’s tools are Delete and ⋯ only; “Or type this page yourself…” is on the page. Next version keeps focus on the control. Official `tree` / `tree-edit` / `tree-idea` shots passed.
- Discussion Request/Stop sit after the turn body (`turn-action`). Unit tests cover Request. The Ninefold demo stores `requestId: null`, so the demo discussion has no Request to measure.
- No sideways scroll at 1440 or 390 (html and pane 0px). `bun scripts/shots.ts` `--only scene-caret,scene-selection,scene-ai-caret,scene-ai,scene-generate,tree,tree-edit,tree-idea,discussion` passed at 1440×900 and 390×844, including every `still` shot in that set.
- `DESIGN.md` states “Actions stand where the thing ends.”

Ran `cd app && bun test src/generate/ui.test.tsx src/app/topics.styles.test.ts src/app/story-trees.app.test.tsx src/app/topics.app.test.tsx src/app/anchored-talk.app.test.tsx` (149 pass), `bun run build`, then `check:story-trees`, `check:regenerate`, `check:undo`, `check:first-prose`, `check:history` (all PASS).

Could not check Safari, a physical phone, or Request/Stop geometry on a live turn (demo has no `requestId`; Stop needs a running model). Did not rerun the full `bun run check` suite.

## Finding 1: Useful: Story-tree trial still checks the hidden `.tree-toolbar` for staying in view
Recommendation: defer
Dropped by 905adc02-8d96-421b-845f-771f42259f38: Fixed in worldcrafter-xbn5: check:story-trees now checks .tree-piece-tools on wide pages.

`app/scripts/story-tree-trial.ts` still documents “the toolbar stays in view on a long page” and `LAID_OUT` still does `document.querySelector(".tree-toolbar")` then `bar.top < 0 || bar.bottom > innerHeight`. This change hides `.tree-toolbar` on a wide pane (`display: none` except `@container pane (max-width: 759px)`) and puts page tools on `.tree-piece-tools` with `position: sticky; bottom: -96px`. At 1400px the old node is 0×0, so the in-view check cannot fail. The SMALL seed is also shorter than the pane at 1400, so even a corrected selector would not scroll.

The Done-when line holds: a long page keeps `.tree-piece-tools` in the pane (measured at 1400 and 320), and `bun run check:story-trees` passes. Point `LAID_OUT` at `.tree-piece-tools` and use a page that actually runs off, so a later sticky regression cannot hide behind a vacuous check.
