---
schema: atelier.review
schema_version: 3
round: 1
commit: ddc8765ead0616789003ee73bafd459fd0a2fa93
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-jpmc-r1
model: null
verdict: approve
created_at: 2026-12-26T03:43:02.594Z
---

## Summary

- Complexity is high. Four new record kinds and one new field cross storage, sync, Undo, Trash, article folding and the CLI, and later items build on their keys.
- Value is high. The dossier, the Etudes view and the scene checks all need these records.
- Risk of merging is high. A wrong key or merge rule would silently lose what a writer recorded on two devices.

The change does what the item asks, and its size is worth it. I found nothing that blocks the merge. The three findings below are small and can wait.

I read the whole diff against the item and the mission's architecture sections 2.2 and 3:

- All nine registration points hold for the four kinds and `Count.about`. Removal goes through `withoutRefs` for every kind of ref that leaves the story. Actors, objects, entities and scenes go to Trash, where `activeStory` hides what names them.
- A starting state is stored under `.../baseline` and a change at an event called `baseline` under `.../event/baseline`. They stay apart through storage, the story file, folding, `removeEvent` and Undo.
- A world that uses none of this writes no new kind or field.

What I ran:

- All 6,291 tests in 260 files passed in this worktree, in two halves. Types and lint passed. `vite build` passed on an export of the submitted commit.
- The full `sync-builds-trial.ts` against a fresh build of `405ec020` passed. Both builds shared an untouched world. The old build then asked for a reload after count subjects, and again after the new records. After updating, both devices and the server agreed.
- `combine-trial.ts` lost nothing over seeds 1 to 1,000 at 80 steps, with and without deletions. Seed 986 at 120 steps fails with identical output on the unmodified base, so this change did not cause it.
- The 30 Scratchpad proposal tool definitions are identical to those on `master`.
- I wrote a throwaway test in which two devices make random edits to the new kinds, remove events, undo and sync. About 1,800 runs on memory and IndexedDB ended with both devices equal and the world readable, some with orphan links.
- I had two devices each add an article for one document, with states at both keys, and fold them separately and one after the other. The target won every time and the devices agreed. When both folded at once after a late edit, the losing value and note were listed as a conflict, so nothing was lost.

I could not check private terms: the command exits 0 but skips the scan, because this machine has no denylist. I did not repeat the implementer's 20,000-seed sweeps or 120-step deletion run.

## Finding 1: Useful: An Etude link can't be removed once its target was deleted on another device

Recommendation: defer

If one device removes an event while another links an Etude to it, the link stays after sync, and reads show it as `event:e (missing)`. `removeEtudeLink` in `app/src/story/commands.ts` then refuses with "event e does not exist", because it resolves the target before removing. I reproduced this by loading a story without the event's record. The only way to clear the link is to remove the whole Etude. `removeEntityState` and `removeRelationship` work in the same situation. Resolve the target only for `setEtudeLink`. This should be fixed before `worldcrafter-gdym` puts a remove control on the link.

## Finding 2: Useful: Folding two articles leaves a relationship from an article to itself

Recommendation: defer

If two duplicate records of one article are tied to each other, folding them gives "actor:a rival of actor:a". `redirectArticle` in `app/src/story/commands.ts` drops a membership that ends up this way, but keeps the relationship, and `world-records.test.ts` expects that. It needs a tie between two records of the same document, so it will be rare. Either drop the self-tie as memberships do, or say in the function's comment why it is kept.

## Finding 3: Useful: The long sync trial never makes the new records

Recommendation: defer

The generator in `app/src/sync/combine/trial-steps.ts` and `trial-world.ts` has no relationship, state, Etude, link or `Count.about`. The `combine-trial.ts` runs therefore show that existing kinds still combine, not that the new ones do. The new cases in `stored.test.ts` cover the grouped fields and orphan links, and my random runs found no fault, so the change itself is sound. Add the new kinds to the generator so that later changes to combining are tried against them.
