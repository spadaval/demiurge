---
schema: atelier.review
schema_version: 3
round: 1
commit: fbb1ceaf594909de5f7ebb10e339874b9165fcfa
reviewers:
- thread:delegated-task:command%3Amcp%3Ae2cadc92-acbe-49de-8a6f-4eeec8d22dcf%3Adelegate-task%3A0cfa905e-ba45-4319-b201-1d397adfe88a
model: null
verdict: approve
created_at: 2026-12-20T02:19:01.468Z
---

## Summary

Reviewed `master...fbb1ceaf594909de5f7ebb10e339874b9165fcfa` against the goal, scope, and all three Done when items:

- **Code & diff inspection:** Audited [model-picker.tsx](app/src/app/model-picker.tsx), [styles.css](app/src/app/styles.css), [settings.app.test.tsx](app/src/app/settings.app.test.tsx), [DESIGN.md](DESIGN.md), and surrounding usage in [model-settings.tsx](app/src/app/model-settings.tsx). Confirmed `<dialog>` was replaced with an inline `<section className="model-menu">` inside `.role-row`, all buttons keep `type="button"` inside the role `<form>`, `Enter` in search prevents form submission, `dialog.provider-dialog` remains modal, and model assignments/storage are untouched.
- **Automated checks:** Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check` across 327 files, and `bun test`: 2,170 pass, 0 fail across 113 files) and `bun run build` (clean build).
- **Live browser verification:** Built `app/dist/` and exercised it in headless Chrome via CDP across 1200×800, 900×800, 560×800, 480×800, 320×640, 900×355, and 320×355 viewports with 1 model, 0 matches, and 15 long unbroken model IDs across 7 providers. Verified `@container picker (max-width: 490px)` switches the provider rail to a horizontal strip based on container width (including at 560px viewport where `.model-menu` is 479px wide), `.model-results` scrolls cleanly to the last model at every tested width and height, `Off` active at 320px does not clip the search bar or close button, real pointer clicks on the next role's `.model-picker` or `.role-toggle` dismiss the open panel without shifting targets away before the click lands, and keyboard `Enter` / `ArrowDown` / `ArrowUp` / `Escape` navigation works and restores focus to the trigger.

### Sizing

- **Complexity:** low — localized to the model picker component, its CSS rules, and Settings tests, with no new persistent state or storage contract.
- **Value:** high — delivers the stated outcome of choosing models beside each role while keeping the rest of Settings usable.
- **Risk of merging it:** low — UI-only change isolated to Settings model selection; any issue is immediately visible and cheap to revert.

The value is clearly worth the small, focused change.

## Finding 1: Useful: Escape does not close the picker after clicking non-focusable space inside it

Recommendation: defer

In [model-picker.tsx](app/src/app/model-picker.tsx#L32-L41), `onEscape` checks `inside(event.target)` before closing the panel. If a user opens a role's picker and clicks non-focusable content inside `.model-menu` (such as a provider `<h4>` heading or empty padding), the capture-phase `dismiss` handler keeps the panel open because `inside(event.target)` is true, while the browser blurs the search input and moves `document.activeElement` to `document.body`. Subsequent `Escape` presses then fire with `event.target === document.body`, so `inside(event.target)` returns `false` and the panel stays open (reproduced in headless Chrome).

Making `<section className="model-menu">` programmatically focusable (`tabIndex={-1}`, with no focus ring) would keep focus inside `panel.current` when clicking interior non-interactive space while still avoiding stealing `Escape` from controls elsewhere on the page. Because normal search, arrow-key, provider-rail, close-button, and outside-click flows all work as expected, this does not block merging.
