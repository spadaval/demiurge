---
schema: atelier.review
schema_version: 3
round: 2
commit: d770dcae172bcd76d257e1444fbf02176a0e5584
reviewers:
- thread:delegated-task:command%3Amcp%3Ae2cadc92-acbe-49de-8a6f-4eeec8d22dcf%3Adelegate-task%3Aae7256c0-c8e5-4ff0-b5b2-55a05b89b90c
model: null
verdict: approve
created_at: 2026-12-20T01:29:07.401Z
---

## Summary

Reviewed the round 2 changes (`f37d2346dddafd7ab48de20f1a3c54bbfd8116cf..d770dcae172bcd76d257e1444fbf02176a0e5584`, centered on `0036d762f5c33e41ade03157578993e7ee3f0e36`) and spot-checked the full diff `master...d770dcae172bcd76d257e1444fbf02176a0e5584` across `app/src/app/model-settings.tsx`, `app/src/app/settings.tsx`, `app/src/app/styles.css`, `app/src/generate/providers.ts`, `DESIGN.md`, `README.md`, and the updated tests.

Checks run:
- `cd app && bun run check`: passed TypeScript (`tsc --noEmit`), Biome (`326 files`), and `2,160` tests across `113` files.
- `cd app && bun run build`: passed production build (`app/dist/`).
- Headless Chrome (Playwright against the built `app/dist/` bundle):
  - Verified both round 1 stale-draft paths: editing `Model override` on Provider A, switching Writing to **Off** (or to Provider B), and clicking **Save** now clears all role drafts, drops the `Unsaved` badge, hides `.role-details` on collapse, and discards the unsaved override without persisting it.
  - Verified switching back to Provider A before clicking **Save** restores the draft, and switching away shows the discard warning.
  - Verified round 1 deferred finding `1-7s1k.2`: the toggle's accessible name now reads `"Writing Unsaved ..."` with a space while dirty and drops `Unsaved` after Save.
  - Verified one minor CSS regression introduced by the discard warning element (`Finding 2`, deferred).

## Finding 1: Important: Saving a role as Off or on another provider leaves stale drafts stuck in Unsaved state
Recommendation: fix now
Was: 1-7s1k.1
Response: fixed in 0036d762f5c33e41ade03157578993e7ee3f0e36
Now: fixed

Confirmed in `app/src/app/model-settings.tsx` (`setDrafts({})` on save), the added regression tests in `app/src/app/settings.app.test.tsx` and `app/src/app/app-update.test.tsx`, and headless Chrome against `app/dist/`. Both switching to Off and switching to another provider after editing provider fields now cleanly clear `hasUnsaved`, hide `.role-details` on collapse, and release the reload guard.

## Finding 2: Useful: Discard warning breaks adjacent-sibling styling for role actions
Recommendation: defer

In `app/src/app/model-settings.tsx` lines 695–700, `0036d76` renders `<p className="settings-hint">Saving discards unsaved model edits for other providers in this role.</p>` between `<fieldset className="settings-columns">` and `<Actions />` (`.settings-actions`).

In `app/src/app/styles.css` lines 2804–2816, the two `.role-details` action rules use the adjacent-sibling combinator (`+`):

```css
.role-details .settings-columns[hidden] + .settings-actions { ... }
.role-details .settings-columns:not([hidden]) + .settings-actions { ... }
```

When that warning renders, verified in headless Chrome, `.settings-actions` loses `position: sticky` while expanded (`position: static` instead of `sticky`) and keeps the `16px` top margin / `14px` top padding while collapsed. Switching `+` to `~` in both selectors restores the intended styling in that transient state.
