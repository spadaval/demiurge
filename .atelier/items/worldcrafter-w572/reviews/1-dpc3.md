---
schema: atelier.review
schema_version: 3
round: 1
commit: 9787bf85f54611074493933bc5b27365df341bef
reviewers:
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3A5a09e275-3e40-45e1-bf3d-303fd649e460
model: null
verdict: approve
created_at: 2026-12-23T06:49:20.408Z
---

## Summary

Reviewed the full diff (`master...9787bf85f54611074493933bc5b27365df341bef`) across `app/src/app/sampler-fields.tsx`, `app/src/app/model-settings.tsx`, `app/src/app/styles.css`, `app/src/app/sampler-fields.test.ts`, `app/src/app/settings.app.test.tsx`, `app/src/generate/profile.test.ts`, `DESIGN.md`, and `README.md`, along with `app/src/generate/profile.ts`, `app/src/generate/providers.ts`, `app/src/generate/agent-slip.tsx`, and `app/src/llm/client.ts`.

Checks run:
- `bun run lint` (`biome check`): 506 files checked, 0 issues.
- `bun run build` (`tsc --noEmit && vite build && bun scripts/offline.ts`): passed.
- `bun run check:settings` in headless Chrome at 1400px and 390px: `PASS`.
- `bun test src/app/sampler-fields.test.ts src/app/settings.app.test.tsx src/generate/profile.test.ts`: 33 pass, 0 fail.
- `atelier check`: all records and descriptors valid.
- Headless Chrome layout check against the built `app/dist/` with a `llama.cpp` provider and both disclosures expanded at 320px, 390px, and 1500px: all sampler fields lay out two to a row with zero horizontal overflow in the dialog, role form, or field cells (at 320px, `"DRY allowed length"` wraps to two lines cleanly without overflowing).
- Targeted reproduction via `samplerText` for an existing `llamacpp` sampler containing both `repeat_penalty` and `repetition_penalty`.
- Did not call a live model endpoint or re-run the unrelated non-Settings/non-generation test suites.

### Sizing

- **Complexity:** low — localized to `sampler-fields.tsx`, minimal wiring in `model-settings.tsx` and `styles.css`, tests, and docs, with no new storage format or cross-module contract.
- **Value:** high — delivers the mission's direct-manipulation sampler controls so writers can adjust common samplers and llama.cpp XTC/DRY without memorizing server-specific JSON parameter names.
- **Risk of merging it:** low — the stored sampler remains a single flat JSON object read unchanged by Talk, the next-turn slip, and older settings; untouched out-of-range values are preserved; any UI or validation bug would show immediately and is cheap to undo.

Every Done when criterion holds and the change is well-scoped for its value. Approving with two minor deferred findings.

## Finding 1: Useful: A llama.cpp sampler holding both `repeat_penalty` and `repetition_penalty` blocks saving edits to other fields
Recommendation: defer
Dropped by dfb4ff46-665c-48b4-90b6-a58dcbe4805c: Fixed before the merge, in e79f5bde: 'Settle a repetition penalty saved under both names, and allow a minus on phones'.

In `app/src/app/sampler-fields.tsx` (`split`, lines 68–74), when `kind === "llamacpp"` and a saved sampler already contains both `repeat_penalty` and its alias `repetition_penalty` (for example, entered by hand in Sampler JSON before this change, or carried across a provider kind switch to `llama.cpp`), `split` extracts `repeat_penalty` into `saved` and leaves `repetition_penalty` in `extra`. Because `samplerText` (lines 122–125) runs the duplicate-key check on `extra` even when `draft.extra` is untouched, editing any unrelated field (such as Temperature or Context window) fails with `Not saved. Use the Repetition penalty field for repetition_penalty.` until the writer opens the collapsed Additional parameters disclosure and removes `repetition_penalty`.

Reproduced with `samplerText(JSON.stringify({ repeat_penalty: 1.1, repetition_penalty: 1.2 }), { "sampler.temperature": "0.7" }, "llamacpp")`, which returns `Err("Use the Repetition penalty field for repetition_penalty.")`. Unlikely in normal use and immediately actionable from the error message, so safe to defer; if revisited, dropping the duplicate alias in `split` (or letting `repeat_penalty` win) would keep other fields editable.

## Finding 2: Useful: DRY range uses `inputMode="decimal"`, which omits the minus sign on iOS virtual keyboards
Recommendation: defer
Dropped by dfb4ff46-665c-48b4-90b6-a58dcbe4805c: Fixed before the merge, in e79f5bde: 'Settle a repetition penalty saved under both names, and allow a minus on phones'.

`DRY range` (`dry_penalty_last_n`) explicitly allows `-1` (`min: -1, whole: true`, llama.cpp's value for scanning the full context), and `NumberFields` (`app/src/app/sampler-fields.tsx:157`) sets `inputMode="decimal"` on every sampler field. On iOS virtual keyboards, `inputMode="decimal"` has no `-` key, so a mobile writer cannot type `-1` directly (and non-negative whole-number fields such as Top K and DRY allowed length also show a decimal key). Clearing the field already falls back to the server default, so this is fine to defer; omitting `inputMode` when `min < 0` (and using `"numeric"` when `whole && min >= 0`) would match the accepted ranges on touch keyboards.
