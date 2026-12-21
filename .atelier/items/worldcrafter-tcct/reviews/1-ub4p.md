---
schema: atelier.review
schema_version: 3
round: 1
commit: b64aa6139081e434889662d56665d8d032c7e52f
reviewers:
- thread:delegated-task:command%3Amcp%3Afc475c91-a0ad-4189-8f40-d58a38a82c1c%3Adelegate-task%3A7e57b7d8-c923-4a51-81f1-f9ade4d186fa
model: null
verdict: changes
created_at: 2026-12-21T09:48:48.710Z
---

## Summary

Reviewed `master...b64aa6139081e434889662d56665d8d032c7e52f` across all 23 changed files, including scope types and validators (`app/src/agent/scope.ts`, `app/src/agent/context.ts`, `app/src/agent/records.ts`, `app/src/agent/runner.ts`, `app/src/talk/scope.ts`, `app/src/talk/records.ts`, `app/src/talk/talk.ts`, `app/src/storage/discussion-version.ts`), UI and services (`app/src/app/scratchpad-discussion.tsx`, `app/src/app/scratchpad-input-preview.tsx`, `app/src/app/scratchpad-process-ui.tsx`, `app/src/app/scratchpad-process.css`, `app/src/app/scratchpad.tsx`, `app/src/app/talk.ts`, `app/src/app/topics.tsx`, `app/src/generate/agent-slip.tsx`), documentation (`PRODUCT.md`, `DESIGN.md`, `docs/rebuild/talk-pages.md`), and tests (`app/src/talk/scratchpad.test.ts`, `app/src/storage/discussion-version.test.ts`, `app/src/app/scratchpad.app.test.tsx`).

Checks run:
- `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit && bunx biome check` in `app/`: passed (407 files checked, 0 errors).
- `bun test src/talk/scratchpad.test.ts src/storage/discussion-version.test.ts src/app/scratchpad.app.test.tsx`: passed (75 tests, 1,002 assertions).
- `bun test src/talk/ src/agent/context.test.ts src/agent/records.test.ts src/agent/runner.test.ts`: passed (208 tests, 1,441 assertions).
- Targeted happy-dom + service reproductions against `createAppServices`/`RouterProvider` covering follow-up sends with the Context slip closed, opening saved Scratchpad topics, typing in a Scratchpad draft, dirty article drafts during Scratchpad discussion, and unconfigured/read-only views.

What could not be checked: live LLM provider calls, real Chromium focus/layout rendering, and physical touch-device interactions (noted as limits in the item report).

### Size and Verdict

- **Complexity:** medium — extends the existing v2/v6 scope and Talk machinery to a new immutable `scratchpad` scope across agent, talk, storage/sync validation, and UI preview/history.
- **Value:** high — directly delivers the outcome of explicit, isolated Scratchpad discussions without leaking unchosen prose.
- **Risk of merging it:** medium — core excerpt isolation, v6/sync validation, retry, and Versions behavior are solid, but UI/lifecycle bugs in history refresh and `beforeContext()` break normal follow-up history display, flush unrelated editors on load/keystroke, and block Scratchpad sends when unrelated writing is unsaved.

The scope and architecture are proportionate to the outcome (no shrink/reject warranted), but the three `fix now` defects below should be fixed before merge.

## Finding 1: Critical: `History accompanying sends` gets permanently stuck on `"Reading saved history…"` after follow-up replies

Recommendation: fix now

Breaks Done when line 1: *"Keep replies tied to the original excerpt. Show the history they send."*

When a writer sends a follow-up question in an existing Scratchpad discussion with the Context slip closed (the default state), `History accompanying sends` never updates to include the completed turn and instead stays permanently stuck on `"Reading saved history…"` (`talk.nextTurns.get().get(id)` becomes `undefined`).

Root cause:
1. In `app/src/app/talk.ts:724-736` (`send`), `prepareMessage(id)` populates `submitted = nextTurns.get().get(id)`.
2. At the end of `turn()` (`app/src/app/talk.ts:599`), `setIn(running, id, undefined)` fires before `turn()` returns to `send()`.
3. `Composer`'s `useEffect` (`app/src/app/topics.tsx:1390-1393`) observes `running` flip `true -> false` and immediately calls `talk.refreshNext(id)` (`loadNext(id)`). While that async read is in flight, `nextTurns.get().get(id)` is still `submitted`.
4. `send()` resumes on line 736 and calls `nextAfter(id, submitted)` (`app/src/app/talk.ts:401-406`). Because `nextTurns.get().get(id) === submitted`, `nextAfter` increments `nextReads` (cancelling `Composer`'s in-flight `loadNext(id)` at line 307), deletes `nextTurns[id]`, and only reloads when `slips.get().get(id)?.kind === "next"`.
5. Because `running` is already `false`, `Composer`'s `useEffect` never re-runs, leaving `nextTurns[id]` permanently `undefined` (which also drops any session model override from the `Model:` line).

Reproduced against the mounted app (`TopicSheet` + `Composer` with Context slip closed): after the first send completes, `nextTurn` is `ready` (because `onStored` called `nextAfter` before navigating to `/topic/<id>`); after sending a second message (`"Follow up"`), `nextTurns.get().get(id)` stays `undefined` and the `<details>` body stays `"Reading saved history…"`. `app/src/app/scratchpad.app.test.tsx` missed this because it only asserted the history disclosure after reopening after the first send, never after the follow-up send (`Continue`).

Fix: clear/invalidate `nextTurns` before clearing `running` (or let `nextAfter` / `Composer` refresh when a Scratchpad composer has `next === undefined` while not running, or reload `next` in `nextAfter` for Scratchpad topics), and add an app test asserting `History accompanying sends` contains the new follow-up question and reply immediately after a follow-up send with the Context slip closed.

## Finding 2: Important: Scratchpad discussions run `beforeContext()` (`workspace.flushAll()` and dirty-writing checks) on open, every draft keystroke, and Send

Recommendation: fix now

In normal use, opening a saved Scratchpad topic, typing in a Scratchpad draft, or sending a Scratchpad question while another draft has unsaved changes misbehaves because `app/src/talk/talk.ts:658` (`take`) and `app/src/talk/talk.ts:1261` (`nextTurn`) call `optionsForContext()` (`beforeContext()` in `app/src/app/services.ts:86-100`) unconditionally — even when `scope.kind === "scratchpad"`, where `buildContextPacket` never reads any document or story record from storage.

Combined with `Composer` automatically calling `talk.refreshNext(id)` (`app/src/app/topics.tsx:1390-1393`), this causes three concrete problems (all reproduced):
1. **Writes on load:** Opening a saved Scratchpad topic (`/topic/<id>`) invokes `workspace.flushAll()` via `beforeContext()`, writing unrelated dirty editors during a read-only topic open (contradicting `app/src/talk/talk.ts:104` *"Never called by load"* and `docs/rebuild/talk-pages.md` *"Loading only reads."*).
2. **Flush on every keystroke:** Because `Composer` populates `nextTurns` on mount for Scratchpad drafts, `setUnsent` (`app/src/app/talk.ts:273-280`) sees `drafts.get().has(id) && nextTurns.get().has(id)` and invokes `loadNext(id)` -> `beforeContext()` -> `workspace.flushAll()` on every single character typed in the first-question box (reproduced: 5 `workspace.flushAll()` calls for 5 keystrokes `"H".."Hello"`).
3. **Unrelated dirty drafts block Scratchpad discussion:** If the writer has an unsaved Wiki article draft in another tab (or a failed save on any document / the Scratchpad), `beforeContext()` returns `err("Save the current writing before preparing this discussion. Your question is kept.")`, breaking both `History accompanying sends` and `Send` on an immutable Scratchpad excerpt that does not read those documents.

Fix: skip `optionsForContext()` in `app/src/talk/talk.ts` (`take` and `nextTurn`) when the scope is `scratchpad`, and add a test verifying that opening, typing in, and sending a Scratchpad discussion neither flushes the workspace nor fails when an unrelated article draft has unsaved changes.

## Finding 3: Important: `History accompanying sends` stays stuck on `"Reading saved history…"` when no Agent model is configured

Recommendation: fix now

In `app/src/app/topics.tsx:1390-1393`, `Composer` only refreshes `nextTurns` when `profile` is non-null:
```tsx
useEffect(() => {
  if (scope.kind === "scratchpad" && !running && profile)
    void talk.refreshNext(id);
}, [talk, id, scope.kind, running, profile]);
```
And in `app/src/app/topics.tsx:1434-1441`, when `next` is `undefined`, the disclosure renders `"Reading saved history…"`.

Reproduced in two normal cases:
1. A writer clicks **Discuss selection** or **Discuss whole page** before setting up an Agent model: `History accompanying sends` permanently displays `"Reading saved history…"` instead of an empty history (`[]`).
2. A writer or read-only viewer opens an existing saved Scratchpad topic (`/topic/<id>`) on a browser/tab with no Agent model configured: `History accompanying sends` permanently displays `"Reading saved history…"` and never shows the saved session's provider messages — even though the saved session is local in `agentRecords` and needs no configured model to read (note `talk.nextTurn` also returns `no_model` at `app/src/talk/talk.ts:1204-1205`).

Fix: display the saved session's provider history (or `[]` for a fresh draft) without requiring a configured Agent model profile, and cover both unconfigured-model draft preview and read-only saved-topic inspection in `app/src/app/scratchpad.app.test.tsx`.
