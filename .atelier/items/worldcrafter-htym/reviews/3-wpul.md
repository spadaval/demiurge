---
schema: atelier.review
schema_version: 3
round: 3
commit: b20fe34f9274745b819e781ef2fe14431c7c3dd0
reviewers:
- thread:delegated-task:command%3Amcp%3Aa682e2d9-2f23-4f6f-84dc-d52ef6ff2a55%3Adelegate-task%3A1ee75c3e-e3ea-488f-aec2-f15b01e8ea31
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:56:46.730574566Z
---

## Summary

Reviewed the delta from `626a4c822d7d741f0c4318631eb92ebca390fdd8` through `b20fe34f9274745b819e781ef2fe14431c7c3dd0`, focusing on the three carried findings, document-based reconciliation, alias persistence and resolution, and the new regressions. Ran `cd app && bun run check`; typecheck, Biome and the complete test suite passed. Independently exercised a different migration/sync ordering through `syncWorld` and the in-process Worker with both memory and IndexedDB. Also started persisted Talk topics and agent sessions before folding actor and entity IDs, then checked their next context packets and sent another turn using a local completion stub. No browser session or deployed Worker was checked. The earlier size assessment and unrelated Done when lines are unchanged.

The reported two-linked-actor case now converges, namesakes survive reopening, and folded scopes retain working sessions. The migration finding remains open because receiving another device's migration before local preparation bypasses the existing-record match permanently.

## Finding 1: Critical: migration can give one legacy article two actor identities after sync
Recommendation: fix now
Was: 2-gj66.1
Response: fixed in 08d5ebdd3c6f47ccf442bc0810a0aa657fe5b039
Now: kept

The previous reproduction is fixed, but the Done when line requiring legacy migration "without duplication" still depends on whether each device prepares before syncing. `duplicate` at `app/src/story/wiki.ts:402` now skips every unlinked record. Once a remote `migratedEntry` arrives, `pendingEntries` at `wiki.ts:266` and `migrateWorldEntries` at `wiki.ts:146` also skip that document, so the local same-kind/name record never gets the link that reconciliation now requires.

I reproduced this through the real sync client and in-process Worker over both adapters. Both devices start with legacy person document `doc-mara`, titled `Mara`. The laptop also has the existing unlinked actor `mara`, notes `The keeper`, and a fact about `actor:mara`; the phone does not have that actor. Prepare only the phone, sync the phone, sync the laptop, then prepare the laptop. The laptop's preparation returns `changes: []`. After further syncing and preparing both, both retain `entry-doc-mara` linked to `doc-mara` alongside the unlinked `mara`; the existing fact still names `mara`. The same initial existing actor and legacy entry would have become one record if the laptop had prepared before that sync.

Make migration preserve its existing-record matching opportunity when a device receives another device's migration first. Keep the protection for deliberately added namesakes; restoring unconditional name-based folding would reopen Finding 2. Add a real-sync regression in which the device with the existing actor prepares only after receiving the other device's migrated record and marker, and prove the identity, references and prose converge over both adapters.

## Finding 2: Important: reopening merges distinct characters that share a name
Recommendation: fix now
Was: 2-gj66.2
Response: fixed in 08d5ebdd3c6f47ccf442bc0810a0aa657fe5b039
Now: fixed

Reconciliation compares linked document IDs and no longer folds an unlinked same-name record. The new regression completes migration, adds a second Mara and separate facts through story commands, and proves preparation changes nothing. It passes in the full check.

## Finding 3: Important: folding an article breaks its Talk topic and agent session
Recommendation: fix now
Was: 2-gj66.3
Response: fixed in 08d5ebdd3c6f47ccf442bc0810a0aa657fe5b039
Now: fixed

Folding persists an alias, and Talk scope validation/name resolution, open-topic matching and agent context assembly follow it. Independently started an actual topic and session against the soon-to-be-folded ID, folded it, and checked `nextTurn` and `send` on the same stored session. For both actors and entities, the context names the survivor and the next turn completes. References arriving later are redirected through the stored aliases on preparation. The scope navigation issue below is deferred separately.

## Finding 4: Useful: a folded Talk scope still links to the removed record
Recommendation: defer

`scopeName` now correctly renders a folded scope as the surviving article, but `ScopeLine` at `app/src/app/topics.tsx:472` still puts the topic's original `scope.ref` in the World link. In the checked fold from `actor:entry-doc-mara` to `actor:mara`, the label is `Mara` with `removed: false`, while its destination remains `/world?at=actor%3Aentry-doc-mara`. `RecordSheet` at `app/src/app/inspector.tsx:1698` checks the original ref directly and shows "Removed record". Resolve the link's target, or resolve aliases at the inspector boundary, and cover navigation from a persisted folded topic.

This does not block the repaired Talk/session behavior: the navigation code did not change this round, and the Wiki UI follow-on can address it. Confirmed by tracing the link and inspector code against the independently exercised fold; no browser interaction was run.
