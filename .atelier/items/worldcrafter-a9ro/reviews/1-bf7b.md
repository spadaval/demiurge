---
schema: atelier.review
schema_version: 3
round: 1
commit: 4d73aa12138e219463d5aaa7b922754e1fcf3de5
reviewers:
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3Acddb7cee-e8b1-4420-b90b-9258af794dc5
model: null
verdict: changes
created_at: 2026-12-23T05:50:32.933Z
---

## Summary

Checked the full diff (`master...4d73aa12138e`) across all 20 changed files, surrounding modal/focus/routing/persistence code (`find-dialog.tsx`, `find-focus.ts`, `model-picker.tsx`, `router.tsx`, `rail.tsx`, `generate/providers.ts`, `generate/profile.ts`, `agent/defaults.ts`), and the updated `DESIGN.md` and `README.md`.

Verified live behavior against the built app (`app/dist/`) in headless Chrome at 1400×900 and emulated 390×844 viewports:
- Opening `/#/settings` and `/#/model` directly and closing back to the active tab (`#/doc/scene-4-2`).
- Scroll position preservation across `Ctrl+,` and browser Back.
- Escape layering with real pointer clicks for both `ModelPicker` and `ProviderEditor` (nested `.provider-dialog`).
- Responsive layout and horizontal overflow at 390×844.
- Opening Settings via `Ctrl+,` from a Plate/Slate prose editor, changing a model in `ModelPicker` (or focusing an input inside Settings), closing with Escape or backdrop click, and typing immediately afterward — this reproduced a caret/focus failure (Finding 1).
- Typing an invalid Temperature in `RoleSettings`, blurring, changing Prompt format, and clicking Test connection — this reproduced sibling-field save blocking and alert suppression/duplication (Findings 2 and 3).

Ran `bun run check` in `app/`: `tsc --noEmit`, `biome check`, and `bun test` all passed (4,692 pass, 0 fail across 179 files). Also ran `bun run build` and `atelier check`.

## Size

- **Complexity:** medium — moves Settings from a pane tab to a route-driven modal dialog across `settings.tsx`, `shell.tsx`, `tab-routes.ts`, and `tabs.ts`, and rewrites `RoleSettings` from Save/Discard drafts to live per-change persistence.
- **Value:** high — directly serves the goal of changing models mid-page without losing place or needing a separate Save button, and clears the path for the follow-on items.
- **Risk of merging it:** medium — reaches writers across every page through a modal over the active editor and immediate persistence on role fields; broken prose caret restoration or dropped sibling edits directly affect normal editing, though both are localized and straightforward to fix.

## Finding 1: Critical: Returning from Settings to a prose editor drops the Slate caret so subsequent typing is lost

Recommendation: fix now

Breaks the Goal ("A writer can change a model in the middle of a page and carry on where they were") and Done when line 2 ("Escape, the close button, a press on the backdrop and Back all close it. The page underneath keeps its scroll position, focus and unsent text.").

In `app/src/app/settings.tsx:62-67`, `SettingsDialog` relies solely on native `<dialog>.close()` to return focus to the opener. That works for a plain `<textarea>` (such as a story tree), which keeps its own `selectionStart`/`selectionEnd`, but fails in a scene or World article's Plate/Slate editor (`[data-slate-editor="true"]`):

Reproduced in headless Chrome against the built app:
1. Open a scene document, place the caret mid-paragraph in the prose editor, and type `AAA` (`The archivAAA|e...`).
2. Press `Ctrl+,` to open Settings.
3. Click the Writing model picker (which focuses the search input inside `ModelMenu`) and choose a model — or expand Writing and focus any input inside Settings.
4. Press `Escape` to close Settings.
5. Type `NEXT` without clicking back into the prose.

Result: `document.activeElement` returns to `<div data-slate-editor="true">`, but `window.getSelection()` is left outside the editor (`anchorInSlate: false`), so `NEXT` is completely dropped and never inserted into the document. Even without focusing any input inside Settings, opening and closing Settings twice via `Ctrl+,` → `Escape` (or closing via backdrop click after an earlier round-trip) loses the caret offset and inserts subsequent typing at offset 0 of the first paragraph. In addition, when opened from the sidebar drawer on a 390px viewport, closing Settings lets `<dialog>.close()` try to focus the link inside the now-closed drawer, dropping focus to `document.body` instead of `.rail-toggle`.

`FindDialog` already solves these exact browser behaviors with `findReturnFocus` (`app/src/app/find-focus.ts`), which captures the Slate `rangeRef` before the modal opens, restores the Slate selection and DOM range with `focus({ preventScroll: true })` after `dialog.close()`, and falls back to `.rail-toggle` when the opener lives in a closed/collapsed sidebar. Capturing focus with `findReturnFocus()` before `element?.showModal()` in `SettingsDialog` and releasing it after `element?.close()` (skipping restoration when `departing`) will preserve caret position, scroll position, and narrow-screen drawer focus return.

## Finding 2: Important: An invalid value in one role field blocks saving valid edits to sibling fields and hides the error while editing them

Recommendation: fix now

In normal use, a writer who enters an unusable value in one field of a role and then adjusts another field in the same role loses the valid edit silently.

In `app/src/app/model-settings.tsx:455-491`, `RoleSettings` merges every field patch into one `draft` object, calls `setLeft(false)`, and runs `validate(next)` over the entire merged `draft` before saving:
1. Open Writing, type `warm` into **Temperature**, and leave the field. `Not saved. Use a number of 0 or more for temperature.` appears.
2. Change **Prompt format** from `Chat` to `Raw completion` (or enter `16384` in **Context window**).
3. `change()` merges the valid field into `draft` alongside `temperature: "warm"`, fails `validate(next)`, and returns without saving the new `Prompt format` or `Context window` — even though the control shows the new value.
4. Calling `setLeft(false)` immediately hides both the `Not saved` badge and the `role="alert"` message while focus is on the second field. If the writer closes Settings (Escape or backdrop press) from there, the valid change to Prompt format / Context window is silently lost with no error visible.
5. Similarly, on Agent & Talk, editing Temperature while Step limit is invalid calls `setLeft(false)`, hiding the Step limit error until Temperature blurs again.

Validate and persist valid field changes against the saved base independently of any other invalid field in the role (retaining only the invalid field(s) in local draft state), and keep an already-reported error visible while editing a different field.

## Finding 3: Useful: Collapsed-role save failures are hidden, and Test connection duplicates an active validation error

Recommendation: defer

Two smaller edge cases in `app/src/app/model-settings.tsx:588-712`:
1. If a role row is collapsed (`expanded === false`) and picking a model in `ModelPicker` fails to persist (`models.providers.save` returns `Err`), `saved()` reports the error through `feedback`, which only renders inside `<div className="role-details" hidden={!expanded}>`, leaving the error invisible.
2. When a role already shows the `problem !== null && left` alert (`<p role="alert">Not saved. {problem}</p>` at line 704), clicking **Test connection** calls `feedback.test(checked)`, which renders the same error a second time in `Actions` (`<p role="alert">{profile.error}</p>`).
