---
schema: atelier.review
schema_version: 3
round: 2
commit: c1e394dc9f99332e82f642662069af382c9ebe1d
reviewers:
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3Af1071ea8-fd21-44d4-9125-33293905c7b5
model: null
verdict: conditional
created_at: 2026-12-23T06:09:58.796Z
---

## Summary

Reviewed round 2 commit `8eb145579a761cfc03af680ea27d08b6f3a795ec` and the full diff (`master...c1e394dc9f99`) across `app/src/app/settings.tsx`, `app/src/app/model-settings.tsx`, `app/src/app/find-focus.ts`, `app/src/app/shell.tsx`, `app/src/app/styles.css`, `app/src/app/tab-routes.ts`, `app/src/workspace/tabs.ts`, `app/scripts/settings-caret.ts`, `DESIGN.md`, `README.md`, and the updated tests.

Checks run:
- `bun run check` in `app/`: `tsc --noEmit`, `biome check`, and `bun test` passed (4,693 pass, 0 fail across 179 files).
- `bun run build` and `bun run check:settings` in `app/`: `PASS` at 1400px and 390px.
- `atelier check`: all records and descriptors valid.
- Additional headless Chrome check against the built `app/dist/`: verified mid-paragraph Plate/Slate prose typing continues seamlessly after `Ctrl+,` → `ModelPicker` → `Escape`, backdrop click, Close button, and `history.back()`.
- Targeted `RoleSettings` reproduction: verified invalid `Temperature`, `Sampler JSON`, and `Step limit` no longer block sibling fields or hide errors, but reproduced that an invalid `Context window` still blocks saving `Temperature`, `Prompt format`, and `Sampler JSON`, and causes `Test connection` to duplicate the validation alert.

Approving on conditions (`conditional`): Finding 1 is fixed, and the remaining Finding 2 gap is a localized two-line fix in `RoleSettings` plus a regression test.

## Finding 1: Critical: Returning from Settings to a prose editor drops the Slate caret so subsequent typing is lost
Recommendation: fix now
Was: 1-bf7b.1
Response: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
Now: fixed

Verified fixed. `SettingsDialog` now captures return focus with `findReturnFocus()` before `showModal()` and releases it in a microtask after `close()` (skipping restoration while reloading). `bun run check:settings` passed at 1400px and 390px (including narrow-screen drawer focus return to `.rail-toggle`), and an additional headless Chrome check confirmed mid-paragraph prose typing continues unbroken after closing Settings via `ModelPicker` + `Escape`, backdrop press, the close button, and `history.back()`.

## Finding 2: Important: An invalid value in one role field blocks saving valid edits to sibling fields and hides the error while editing them
Recommendation: fix now
Was: 1-bf7b.2
Response: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
Now: kept

Partially fixed: invalid `Temperature`, `Sampler JSON`, and `Step limit` values no longer block sibling fields or hide errors while editing another field, and failed saves now expand collapsed rows. However, an invalid **Context window** still blocks every other field in the same role (violating Done when line 4: "An unusable value is not saved, says so, leaves the last usable one in force and holds up no other field").

In `app/src/app/model-settings.tsx:446-458`:
- `form` merges `...draft` (`{ ...base, model: override || provider?.model || "", ...draft }`).
- `validate(next)` then passes `{ ...form, ...next, sampler }` to `profileFromForm`.
- When `draft.contextTokens` is unusable (e.g. `"500"`), `form.contextTokens` remains `"500"` for every `validate(next)` call that does not overwrite `contextTokens`.

Reproduced against `RoleSettings`:
1. Type `500` into **Context window** and leave the field (`Not saved. Enter a context size of at least 1,024 tokens.` appears).
2. Type `0.5` into **Temperature**, switch **Prompt format** to `Raw completion`, or type `{"top_p":0.9}` into **Sampler JSON**, and leave each field.
3. Because `form.contextTokens` is still `"500"`, `sort(next)` fails `validate` on every sibling field, adds them to `wrong`, and leaves `sort(next).good` empty — so none of the valid edits save (`sampler` remains `{ temperature: 0.8 }`, `layout` remains `undefined`). Because `leave()` retains every field in `wrong`, the controls keep displaying the unsaved values (`0.5`, `completion`, `{"top_p":0.9}`), which are then silently lost when Settings closes.
4. Clicking **Test connection** calls `validate(good)` (`validate({})`), which also fails on `form.contextTokens` and renders a second `role="alert"` (`Enter a context size of at least 1,024 tokens.`) instead of testing the saved profile.

Condition to merge:
1. In `app/src/app/model-settings.tsx`, build `validate(next)` from the saved base form without `...draft` (e.g. `const savedForm = { ...base, model: override || provider?.model || "" }; const form = { ...savedForm, ...draft };` and pass `{ ...savedForm, ...next, sampler }` to `profileFromForm`), so an invalid `contextTokens` never leaks into validating sibling fields or `validate(good)`.
2. Add a test in `app/src/app/settings.app.test.tsx` setting an invalid **Context window** (e.g. `"500"`), verifying that editing **Temperature** and **Prompt format** still saves immediately while the context-window alert stays visible and that **Test connection** uses the valid saved profile rather than duplicating the context-window error.
