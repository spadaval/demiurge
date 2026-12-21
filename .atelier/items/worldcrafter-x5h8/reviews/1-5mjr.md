---
schema: atelier.review
schema_version: 3
round: 1
commit: a94239b3a0752b7f03d208b9a349bc447e6bb481
reviewers:
- thread:delegated-task:command%3Amcp%3A013adb32-9388-497d-a467-79785b285aeb%3Adelegate-task%3A7bdc5aa5-1da5-436c-92d9-3582f7c50b6f
model: null
verdict: changes
created_at: 2026-12-21T01:48:34.038Z
---

## Summary

Reviewed the full diff (`master...a94239b3a0752b7f03d208b9a349bc447e6bb481`, 20 files) against the Goal, Scope, and all four Done when lines. Read the changed storage, container placement, trash, workspace tab/session, scene creation, title focus, shell/drawer, history guard, styling, docs (`PRODUCT.md`, `DESIGN.md`), and test files in context. Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check`, and 2,540 tests across 131 files all passed). Reproduced the double-activation departure bug and unavailable-scene reopen state directly against `createSceneCreation` in Bun with happy-dom. Could not test on a physical iOS/Android device or live sync/service worker deployment.

- **Complexity:** medium — adds a shared scene-creation state machine (`scene-creation.ts`) coordinated across atomic storage placement, tab/session preloading, one-shot title focus, and five UI entry points.
- **Value:** high — delivers the core mission flow of starting a scene directly in the chosen book or chapter and typing its title immediately without a planning form.
- **Risk of merging it:** medium — changes shared scene creation, `addSceneWithDocument`, and `canonicalMoveIndex`; failures surface visibly and remain reversible, with no schema change.

The value is worth the cost and stays within scope (reusing the existing scene/document batch and planned-scene reservations without a new schema). Container placement math, `canonicalMoveIndex` empty-container boundary handling with hidden neighbors, atomic writes, reader mode, split-pane title draft sharing, and reload/version-switch guards are solid. Two real UX bugs in double activation and phone-drawer error recovery need fixing before merge.

## Finding 1: Important: Double-activating the icon or tapping on non-focusing browsers falsely triggers departure

Recommendation: fix now

In `app/src/app/scene-creation.ts` (lines 78–83), same-page departure detection snapshots `const opener = globalThis.document.activeElement` and marks `departed = true` on any `pointerdown` or `focusin` where `event.target !== opener`:

- World home (`world-home-page.tsx:105`), Manuscript rail (`rail.tsx:287`), and Scene order (`inspector.tsx:611`) all render an `<svg>` icon inside the `New scene` button without `pointer-events: none`. When a writer double-clicks on the icon while creation is pending, the second `pointerdown` targets `<svg>` (or a child `<path>`), so `event.target !== opener` evaluates to `true` and sets `departed = true`.
- In browsers that do not move `document.activeElement` to a `<button>` on mouse click or touch tap (Safari/iOS WebKit, Firefox on macOS), `opener` is `document.body` (or a prior field) rather than the clicked button, so a second click or tap anywhere on `New scene` also satisfies `event.target !== opener` and sets `departed = true`.

Reproduced both cases directly against `createSceneCreation` with a held save batch: the two calls coalesced into one save (`sameOp: true`), but `departed` flipped to `true`, leaving `activeTab` on `"sheet:overview"`, `titleFocus` at `null`, and surfacing the `"Your scene is saved."` notice instead of opening the new scene with its title selected. Existing tests missed this because synthetic `trigger.click()` does not fire `pointerdown` and desktop Chromium clicks on button text focus the button itself.

Fix by tracking the activating button (e.g. passing `event.currentTarget` from the click handler or checking `opener instanceof Element && event.target instanceof Node && opener.contains(event.target)` against the actual trigger element, not `document.body`).

## Finding 2: Important: Phone drawer hides rail New scene errors and Open saved scene recovery

Recommendation: fix now

At narrow/phone widths (`<= 1180px`, including the 320px and 860px widths required by Done when line 4), `.rail` renders as a `position: fixed; z-index: 10; width: min(280px, 86vw)` overlay drawer with `.drawer-shade` covering the rest of the viewport (`styles.css:4530-4547`, `shell.tsx:194-201`), and `Shell` only closes the drawer when `href` changes (`shell.tsx:134`).

When a writer taps `New scene` from the Manuscript drawer (`rail.tsx:280-289`) and either:
- the write fails (`onError` sets `Shell`'s `message` rendered in `<Pane>` at `shell.tsx:791`), or
- the write commits and the subsequent read fails (`<SceneCreationProblem />` rendered only in `<Pane>` at `shell.tsx:790`),

no navigation occurs, so the drawer remains open covering the entire pane. Unlike Wiki article creation (which renders `<ArticleCreationProblem />` inside the rail at `wiki-tree.tsx:439`), neither the error alert nor `"Your scene is saved. Open saved scene / Dismiss"` is visible or reachable inside the drawer until the user guesses to dismiss the drawer.

Render scene-creation errors and recovery inside the rail (matching `wiki-tree.tsx`) or dismiss the drawer when a creation error/recovery notice appears.

## Finding 3: Useful: SceneCreationProblem hides unavailable-scene errors, unmounts during pending retry, and World home / Scene order keep stale write errors

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in ec9709e and verified in 2-r2u2. A shared notice reports missing owners, keeps retry focus and clears earlier write errors. The manuscript and container page tests cover all three cases.

Three smaller recovery edge cases in `scene-create.tsx`, `world-home-page.tsx`, and `inspector.tsx`:

1. `SceneCreationProblem` (`scene-create.tsx:6`) returns `null` whenever `!state.saved || state.pending`. When `reopenScene()` finds the saved scene is gone (`scene-creation.ts:152-156`), it sets `{ pending: false, problem: "The saved scene is unavailable.", saved: null }`, and `SceneCreationProblem` ignores the returned `Result`, so the banner silently vanishes without displaying the message (reproduced directly: `reopenResult: not_found`, `creationState.saved: null`, `creationState.problem: "The saved scene is unavailable."`). Likewise, if a writer navigates away from World home, Scene order, or a container page before a slow write fails, the unmounted page's local error state is lost while `creation.problem` is never rendered.
2. Returning `null` while `state.pending` unmounts the `"Open saved scene"` button during a retry; if the retry fails again, keyboard focus drops to `document.body` rather than staying on the trigger with `aria-disabled` (as `DESIGN.md` specifies for pending creation triggers).
3. Unlike `container-page.tsx:183` (`setCreationProblem(null)`), `world-home-page.tsx:103` and `inspector.tsx:607` do not clear their local error state on retry, so a failed write followed by a post-commit read failure or departure leaves the old write alert on screen alongside `SceneCreationProblem`.
