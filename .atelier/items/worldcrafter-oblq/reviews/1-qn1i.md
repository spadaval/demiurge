---
schema: atelier.review
schema_version: 3
round: 1
commit: d8d9c0ea72e70179d6dce98939dbb5c4b834f5f7
reviewers:
- thread:delegated-task:command%3Amcp%3A16ffd1e1-d491-4dd4-9790-a7a7a1616f62%3Adelegate-task%3A7d898033-5d97-42ae-bd24-2cc647fe0c1c
model: gemini-4-neon
verdict: approve
created_at: 2026-12-28T15:36:25.803Z
---

## Summary

Reviewed the full diff `master...d8d9c0ea` (46 files) covering the World rules page, the Continuity page with async rule findings and Pacing fold, the `WorldRulesService` and `RuleChecks` orchestration, rule editing and Undo, and all hardening items from the lead's notes.

### Sizing

- **Complexity:** high. Adds two UI surfaces, a new debounced and cancellable rule-execution coordinator (`rule-checks.ts`), direct rule edits with per-field Undo (`rule-edits.ts`, `objects.ts`), and cross-cutting sandbox and story-validation hardening.
- **Value:** high. Exposes the existing world-rules and pacing engines to writers on both target screens and closes the hardening items required before rules run automatically.
- **Risk of merging it:** low. Findings are in-memory only, a world without rules stores nothing new, every edit is Undoable, and failures are isolated per rule without blocking synchronous continuity checks.

The scope matches the outcome and the cost is worth the value.

### What was checked and how

- **Automated suites:** `cd app && bun run check` passed (`tsc --noEmit`, Biome across 900 files, 6,967 passed, 1 skipped, 0 failed). `cd app && bun run build` passed. `cd app && bun run check:script` passed in headless Chrome (19s). `cd app && bun run check:rules` passed at both 3840px and 875px, with typing latency during a 200-scene run with an endless rule at 26 ms median (40 ms max) on 4K and 25 ms median (48 ms max) on Fold.
- **Screenshots:** Ran `cd app && bun run shots <dir> --only rules,rules-running,rules-add,rules-finding,rules-error,rules-writing,rules-removed,rules-beside,continuity,continuity-pacing,empty-rules` (28 shots across 4K, Fold upright, Fold upright with keyboard, Fold sideways, and Fold sideways with keyboard) with zero overflow or control coverage failures, and inspected all 28 images.
  - Both target screens look clean and legible, with no explanatory filler, distinct icons plus text on every status (never colour alone), 16px code font and 44px touch targets on coarse pointers, folded Pacing with no count badge, and clickable record and rule links.
  - Checked the two layout limits noted in the Report: the 8-second Undo toast can briefly sit over the status text beside Run on Fold when that row is at the viewport foot (not a required control, and dismissible), and on Fold sideways with the keyboard up and the co-author focused, only Run shows until the writer taps or scrolls the rule (in `fold-side-keyboard/rules-writing.png`, tapping the code shows 6+ lines above Run). Neither hides a needed control.
- **Code audit against all eight focus areas:**
  1. Never hangs or breaks on syntax, runtime, timeout, invalid-return, huge results (paginated 30 findings / 8 refs), edits or removals mid-run, or leaving the page mid-run; synchronous contradictions render immediately.
  2. Rules run only on opening either page, 1 second after saves while either page is open, on Run / Run again, and on co-author `check`; never on a key or with neither page open. Verified the updated `rules.test.ts` cancellation test and verified `co-author-tools.ts` (`ruledBy` -> `ruleRunLines`) reports a stopped co-author check honestly as `not_run`, never as passing.
  3. Create, starter add, toggle, rename, description edit, code edit, and remove each land directly as one recorded change with Undo and no confirmation; `useKeptField` + `RecordDrafts` + `protectBrowserUnload` keep unsaved code across navigation, tab close, failed saves, Run mid-edit, and Undo.
  4. Confirmed no explanatory subtitles, help lines, or empty-state essays (empty World rules uses the standard single-sentence `EmptySky`).
  5. Verified findings and errors name their rule on Continuity, open the rule or referenced record, and render gone refs as plain `(removed)` text without a dead link.
  6. Verified Pacing is folded by default with no count badge, absent when there are no signals, remembers its fold state per world, and links each signal to its scenes.
  7. Verified every hardening item: `MAX_RULE_CODE` (50,000) enforced in `checkRule` in `app/src/story/story.ts` (reached by `parseStory`, `loadStory`, and sync's `storyProblem`; an existing stored world with an oversized rule is refused at load as `invalid_story`); `sucrase` worker answers outside string `<= MAX_RULE_CODE` or valid `RuleMistake` are rejected in `codeOf`; `unmarked` neutralizes `//#`, `//@`, `/*#`, and `/*@` for `sourceMappingURL` and `sourceURL` with or without spaces; `createWorldRules` cancels older runs via one `AbortController` and `readInWorker` skips spawning a worker when already aborted; `readRule` keeps `sucrase`'s first transform result; `placeOf` quotes `state.since` with `JSON.stringify` to distinguish `null` from `"null"`.
  8. Confirmed `app/src/story/spec-fields.test.ts` is unchanged and a world with no rules writes nothing new to storage or `localStorage`.
- **Not checked:** Interactive touch typing on physical Galaxy Z Fold 7 hardware.

## Finding 1: Useful: `RecordDrafts` trims leading and trailing whitespace from rule code on save

Recommendation: defer

`app/src/app/record-drafts.ts:49` builds every record draft with `createPageField((text) => text.trim())`. Because `RuleCode` (`app/src/app/rule-code.tsx`) and `ruleEdits.save` (`app/src/app/rule-edits.ts:69`) share that store, saving rule code strips leading blank lines, leading indentation on the first line, or a trailing newline on blur or Run. No code is lost and error line numbers match the trimmed text after Run saves, so this does not block merging, but preserving raw whitespace for code fields would avoid the cursor or file end jumping on save.

## Finding 2: Useful: `runWorldRules` does not abort `ruleWorldSnapshot` between slices

Recommendation: defer

In `app/src/story/rules.ts:302`, `runWorldRules` checks `signal?.aborted` before building `ruleWorldSnapshot(story)` and again before starting workers, but does not pass `signal` into `ruleWorldSnapshot` (`app/src/story/rule-world.ts:169`). If a newer run cancels an older one while a large book's snapshot is mid-computation (around 430 ms on 200 scenes in 10 ms slices), the cancelled run finishes building its snapshot before discarding it. Passing `signal` into `inSlices` would stop that wasted work right away.

## Finding 3: Useful: `useKeptField` does not re-register if `subject` or `field` changes on a mounted component

Recommendation: defer

In `app/src/app/inspector-edits.tsx:295-305`, `useKeptField` runs its `records.show(subject, field)` effect with an empty dependency list (`[]`). Every current caller (`RuleCode`, `RuleWords`, `RecordText`) is keyed per record so the props do not change in place, but keying the effect on `formatRef(subject)` and `field` would prevent a future unkeyed caller from staying registered under the previous record.
