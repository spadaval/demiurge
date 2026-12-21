---
schema: atelier.review
schema_version: 3
round: 3
commit: 3bf7088226fdd0ab677d58ba24ec0032da562b8d
reviewers:
- thread:delegated-task:command%3Amcp%3A5152050a-6271-44ef-a788-46b9bd007bf7%3Adelegate-task%3A2db56c6b-be0a-48f4-ba38-3753eac8f0ac
model: null
verdict: approve
created_at: 2026-12-21T17:38:40.611Z
---

## Summary

Reviewed `master...3bf7088226fdd0ab677d58ba24ec0032da562b8d` (round 3), focusing on `716e2c69` against review `2-vkuq`, mission `worldcrafter-b62u` (`.atelier/missions/worldcrafter-b62u/decisions.md` §4), and item `worldcrafter-bp3y`.

Checked:
- History and navigation changes in `app/src/app/scene-check.tsx`, `app/src/app/shell.tsx`, `app/src/app/scene-check.app.test.tsx`, `DESIGN.md`, and `PRODUCT.md`. Verified that unmodified mouse and keyboard activation of `SceneCheckLink` focuses the originating pane and lets TanStack Router's `<Link>` push `/world?at=scene:<id>` so Back returns to `/doc/<id>` and Forward reopens the scene record in writers, readers, split-pane mirrors, and unfocused live panes, while Ctrl/Meta-click still opens beside via `Panes.onClickCapture` and clicking `.mirror-prose` still transfers the single live editor.
- Event-end classification in `app/src/story/scene-check.ts` and `app/src/story/scene-check.test.ts` (resolving deferred finding `2-vkuq.3`). Verified that both `happened`/`uncertainEvents` and viewpoint fallback (`prior`) share `completion`, cleanly separating an unknown end (`wreck during storm` -> `uncertainEvents` and `"Opening knowledge uncertain"`), a half-open interval excluding opening (`[0, 2)` vs `[2, 2]` -> `happened` and `"Held..."`), and a known overlap (`discovery during storm` -> neither `happened` nor `uncertainEvents`, and `"No holding established at opening"`).
- Ran targeted `bun` probes covering 2-pane unfocused live panes beside World and beside the same scene record, 2-pane mirror transient-mount/annotation-write checks (0 annotation loads/saves), 3-pane mirror interactions with a third focused pane, uncertain straddling windows `[1, 4)` vs `[2, 2]`, exact simultaneous instants `[2, 2]` vs `[2, 2]`, derived frame bounds, pausing (`rate: 0`) frames, and contradictory cycles on the opening event.
- Rechecked earlier timing, single-compile/single-sort, colon-ID, Trash/restore, read-only, zero-session, zero-write, zero-model-call, and four-button toolbar protections.
- Ran `atelier check` (clean), `bun test src/story/ src/app/inspector.test.tsx src/app/scene-check.app.test.tsx src/app/panes.app.test.tsx` (685/685 passed across 27 files), `bun run lint` (Biome clean across 431 files), and `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` (clean).

Could not check:
- The remaining test suites outside the 27 files above (relied on the lead's full `bun run check` report of 3,921 tests alongside the 685 tests, Biome, and TypeScript run here).
- Live Chromium browser trials at 320, 860, and 1,400 pixels, Safari, or physical phones (relied on the lead's local Chromium trial report).

## Finding 1: Useful: Unmodified mirror link click in a 3-pane layout with a third pane focused uses that third pane's URL

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 77e6ed9a and verified in review 4-j09e. Six three-pane Chromium trials now return to the originating prose with Back and reopen the scene with Forward.

In a 3-pane layout where two panes show the same scene prose (`p1` live, `p2` mirror) and a third pane (`p3`) is focused on another sheet, `Pane`'s `focus` capture handler (`app/src/app/shell.tsx:729-739`) defers `focusPane(p2)` until activation on `.document-mirror a[href]`, so the browser URL stays on `p3`'s route until `click`. On an unmodified click of `.document-mirror .scene-check-link` in `p2`, `SceneCheckLink` (`app/src/app/scene-check.tsx:33-45`) calls `workspace.commands.focusPane(p2)` and relies on `<Link>` pushing `/world?at=scene:<id>` for `useUrlSync` (`app/src/app/shell.tsx:286-311`) to open the tab.

Reproduced in mounted `happy-dom` probes:
1. When `p3` is already focused on `/world?at=scene:written`, `<Link>` navigates to the already-current URL so `urlTab` does not change; `useUrlSync` sees `stateTab` change to `"prose"` from `focusPane(p2)` and replaces the URL with `/doc/prose`, leaving `p2` on the prose instead of opening the scene record.
2. When `p3` is focused on another route (such as `/world?at=`), `<Link>` pushes `/world?at=scene:written` on top of `p3`'s route rather than `/doc/prose`, so Back opens `p3`'s route in `p2` instead of returning to `/doc/prose`.

Single-pane, merged narrow-pane, 2-pane split mirror (where both panes hold `/doc/prose`), and 2-pane unfocused live document layouts are unaffected. Safe to defer given the niche 3-pane duplicate-prose precondition.
