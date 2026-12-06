---
schema: atelier.review
schema_version: 3
round: 2
commit: dad2c83d931922774cf29d7c753441cfd69d7770
reviewers:
- thread:delegated-task:command%3Amcp%3A4dfee362-2343-4987-a70c-de83c7bbbccf%3Adelegate-task%3A94e40f60-7a21-4837-9e3e-283d3d876148
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T18:28:13.544552674Z
---

## Summary

Checked `21e876a7ad99fad35667334d695de3d0e66d5574..dad2c83d931922774cf29d7c753441cfd69d7770`, concentrating on the carried finding and the new saved-name/observation contract. Traced the story command queue, watched-write refresh and title-field effects. Left the earlier round's size assessment and unrelated claims as judged.

`cd app && bun run check` passed: typecheck, Biome and 1,847 tests. `git diff --check` passed. Both independent round-1 failed-read probes now pass, in one pane and after moving the editor. The added regression also verifies recovery followed by a different canonical name.

Independent rendered probes found a new failure when a later canonical rename restores the name shown before the draft was saved. It reproduces with successful storage operations in one pane and after moving the editor; both probes pass against the round-1 implementation. A separate probe confirms the same stale-field result after a failed read recovers. These checks use happy-dom and memory storage with controlled write ordering; no browser or deployed-app check was run.

## Finding 1: Important: A failed refresh discards the saved title from the field
Recommendation: fix now
Was: 1-33st.1
Response: fixed in c02a91043c110b3002fa07aa1d048340a4e323c9
Now: fixed

The successful rename now returns its saved name without treating a resolved refresh as proof of a successful read. The draft stays visible while the bible retains the old story after a failed read. Both independent reproductions from round 1 pass, and the committed regression covers that case and recovery.

## Finding 2: Important: A later rename back to the original name leaves the field showing a superseded title
Recommendation: fix now

`app/src/app/title-drafts.ts:78` cannot distinguish a stale name from a successful later read that returns the same name. Once `landed` records `{ saved: "First title", before: "Untitled" }`, observing `Untitled` can never clear the draft. `app/src/app/pages.tsx:198` also observes only when the name string changes, so successful refreshes with an unchanged name do not reach the draft at all.

This occurs with ordinary overlapping commands, without a storage failure:

1. Open an `Untitled` scene and hold the batch write of a title-field rename to `First title`.
2. While that write is held, queue `services.bible.execute({ type: "updateScene", id: scene.id, title: "Untitled" })`, as another writer such as the story agent can do.
3. Release the first write. The second rename is already queued ahead of the watched-write refresh, so the refresh correctly reads the final `Untitled` name without ever publishing `First title`.
4. Storage, the rail and the tabs show `Untitled`, with no read error. The field keeps `First title`, with draft state `{ text: "First title", problem: null }`. Another successful refresh and moving the editor to the other pane both leave it stuck. Blur cannot clear it either because `edited` is false.

The rendered probes are `/tmp/worldcrafter-6xqh-review/queued-recovery.test.tsx` and `/tmp/worldcrafter-6xqh-review/queued-move.test.tsx`. From `app/`, run:

```sh
bun --tsconfig-override ./tsconfig.json test /tmp/worldcrafter-6xqh-review/queued-recovery.test.tsx /tmp/worldcrafter-6xqh-review/queued-move.test.tsx -t 'review2:'
```

Both fail on the final field assertion. Add `--preload /tmp/worldcrafter-6xqh-review/round1.ts` to run the same probes against the round-1 `pages.tsx`, `manuscript.ts` and `title-drafts.ts`; both pass. `/tmp/worldcrafter-6xqh-review/recovery.test.tsx` separately reproduces this after a failed post-save read, when reads recover and a canonical rename restores `Untitled` before the saved name is observed.

Distinguish a successfully observed later story from the old retained story using more than title-string equality. A canonical rename that supersedes a completed draft must take over even if it restores the earlier title, while a failed read must still preserve the saved draft. Add rendered coverage for this command ordering and for recovery to the earlier name.
