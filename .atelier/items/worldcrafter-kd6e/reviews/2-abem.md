---
schema: atelier.review
schema_version: 3
round: 2
commit: 2b5d729fc4a21f00d29a5d84080a0ea1aafaea33
reviewers:
- thread:delegated-task:command%3Amcp%3Afea14243-1bf8-4ff6-9b4f-7c2edb33c10f%3Adelegate-task%3A5549c91f-f51b-4d2c-aa38-eb9575073657
model: null
verdict: approve
created_at: 2026-12-21T12:39:36.771Z
---

## Summary

Reviewed round 2 of `worldcrafter-kd6e` (`master...2b5d729fc4a21f00d29a5d84080a0ea1aafaea33`, focusing on round 2 changes `231bf6498934..2b5d729fc4a2`) across `app/src/agent/bookkeeping.ts`, `app/src/agent/bookkeeping-approval.ts`, `app/src/agent/proposal-plan.ts`, `app/src/agent/proposals.ts`, `app/src/app/bookkeeping.tsx`, their test suites (`bookkeeping.test.ts`, `bookkeeping-approval.test.ts`, `bookkeeping.test.tsx`, `trash.test.ts`), `docs/rebuild/story-proposals.md`, `PRODUCT.md`, and `DESIGN.md`, cross-checked against `app/src/story/store.ts`, `app/src/story/trash.ts`, `app/src/story/tools.ts`, `app/src/story/stored-prose.ts`, `app/src/story/commands.ts`, and `app/src/content/schema.ts`.

Ran `atelier check`, `git diff --check master...2b5d729fc4a21f00d29a5d84080a0ea1aafaea33`, full `bun run check` in `app/` (`tsc --noEmit`, Biome across 412 files, 3,465 tests across 147 files, 0 failures), and the focused 5-file suite (`bookkeeping.test.ts`, `bookkeeping-approval.test.ts`, `bookkeeping.test.tsx`, `proposals.test.ts`, `trash.test.ts` — 319 tests, 0 failures). Could not run live browser Chromium trials or real provider calls in this review; those remain for the lead's browser verification pass as noted in the report.

All three round 1 `fix now` findings are resolved, `1-t75n.4` (stale `activeKey` capture on manual inference completion) is also resolved via `liveRef.current`, and persisted `pagehide`/`pageshow` restoration properly invalidates pre-departure reviews/approvals (including reconnect waits and late inference callbacks) while allowing fresh reviews and preserving live summary drafts. Hidden Trash records stay out of query answers while canonical suspended links, candidate cycles, and related document Trash markers remain guarded; unrelated removals preserve completed approvals; receipt-based idempotency, newer-writing guards, Process/tool allowlists, and automatic review bounds remain intact.

## Finding 1: Critical: Active-story projection in runBookkeeping fails whenever Trash is non-empty and throws uncaught during inference
Recommendation: fix now
Was: 1-t75n.1
Response: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
Now: fixed

Verified in `app/src/agent/bookkeeping.ts:1000-1024, 1103-1180, 1234-1243, 1302-1333, 1384-1386` and `app/src/app/bookkeeping.tsx:260-295, 583-595`: `frozen` saves the canonical `story` and closes in `finally`; `activeIdentities` enumerates the active projection directly without calling `storyToRecords` or `_unsafeUnwrap`; `canSend()` returns typed `BookkeepingError` results on removal, recreation, or unreadable storage both between turns and after the final response; and the UI catches unexpected rejections, releases `reviewWork.operations` and running state, and shows recovery guidance. Covered on both memory and fake-indexeddb across scene/actor/object/entity subjects in `bookkeeping.test.ts` and `bookkeeping.test.tsx`.

## Finding 2: Important: Typed relationship walking in planStoryCommands rejects active scenes and open questions with canonical links to trashed records
Recommendation: fix now
Was: 1-t75n.2
Response: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
Now: fixed

Verified in `app/src/agent/proposal-plan.ts:355-447, 451-541, 601-670`: explicit targets, owners, and new references must be active (`suspendedLink = false` and `refExists(active, r)`), while pre-existing canonical relationship endpoints (scenes, open questions, candidate touches, and nested endpoints including candidate cycles) allow suspended links when `trashGenerations` is enabled, guard their fields and present `trash/*` markers (including related document Trash markers), and reject if restored or cycled while keeping unrelated removals actionable and preserving canonical links on Apply. Covered on memory and fake-indexeddb in `bookkeeping-approval.test.ts`.

## Finding 3: Important: Frozen live query prose omits required block IDs, breaking prose-reading queries while the test passes only via prompt text
Recommendation: fix now
Was: 1-t75n.3
Response: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
Now: fixed

Verified in `app/src/agent/bookkeeping.ts:1118-1124`, `app/src/story/tools.ts:1170-1240`, and `app/src/agent/bookkeeping.test.ts:812-840`: the frozen live prose paragraph now carries a valid block ID (`id: "bookkeeping-live"`), `show` is the only prose-reading query in `BOOKKEEPING_QUERY_TOOL_NAMES` (while `mentions` and `scenes` keep their Bible-text/relationship contracts and offered tool lists stay unchanged), and the regression directly inspects `role: "tool"` replies confirming `show` reports `(6 words)` from unsaved live prose without content validation errors.
