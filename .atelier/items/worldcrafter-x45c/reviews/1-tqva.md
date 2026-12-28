---
schema: atelier.review
schema_version: 3
round: 1
commit: 89f643815276b45265065f10f6bc6f1498242f86
reviewers:
- thread:delegated-task:command%3Amcp%3Afb327536-55f0-4ccb-ad5e-d913538d1930%3Adelegate-task%3Af9653c9c-00d8-4798-afca-3307b7808e27
model: gemini-4-neon
verdict: changes
created_at: 2026-12-28T15:16:04.684Z
---

## Summary

- **Complexity:** medium, because it adds delta-based beat undo steps (`beat-steps.ts`), wires every writer beat command in `passages-controller.ts` onto the Slate undo stack with document-level Ctrl+Z handling, expands `afterPress` focus deferral to beat controls, and reworks the link picker's default list and kind filters.
- **Value:** high, because it stops Ctrl+Z from deleting prose after a beat change and fixes the link picker, active-beat highlight, word-count alignment, and unwritten-beats action discovered in the first-time writer trial.
- **Risk of merging it:** medium, because the beat undo stack itself held up under every test, but deferring header close in `afterPress` broke opening another beat's Actions menu on scrolled pages.

### What was checked and how

- Read the full diff (`origin/master..HEAD`, 17 files) and inspected `app/src/app/beat-steps.ts`, `app/src/editor/passage-plugin.ts`, `app/src/app/passages-controller.ts`, `app/src/app/beats.tsx`, `app/src/app/beat-links.tsx`, `app/src/app/beats.css`, `app/src/app/beat-drafting.ts`, `app/src/app/beat-suggestions.ts`, `app/src/app/beat-telling.tsx`, `app/src/app/menu.tsx`, `app/src/app/scratchpad.tsx`, `app/src/editor/input-selection-plugin.ts`, `app/src/story/beats-migration.ts`, and `app/src/story/store.ts`.
- Ran `cd app && bun run build` (passed) and `bun test src/app/beat-steps.test.ts src/app/beats.app.test.tsx` (93 pass, 0 fail).
- Ran `bun run check:beats` (PASS at `3840x2160` and `875x915` with touch) and `bun run check:undo` (PASS).
- Ran `bun run check:arrows` 10 times sequentially on this build: 10 pass, 0 fail. Audited `ScratchpadPage` (`app/src/app/scratchpad.tsx`), `PassagePlugin` (`app/src/editor/passage-plugin.ts`), and `InputSelectionPlugin` (`app/src/editor/input-selection-plugin.ts`): nothing touched by `worldcrafter-x45c` runs on the Scratchpad (`ScratchpadPage` never mounts `<Beats>`, never creates a `PassagesController`, keeps `PassagePlugin` hooks `null`, and `<Beats>` removes its document listeners on unmount). The implementer's 1-in-14 Scratchpad `Shift+End Left, two frames apart` failure is a pre-existing timing race between `arrow-caret.ts` and Slate's selection sync under CPU load, not caused by this change.
- Ran 9 targeted unit probes against the live app and storage covering: all 11 linkable kinds listed without search (facts first); Shows (`depicts`) and Tests (`pressures`) add/remove undo/redo and reload agreement; unmarking an existing flashback with undo/redo and reload; `"Put it back"` on a beat updated from prose (`beat-told`) with Ctrl+Z and Redo (confirmed it keeps the prose intact and toggles only the beat sentence); other records holding a `BeatRef` to a removed and Ctrl+Z-restored beat; an outside write rewording the same beat before Ctrl+Z; switching scenes so steps do not leak across documents; an 8-step mixed prose and beat chain undone and redone end to end; and Ctrl+Z while focus is inside `.beat-picker`.
- Ran targeted headless Chrome probes against `app/dist/` on both `3840x2160` (mouse) and `875x915` (touch) covering: clicking a later beat's Actions (`⋯`) menu while an earlier beat's header is open (scrolled and unscrolled); clicking an open beat's own Actions menu and an earlier beat's Actions menu; clicking `"Type here"` (`.beat-ghost`), `Draft`, `Keep hidden`, and `.beat-fold` while an earlier header is open; dragging a grip from an open header; touch scrolling and 700ms long press on touch; pressing on one beat and releasing on empty space; keyboard focus and activation; `pointercancel` after blur; and Ctrl+Z / Ctrl+Shift+Z from inside prose (`[contenteditable="true"]`) after adding a link.
- Visually inspected `beat-picker-all.png`, `beats-two-drafts.png`, and `beat-start.png` on both `4k` (`3840x2160`) and `fold` (`875x915`) in `/home/supadava/beat-x45c/shots/`. Confirmed the picker lists facts first with every kind filter button and no explanatory text, only one beat looks active, word counts align in one column beside two-draft beats, and `"Draft 2 unwritten beats"` sits as a bold amber action over the Draft column.

### What could not be checked

- Real Galaxy Z Fold 7 hardware and Android IME virtual keyboard interaction beyond Chrome's touch emulation at `875x915`.
- Live multi-device sync against the deployed Cloudflare Worker.

## Finding 1: Important: Clicking another beat's Actions menu while an earlier header is open immediately closes the menu on a scrolled page

Recommendation: fix now

With an earlier beat's header open, pressing a later beat's `"Actions for <beat>"` (`⋯`) button opens the menu and immediately closes it whenever `.page` is scrolled, so the writer cannot open Remove, Move, or Flashback without pressing twice. When `.page` is at `scrollTop === 0`, the menu stays open but is stranded 66 px below its button after the earlier header collapses.

Reproduced in headless Chrome against `app/dist/` on both target screens:
- On `875x915` (touch), in the unmodified seeded scene scrolled to `scrollTop: 80` (`scrollHeight: 1519`, `clientHeight: 754`): Beat 1 (`"The bells ring."`) is open; tapping Beat 2's `"Actions for The tide turns."` leaves `[role="menu"]` closed (`open: false`) and `scrollTop` changed to `0`.
- On `3840x2160` (mouse), in a scrollable scene at `scrollTop: 120`: Beat 1 is open; clicking Beat 2's `"Actions for The tide turns."` leaves `[role="menu"]` closed (`open: false`) and `scrollTop` changed to `58`.
- On `3840x2160` at `scrollTop: 0`: Beat 1 is open; clicking Beat 2's `"Actions for The tide turns."` opens the menu at `top: 588` (below the button's pre-collapse `top: 552`), then Beat 1 closes and the button jumps to `top: 490`, leaving a `66px` gap between the button and its menu.

Cause: `afterPress` (`app/src/app/beats.tsx:932-947`) defers closing the earlier header (`flushSync(change)`) and adjusting `page.scrollTop` into `setTimeout(..., 0)` after `pointerup`. Because `click` fires synchronously right after `pointerup` and before `setTimeout`, `MenuButton`'s `onClick` runs first (`app/src/app/menu.tsx:100`), measures the button before Beat 1 collapses, and mounts `<Menu>`, which registers `document.addEventListener("scroll", scrolled, true)` (`app/src/app/menu.tsx:213-216`). Next tick, `afterPress`'s `setTimeout` collapses Beat 1 and updates `page.scrollTop`, firing a `scroll` event on `.page` that `Menu`'s `scrolled` listener treats as user scroll and closes the menu.

Flush the header close and scroll compensation before `click` opens the menu (or run it synchronously on `pointerup` rather than `setTimeout`, or handle menu buttons cleanly so the button is settled before `openUnder` measures it and no post-open `scroll` closes it).

## Finding 2: Useful: Clicking another beat's fold arrow while an earlier header is open still misses the button

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in the item's round 2: another beat's fold arrow works while a header is open (after-press.ts).

`beats.tsx:911` excludes `.beat-lead` (`!target.closest(".beat-lead")`) from `afterPress`, so pressing Beat 2's fold arrow (`.beat-fold`) while Beat 1's header is open sets `press.line = null` and collapses Beat 1 immediately on `pointerdown`. Unlike `.beat-grip`, `.beat-fold` does not call `preventDefault()` on `pointerdown`, so Beat 2 jumps up (`62px` on 4K, `91px` on Fold) before `pointerup` and the click misses (`bFolded: false` in headless Chrome on both `3840x2160` and `875x915`). Marked deferred because this was already true on `origin/master` before this change, though excluding only `.beat-grip` instead of `.beat-lead` would fix it alongside Finding 1.

## Finding 3: Useful: `afterPress` does not settle on `pointercancel`, leaving the old header stuck open and leaking a `pointerup` listener

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in the item's round 2: afterPress settles on pointercancel, with a test.

In `app/src/app/beats.tsx:944-946`, when `press.down` is true, `afterPress` attaches `document.addEventListener("pointerup", ended, { once: true })` and does not listen for `pointercancel`. If a press blurs the open header and ends with `pointercancel` (for example, an interrupted pointer or HTML5 drag-start), the previous beat stays open (`data-on`) with unsaved edits uncommitted while `document.activeElement` is already in another beat, and the orphaned `pointerup` listener fires on the next unrelated click. Ordinary touch scrolling and 700ms long presses worked in Chrome because touch does not blur on `touchStart`, so this is rarer and can be deferred (or cleaned up with Finding 1).

## Finding 4: Useful: Removing a beat and bringing it back with Ctrl+Z does not restore references to that beat from other records

Recommendation: defer

Confirmed the open limit from the Report in a unit probe: when another record holds a `BeatRef` (`{ kind: "beat", sceneId, id }`), such as `Fact.about`, `OpenQuestion.about`, `DeliberateGap.ref`, or `Knowledge.what`, removing the beat in the editor runs `withoutRefs` (`app/src/story/store.ts:1892`), which strips those references and deletes `Knowledge` records whose `what` is that beat. Pressing Ctrl+Z restores the beat, its own links, and its paragraph anchors, but `fact.about` stays `[]` and deleted `Knowledge` does not return (only History's Undo holds the pre-delete snapshot). Deferred because the UI link picker cannot create links to beats (only the co-author or CLI can).

## Finding 5: Useful: Undoing a beat's scalar field overwrites a later external edit to that same field

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in the item's round 2: undoing a beat's field leaves a later outside edit alone.

In `app/src/app/beat-steps.ts:88-98`, `beatsStep.replay` preserves external edits to anchors (checking `(anchors[id] ?? null) === (from.anchors[id] ?? null)`), merges external additions to link arrays via `mergeLinks`, and refuses to resurrect a beat deleted externally. For scalar fields (`name`, `summary`, `purpose`, `learns`, `holdsBack`, `outdated`, `flashback`), however, it writes `target[field]` unconditionally. In a unit probe where the writer reworded a beat (`"She waits"` -> `"Writer reworded"`) and an outside write then changed the same beat to `"Co-author reworded"`, pressing Ctrl+Z overwrote `"Co-author reworded"` with `"She waits"` and Redo restored `"Writer reworded"`. It does not corrupt beats or act on the wrong beat or scene, and History still has the co-author's edit, so this is deferred.
