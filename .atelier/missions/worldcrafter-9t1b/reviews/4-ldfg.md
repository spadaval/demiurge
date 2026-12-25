---
schema: atelier.review
schema_version: 3
round: 4
commit: 9b3d7d67423c8978573922775d5fe6f2df3d0798
reviewers:
- thread:delegated-task:command%3Amcp%3Ae234c6d0-274d-4ef5-9b3d-7029e59230c3%3Adelegate-task%3Abffd0c95-fb69-40ed-b5b3-9c55c67aefb5
model: null
verdict: approve
created_at: 2026-12-25T05:31:44.259Z
---

## Summary

- **Complexity:** medium. The amendment writes `worldcrafter-f31n`'s 16-item Ready-for-review checklist, adds `sidebar-mock.png` as the UI direction, settles the Galaxy Z Fold 7 inner display dimensions in decision 6, and removes the pre-start Fold-size human gate from mission Authority.
- **Value:** high. It unblocks `worldcrafter-f31n` once `worldcrafter-9gxz` merges, grounds the Fold layout in an actual measurement from Sumeet's phone rather than conflicting public specs, and gives the sidebar implementer concrete, testable acceptance criteria across following/pinned, Scratchpad disclosure, live tool/script progress, undo after later edits, both target screens, performance, accessibility, and documentation.
- **Risk of merging it:** low. This merges a plan amendment, not code. Removing the pre-start Fold-size ask from Authority is justified because that gate only existed to resolve disagreeing public viewport numbers; `875×971` at DPR `2.25` matches the Fold 7's `1968×2184` inner panel (`1968 / 2.25 = 874.67`, `2184 / 2.25 = 970.67`), and the mission's post-sidebar human stop in Scope step 3 and Authority stays intact so Sumeet tries the real sidebar on both screens before `worldcrafter-qltf` or `worldcrafter-kdz0` starts.

The verdict is `approve`. The Authority change, decision 6, `sidebar-mock.png` scoping, and `worldcrafter-f31n`'s Ready-for-review checklist are sound and consistent with the agreed mission plan, `worldcrafter-9gxz`'s `about`/`topicsOn` contract, and the live codebase. Two non-blocking `Useful` findings are recorded below to keep edge cases clear during `worldcrafter-f31n` implementation and review.

What I checked on `backlog/sidebar-list` (`ac6a958a..9b3d7d67`):

- All five files changed in `9b3d7d67`: `.atelier/missions/worldcrafter-9t1b/mission.md`, `decisions.md`, `notes.md`, `sidebar-mock.png`, and `.atelier/items/worldcrafter-f31n/item.md`, plus `architecture.md`, prior plan reviews (`1-4ute.md`, `1-tdi4.md`, `2-jrqt.md`, `3-z0ie.md`), and sibling items (`worldcrafter-2tw1`, `worldcrafter-9gxz`, `worldcrafter-qltf`, `worldcrafter-kdz0`, `worldcrafter-swgq`).
- `worldcrafter-9gxz`'s `in_review` branch (`app/src/talk/records.ts`, `scope.ts`, `talk.ts`, `turn-context.ts`, `app/src/agent/scope.ts`, `records.ts`, `conversation.ts`, `app/src/storage/discussion-version.ts`) to verify that `about`, `topicsOn`, switching between following and pinned, and Scratchpad-scoped messages compose with `worldcrafter-f31n` without changing storage or breaking mixed-build sync.
- Live codebase on `master`: `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/talk-pages.md`, `app/index.html`, `app/src/app/router.tsx`, `shell.tsx`, `rail.tsx`, `anchored-talk.tsx`, `topics.tsx`, `talk.ts`, `run-change.tsx`, `scratchpad.tsx`, `scratchpad-discussion.tsx`, `object-menus.tsx`, `agent-mark-view.tsx`, `document-tools.tsx`, `styles.css`, `shell.css`, `document.css`, `slip.css`, `app/src/agent/runner.ts`, `co-author-tools.ts`, `script.ts`, `script-host.ts`, `app/src/undo/describe.ts`, `app/scripts/shots.ts`, `chrome.ts`, `undo-trial.ts`, `sync-app-trial.ts`, and `sync-builds-trial.ts`.

What I could not check: the external 2026 project record where `875×971` at `2.25` was read from Sumeet's phone (verified arithmetically against the Fold 7 hardware panel, and directly checked by Sumeet at the post-`worldcrafter-f31n` stop).

## Finding 1: Useful: Clarify Following behavior on the Scratchpad and on pages without a `TopicScope`

Recommendation: defer

Two small edge cases in `worldcrafter-f31n`'s Following contract are worth keeping aligned during implementation so the implementer and reviewer do not read them differently:

1. **Scratchpad copy vs. auto-following.** `sidebar-mock.png` includes the Scratchpad subtitle `"Private. The assistant reads it only when you attach it."` (echoing today's opt-in `Discuss selection` / `Discuss whole page` in `app/src/app/scratchpad-discussion.tsx`), while `worldcrafter-f31n` Ready for review bullets 2 and 4 ("The message box names the open page, and the next message is about it… The writer can take the page off… A test follows the writer onto the Scratchpad and off again, and looks at both requests") describe following onto the Scratchpad automatically showing the `Scratchpad ×` pill so the writer can detach it (and note that `scratchpadScopeProblem` in `app/src/agent/scope.ts` refuses an empty/whitespace-only Scratchpad excerpt, so Following on an empty Scratchpad cannot attach a `scratchpad` scope). Keep the Scratchpad's visible subtitle consistent with the chosen Following rule, and handle an empty Scratchpad cleanly.
2. **Pages with no `TopicScope`.** `worldcrafter-f31n` states it does not change `worldcrafter-9gxz`'s `about` shape (`world`, `scene`, `passage`, `chapter`, `record`, `scratchpad`). Pages outside those kinds (Home, books, folders, loose drafts, story trees, planning views, Trash, and History — matching `useTalkTarget` in `app/src/app/anchored-talk.tsx`) cannot send a page-specific `about` without breaking mixed-build sync, so Following on those pages has to treat the message as about the world.

## Finding 2: Useful: Include Fold landscape and keyboard-open states in the design-review pictures

Recommendation: defer

`worldcrafter-f31n` Ready for review bullet 10 requires the layout to hold up on the Fold in portrait (minus browser bars), turned on its side (`971×875` minus browser bars), and with the on-screen keyboard open, while bullet 11 specifies only "both sizes" (`4K` and Fold) for `bun run shots` by default. Two small seams to account for when building `worldcrafter-f31n`:

1. Make sure the pictures handed to the bullet 12 design reviewer include Fold landscape and a keyboard-height viewport (either as targeted sidebar shots in `bun run shots` or alongside them) so those bullet 10 requirements are visually checked rather than left unpictured.
2. Note two platform details in the current app: `app/index.html` currently uses `<meta name="viewport" content="width=device-width, initial-scale=1.0" />` without `interactive-widget=resizes-content` (on Android Chrome, the default visual-viewport keyboard resize does not shrink `100dvh` unless handled via `interactive-widget` or `visualViewport`), and `app/scripts/shots.ts` passes `mobile: false` to `Emulation.setDeviceMetricsOverride`, so verify that `(pointer: coarse)` and the 44px touch targets actually activate in the Fold shots.
