---
schema: atelier.review
schema_version: 3
round: 2
commit: fcdc5493c6733ccf2776bc4c4194c7acbefb47b9
reviewers:
- thread:delegated-task:command%3Amcp%3Afc475c91-a0ad-4189-8f40-d58a38a82c1c%3Adelegate-task%3A7895ff56-424f-41c6-ab43-a980de2b9c36
model: null
verdict: approve
created_at: 2026-12-21T10:04:58.536Z
---

## Summary

Reviewed `master...fcdc5493c6733ccf2776bc4c4194c7acbefb47b9` and the round 1 follow-up commit `a928e56a5e138eceda5137da71e15e3f4504335b` across all changed source, documentation, and test files (`app/src/agent/`, `app/src/talk/`, `app/src/storage/discussion-version.ts`, `app/src/app/`, `app/src/generate/agent-slip.tsx`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/talk-pages.md`).

Checks run:
- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/`: passed (`tsc --noEmit`, `biome check` across 407 files, and `bun test`: 3,152 pass, 0 fail across 143 files, 234,126 assertions).
- Focused verification `bun test src/talk/scratchpad.test.ts src/storage/discussion-version.test.ts src/app/scratchpad.app.test.tsx`: passed (81 tests, 1,032 assertions).
- `git diff --check master...fcdc5493c6733ccf2776bc4c4194c7acbefb47b9` and `atelier check`: passed cleanly.
- Audited scope/version validation across JSON (`world-file.ts`), Git mixed-history tests, sync protocol (`sync/protocol.ts`), topic/session readers, `scratchpadScopeMismatch` guards in `sessionState` and `recordAnswer`, and the `ScratchpadProcess` focus-scoping fix (`panel.current?.contains(active)`).

What could not be checked: live LLM provider calls, real Chromium/Safari rendering and focus behavior, deployed service workers, cross-device sync convergence, and physical touch-device interactions (acknowledged in the item report).

All three round 1 findings are fixed and verified; no new blocking issues were found. (Minor non-blocking observation: `AppTalk.refreshNext` in `app/src/app/talk.ts` is now unused after `Composer` stopped calling it.)

## Finding 1: Critical: `History accompanying sends` gets permanently stuck on `"Reading saved history…"` after follow-up replies
Recommendation: fix now
Was: 1-ub4p.1
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: fixed

Verified in `app/src/talk/talk.ts` (`sessionState` populates `TopicView.scratchpad` from `providerHistory(session)` and `session.model`) and `app/src/app/topics.tsx` (`Composer` reads `view?.scratchpad?.history` directly rather than `talk.nextTurns`), with `AppTalk.turn()` reloading `talk.load(id)` before clearing `running`. Closing Context or invalidating `nextTurns` via `nextAfter()` no longer cancels or blanks history updates. Covered by `app/src/app/scratchpad.app.test.tsx` asserting the rendered `<pre>` matches the sent messages and follow-up reply immediately after Send with Context closed.

## Finding 2: Important: Scratchpad discussions run `beforeContext()` (`workspace.flushAll()` and dirty-writing checks) on open, every draft keystroke, and Send
Recommendation: fix now
Was: 1-ub4p.2
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: fixed

Verified in `app/src/talk/talk.ts`: `optionsForContext(scope)` returns `ok(undefined)` for `scope.kind === "scratchpad"` in both `take()` and `nextTurn()`, while retaining `beforeContext()` for live-context scopes. `Composer` also no longer triggers `refreshNext()` on mount or turn completion. Covered by `app/src/talk/scratchpad.test.ts` (failed `beforeContext` blocks `world` but not `scratchpad`) and `app/src/app/scratchpad.app.test.tsx` (zero workspace flushes across draft preview, Context open, typing, and Send with a dirty tracked workspace).

## Finding 3: Important: `History accompanying sends` stays stuck on `"Reading saved history…"` when no Agent model is configured
Recommendation: fix now
Was: 1-ub4p.3
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: fixed

Verified in `app/src/app/topics.tsx` and `app/src/talk/talk.ts`: `Composer` renders `view?.scratchpad?.history ?? []` without requiring a configured Agent profile or `nextTurns`, showing `[]` on a fresh draft and the saved session's provider history on a stored topic (including read-only tabs without a profile). Both `sessionState()` and `recordAnswer()` reject mismatched `scratchpad` scopes via `scratchpadScopeMismatch`. Covered by `app/src/app/scratchpad.app.test.tsx` and `app/src/talk/scratchpad.test.ts`.
