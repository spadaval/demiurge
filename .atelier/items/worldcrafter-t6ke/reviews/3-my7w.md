---
schema: atelier.review
schema_version: 3
round: 3
commit: 0d4babd9e443a2d546f3911f67751e077de556b7
reviewers:
- thread:delegated-task:command%3Amcp%3A440bbef3-2d40-4ec2-84b6-d589c297c712%3Adelegate-task%3Ad63915ae-17e6-49ac-9ab5-48ca98696059
model: null
verdict: approve
created_at: 2026-12-21T04:42:58.109Z
---

## Summary

Independently reviewed `master...0d4babd9e443a2d546f3911f67751e077de556b7` (including the round 3 sync-key correction in `c4b2553`) against the `worldcrafter-t6ke` Goal and all six Done when criteria, reviews `1-w332` and `2-b8n6`, the `worldcrafter-ygt7` mission and `decisions.md` section 2, and `docs/rebuild/story-proposals.md`.

What I checked and how:
- Read the full diff and every changed file (`app/src/story/store.ts`, `app/src/agent/proposal-plan.ts`, `app/src/agent/proposals.ts`, `app/src/agent/proposals.test.ts`, `app/src/agent/atomic-tools.test.ts`, `app/src/agent/runner.test.ts`, `app/src/talk/talk.test.ts`, `docs/rebuild/story-proposals.md`, `docs/rebuild/story-agent.md`) plus adjacent contracts (`app/src/story/commands.ts`, `app/src/story/tools.ts`, `app/src/story/wiki.ts`, `app/src/story/trash.ts`, `app/src/story/refs.ts`, `app/src/story/story.ts`, `app/src/story/stored-prose.ts`, `app/src/agent/records.ts`, `app/src/agent/runner.ts`, `app/src/agent/profiles.ts`, `app/src/llm/client.ts`, `app/src/storage/world-file.ts`, `app/src/history/git.ts`, `app/src/sync/protocol.ts`, `app/src/sync/state.ts`, `app/src/sync/client.ts`, `app/src/worker/ledger.ts`). Confirmed `storage/types.ts`, `world-file.ts`, `git.ts`, `sync/protocol.ts`, `agent/records.ts`, and `agent/runner.ts` remain untouched from `master`.
- Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` across 384 files, and 2,715 tests / 0 failures across 134 files), `git diff --check master...0d4babd9e443a2d546f3911f67751e077de556b7`, and `atelier check`.
- Ran disposable probes with simulated providers and an in-process SQLite Worker ledger (`openLedger` + `syncWorld` + `checkPushRequest`/`checkPullResponse`) verifying:
  - Round 3 key correction across short IDs (`actor/ivo`), 80-character Unicode IDs (`726`-char story key -> `54`-char `story-identities/long/<hash>` marker), exact `1,024`-char ASCII story keys, punctuation-heavy IDs, and the exact `1,024` vs `1,025` encoded marker length boundary; direct story writes, staged updates, acceptance on IndexedDB, sync back to memory with zero rejected records, Git tree/commit roundtrip, fixed-clock deletion/recreation refusal, and tampered markers (wrong short/long key format, mismatched hash, empty token, lone surrogate) failing closed in `loadStoryIdentities`.
  - Pristine starter worlds (`prepareWiki` writes zero `story-identity` markers and preserves `importWorld` with `holdsOnlyStarterRecords`) and starter-folder deletion plus fixed-clock recreation refusal.
  - In-memory prose isolation: zero `documents.load` calls when offered tools do not read prose; active snapshot `trace` semantics across mid-staging live document edits; empty durable `documents`; exclusion of Trash, loose documents and reserved Scratchpad ID; and isolated `replayProposal` using recorded query answers.
  - UTF-8 record and key bounds: initial oversize zero-write refusal, `1,024`-char proposal record key acceptance, `1,025`-char key refusal, binding `tools: "queries"` / `"none"` enforcement, and safe decline after acceptance size refusal.
  - Semantic guards across scene titles, knowledge actor/how/nested subjects, version events/authors, explicit/implicit filing, unrelated notes/folder renames, and dangling-folder repairs.

What I could not check:
- Live model providers, live Cloudflare Worker sync across separate devices/tabs, browser UI integration (deferred to `worldcrafter-t0jq` and `worldcrafter-cpz8`), deployment, and physical devices.

No blocking findings in round 3. One non-blocking `Useful:` edge case is recorded below.

## Finding 1: Useful: Pre-existing knowledge pointing at a candidate ref fails staging, and knowledge event bounds are not walked

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 293553e and verified in 4-noou. Existing references resolve their candidate through its question. Changes to the answer or either event boundary stop acceptance.

In `app/src/agent/proposal-plan.ts` lines 335–338, the pre-existing endpoint walk for `knowledge` pushes `data.what as Identity` unconditionally without filtering out `candidate` refs (unlike `fact.about` on line 350, which checks `ref.kind !== "candidate"`). Reproduced with a simulated provider: when an existing `knowledge:k1` has `what: { kind: "candidate", questionId: "q1", id: "c1" }` (valid per `app/src/story/story.ts:405`), staging `addFact({ id: "f1", text: "...", about: ["knowledge:k1"] })` fails closed with `Missing or trashed reference candidate/c1.` because candidates live inside `openQuestion/<questionId>` rather than standalone `candidate/<id>` records. In the same block, `knowledge.since` and `knowledge.until` event IDs are guarded as fields on the knowledge record, but unlike `membership` (lines 332–333) their referenced events' labels are not walked into endpoint guards (reproduced: renaming `ev1` allowed accepting a fact about `knowledge:k1` with `since: "ev1"`). Both are minor asymmetries involving candidate-knowledge or knowledge event bounds and do not block merging the shared service.
