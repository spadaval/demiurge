---
schema: atelier.review
schema_version: 3
round: 2
commit: 36cd395fa969b323b064073499b8992ed2d9b970
reviewers:
- thread:delegated-task:command%3Amcp%3A3bb16c62-8d8d-4a79-88ec-5167bf979368%3Adelegate-task%3A32f80e73-5ae3-4310-8ead-dd8932a15556
model: gemini-4-neon
verdict: approve
created_at: 2026-12-28T15:54:17.684Z
---

## Summary

Round 2 fixes `1-tqva.1` (clicking another beat's Actions menu while a header is open), `1-tqva.2` (clicking another beat's fold arrow), `1-tqva.3` (`pointercancel` leaving the previous header open), and `1-tqva.5` (undoing a beat field overwriting a later outside edit). Every core flow passes on both `3840x2160` and `875x915` with touch, and the remaining edge cases in `after-press.ts` are narrow or pre-existing and can be deferred.

### What was checked and how

- Read the round 2 diff (`git diff 1efccd79 ab02109b`) and full files: `app/src/app/after-press.ts`, `app/src/app/beat-steps.ts`, `app/src/app/beat-steps.test.ts`, `app/src/app/beats.tsx`, `app/src/app/menu.tsx`, `app/src/app/beat-drafting.ts`, `app/src/app/passages-controller.ts`, and `app/scripts/beat-editor-trial.ts`.
- Built the app (`cd app && bun run build`), ran `bun run lint` (0 errors across 890 files), ran `bun test src/app/beat-steps.test.ts src/app/beats.app.test.tsx` (95 pass, 0 fail), ran `bun run check:beats` (PASS at `3840x2160` and `875x915` with touch), and ran `bun run check:undo` (PASS).
- Audited every control in `pressAt` (`app/scripts/beat-editor-trial.ts:832-910`): each asserts the control acted and persisted past 300 ms, and fold/draft/undo/menu/link/Type here/Draft/+ Add a beat/prose/sentence/grip-drag all pass at both sizes, scrolled and unscrolled. Noted two lighter assertions: `"the menu, after a new sentence,"` checks only `!!MENU` (not menu position relative to its button) and `"the prose"` checks only that the caret is in `.prose` (not the exact offset).
- Ran targeted headless Chrome probes against `app/dist/` at both `3840x2160` (mouse) and `875x915` (touch) covering:
  - Opening another beat's `⋯` menu above and below the open header, clean and after an unsaved sentence, then dismissing or picking an action.
  - Opening an open beat's own `⋯` menu and `+` link button, clean and with an unsaved sentence.
  - Single-click count on the fold arrow (`1`), rapid double-click (10 ms apart), clicking a menu then clicking outside or pressing Escape 10 ms later, and typing `"Hello"` or pressing Space 8 ms after clicking `"Type here"`.
  - Exact caret landing in `.prose` (`p-lamps` offset 20 landed at offset 20 on both screens), drag-selecting text in `.prose` while a header is open (exact substring kept), clicking `[data-entry]` names in `.prose`, and clicking Co-author open and hide buttons outside `.page`.
  - Keyboard `Enter` on fold arrow and `Space` on menu button, assistive-technology `.click()` within 300 ms of a pointer click, right-click, middle-click, and `Ctrl+click` on `.beat-link > a`, plain `<a href="#/trash">` links, touch scroll (`pointercancel`) starting on a fold button, 700 ms touch long press, and two-finger touch.
  - Known limit check: editing Beat 4's sentence (`"Slowly."`) and pressing `Draft` on Beat 5 on both `3840x2160` and `875x915` with touch. Confirmed it cannot lose or change any prose: Beat 4's text is preserved untouched with `"The text may not match this now"`, Beat 5 drafts cleanly, and two Ctrl+Z presses cleanly undo Beat 5's draft then Beat 4's reword (no duplicate undo step, because `beatsStep` returns `null` when the second concurrent `updateBeat` makes no further change).
- Ran 5 targeted unit probes directly against `useAfterPress` (`app/src/app/after-press.ts`) testing `press.waiting` never clearing, a second `pointerdown` while the first press is down, a button becoming disabled while held, a rejected `rest` promise, and a hanging `rest` promise.

### What could not be checked

- Real Galaxy Z Fold 7 hardware and Android IME virtual keyboard interaction beyond Chrome touch emulation at `875x915`.
- Live multi-device sync against the deployed Cloudflare Worker.

## Finding 1: Important: Clicking another beat's Actions menu while an earlier header is open immediately closes the menu on a scrolled page
Recommendation: fix now
Was: 1-tqva.1
Response: fixed in ab02109bc5e03f8987a16d763743a49c4cc3f228
Now: fixed

Verified fixed in `check:beats` and targeted headless Chrome probes on both `3840x2160` and `875x915` (touch), scrolled and unscrolled, with Beat 1 open cleanly or with an unsaved sentence: Beat 3's Actions menu opens on the first press, stays open past 300 ms, and sits within 4 px of its button when Beat 1 has no unsaved edit.

## Finding 2: Useful: Holding and synthetically re-dispatching every button and link click causes timing races and drops native modified-link navigation
Recommendation: defer

In `app/src/app/after-press.ts:94-112`, any click on a `button` or `a` while a header closes is prevented (`event.preventDefault()`, `event.stopImmediatePropagation()`), held for two animation frames (about 33 ms), and re-dispatched as an untrusted `new MouseEvent("click", event)`. Only controls that open an anchored popover or menu listening to `scroll` (such as `[aria-haspopup=menu]`) need that two-frame delay; holding every button and link causes three narrow side effects verified in headless Chrome:

- A fast second click within the two-frame hold executes before the held first click (`[{trusted: true, t: 8175}, {trusted: false, t: 8196}]` on `.beat-fold` at `3840x2160`), and pressing `Escape` 10 ms after tapping a menu button on `875x915` runs before the held click so the menu opens after `Escape`.
- Typing within the two-frame hold after clicking `"Type here"` (`.beat-ghost`) drops the keystrokes (`"Hello"` typed 8 ms later left an empty paragraph on both `3840x2160` and `875x915`) because focus remains on the `<button>` until the re-dispatched click runs `typeIn`.
- Calling `event.preventDefault()` on a trusted `Ctrl+click`, `Cmd+click`, or `Shift+click` on `.beat-link > a` and re-dispatching an untrusted `MouseEvent` prevents the browser's default new-tab navigation (TanStack Router `<Link>` ignores modified clicks and browsers ignore untrusted clicks for opening tabs). Plain left-click navigation still works.

## Finding 3: Useful: `press.waiting` is never cleared after a held click dispatches, swallowing follow-up focus changes for the rest of the 300 ms window
Recommendation: defer

In `app/src/app/after-press.ts:61-65` and `104-111`, `click` sets `press.waiting = true` and never resets it to `false`, while `up` keeps `last.current = press` for 300 ms. Any `afterPress(move, rest)` triggered during the remaining ~250 ms after `control.dispatchEvent(...)` (for example, `focusBeat` after `+ Add a beat`, or pressing `Tab` or `Escape` right after clicking another beat's button) pushes its `move` into `press.moves` and calls `end(press)`, which returns early on `if (press.waiting) return`. Verified in a unit probe: `movesRan` stayed `0` for a `move` queued after the held click dispatched. Clearing `press.waiting = false` (or clearing `last.current`) before dispatching the click would prevent this.

## Finding 4: Useful: A second `pointerdown` orphans the first press, and a rejected or hanging `rest` promise drops a held menu click
Recommendation: defer

- In `app/src/app/after-press.ts:68-76`, `down` replaces `last.current` without checking `event.isPrimary` or settling an earlier pending press. In a unit probe where a second `pointerdown` arrives while the first press is still down, the first press's `moves` and `rest` never run (`p1Moved: false, p1Saved: false`). On touch (`875x915`), Chrome multitouch does not blur the focused textarea so no edit is lost; on desktop (`3840x2160`), pressing a second mouse button while holding the first drops that press's close/save until a later blur triggers `saveEdit`.
- In `app/src/app/after-press.ts:106-111`, `await finish(press)` has no error handling or timeout. Normal storage errors in `saveEdit`/`saveNew` return `neverthrow` `Result` values and resolve cleanly, so the menu still opens; however, an unexpected rejection causes an unhandled rejection that skips `control.dispatchEvent(...)`, and a wedged save holds that single menu press indefinitely (subsequent presses still work because `pointerdown` replaces `last.current`).

## Finding 5: Useful: Menu positioning and own-menu dismissal can still shift when `matchText` runs after a dirty beat saves
Recommendation: defer

- Editing a beat's sentence and immediately pressing that same beat's own `⋯` menu on a scrolled page (`scrollTop: 200`) closes the menu right away on both `3840x2160` and `875x915` (`menuOpen: false`, `scrollTop` shifts `200 -> 168`). Because `<Menu>` renders in a portal and focuses its first item, `onBlur` fires after the menu opens, triggering `saveEdit()` and `matchText()`, which hides `"Draft 2 unwritten beats"` (32 px) and fires a `scroll` event on `.page`. This is pre-existing on `master` (not caused by this change), as is a beat staying `data-on` when its menu is dismissed by clicking outside.
- Pressing another beat's `⋯` menu after editing Beat 1 on a scrolled page with auto-matching enabled (`?demo&agent`) keeps the menu open and usable (`menuOpen: true`), but `matchText` changes layout after `saveEdit` resolves, leaving the menu overlapping Beat 3's button by 18 px on `3840x2160` and floating 70 px above it on `875x915`.
