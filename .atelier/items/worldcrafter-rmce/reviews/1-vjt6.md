---
schema: atelier.review
schema_version: 3
round: 1
commit: 652ae66a900b65c0b509fcbd3b1830bbc882bdfb
reviewers:
- thread:delegated-task:command%3Amcp%3A5418a740-28c1-437d-9281-9880311629e2%3Adelegate-task%3A82e5ee27-acfe-4757-8c2b-52335612226b
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-06T19:35:01.415917241Z
---

## Summary

Complexity: high. The change adds subject Talk sheets and routes, a pane-opening command, link interception across the shell, and a positioned selection action.

Value: high. Scene and article Talk actions, scoped ledgers, and opening them beside the source directly serve the mission's backstage workflow.

Risk of merging it: medium. Navigation and selection controls reach normal writing workflows, but failures are visible and the change is reversible.

I read the complete application diff against master at 652ae66a900b65c0b509fcbd3b1830bbc882bdfb, the item and its lead notes, and DESIGN.md's Sheets and Talk requirements. I checked scene and article target selection, topic counts and scope matching, sheet routes, read-only behavior, the beside-pane rule and its narrow-screen fallback, the scoped and open-topic ledgers, and their tests. The sidebar footer belongs to worldcrafter-vv7s according to the lead notes. The existing report explicitly identifies the context-menu entry and selection-focus behavior as not built.

`cd app && bun run check` passed: typecheck, Biome, and 1,931 tests, zero failures. I also ran an isolated DOM regression probe outside the checkout that changes the selected block's reported geometry and fires resize notifications; it exposes Finding 1. I did not run a browser, so real font metrics, paint-only movement, and visual polish were not measured. The tests and code otherwise support the reported behavior; the application test described as exercising the rightmost source actually clicks the scene action in the left pane again, although the pure pane tests do cover the rightmost rule.

The value justifies the scope. Conditional approval is appropriate for the single mechanical positioning fix below.

## Finding 1: Important: Keep Talk about selection below its block when a pane resizes
Recommendation: fix now

`app/src/app/anchored-talk.tsx:208-227` calculates the action's absolute `top` only when `shown`, `last`, `passage`, or `editor` changes. A window resize, sidebar toggle, split, or divider drag can rewrap the selected paragraph and move its bottom while all four dependencies stay unchanged. The action then remains at its previous height, over the prose or below another paragraph, rather than below the selection's last block as DESIGN.md specifies. Opening a passage topic beside a full-width scene is itself a normal trigger for this rewrap while the selection remains.

I reproduced the missing subscription in a DOM probe using the running application: select words with the selected block's bottom at 100px, change that bottom to 260px, and invoke every registered ResizeObserver callback plus a window resize event without changing the selection. `.talk-selection.style.top` remains `100px`; the expected value is `260px`. The existing `InlineGenerate` in `app/src/app/generation-ui.tsx` already measures again through a sheet ResizeObserver, but the new selection action does not.

Required outcome for conditional approval: remeasure the selection action when its sheet resizes, with observer cleanup, following the existing inline action's measurement pattern. Keep its absolute, zero-height anchoring. Add a regression that preserves the selection, changes the block geometry, notifies the resize observer, and asserts that the action's `top` follows the new block bottom. This is a mechanical change whose subscription and cleanup are evident from the diff; the repository's merge check (`cd app && bun install --frozen-lockfile > /dev/null && bun run check`) must pass with that regression included. No second review is needed if this specified outcome is implemented.
