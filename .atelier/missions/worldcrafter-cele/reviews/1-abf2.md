---
schema: atelier.review
schema_version: 3
round: 1
commit: 13011b47232fa80cd4e617f67990069d17835b14
reviewers:
- thread:delegated-task:command%3Amcp%3A9494ca78-020b-48c1-9c13-0757e6514046%3Adelegate-task%3A8cbe3b92-1cc8-4b74-9267-fa3aaed8a243
model: grok-4.6
verdict: changes
created_at: 2026-12-23T03:03:05.421Z
---

## Summary

I read the mission, `decisions.md`, `architecture.md`, and the eight items at 13011b47 (`psh6`, `cphx`, `m1ro`, `yx9v`, `2zwj`, `x81a`, `0e3x`, `mnhn`). I checked them against master at 4b30e238: `app/src/storage/{indexeddb,types,revisions,memory}.ts`, `app/src/workspace/document-session.ts`, `app/src/agent/{runner,records}.ts`, `app/src/story/{tools,store}.ts`, `app/src/editor/ai-segment.ts`, `app/src/history/{git,bundle,repository}.ts`, `app/src/trees/round-trip.test.ts`, `app/package.json`, `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/{history,story-agent,sync}.md`, and the neighbouring records `worldcrafter-n5hu` (criterion 2, `zni2`), `worldcrafter-3z9j` (`ey04`, `my9t`, `ji5d`), `worldcrafter-h0zg`, and `worldcrafter-76it`.

I did not run code. I did not open `.atelier/missions/worldcrafter-cele/reviews/1-bujg.md` before this verdict.

**Complexity:** high. A new history log is a contract every write path and later item must keep, plus conversion of Git objects, a Versions rewrite, and agent prose edits.

**Value:** high. Sumeet asked for easy undo instead of an approval step, and for Git to go. Today's checkpoints cannot undo one agent run without throwing away later work.

**Risk of merging it:** high. A missed write path, a bad conversion, or a wrong undo can silently drop wording. Decision 7 and criteria 1, 5 and 6 are the right shape of proof for that, if the findings below are fixed.

The Outcome matches the direction. The walking skeleton (`psh6` then `cphx`) is the right first slice: record, then undo, with Git still in place. Conversion is proven before it is switched on (`x81a` then `0e3x` then `mnhn`). I would not shrink or reject the mission. Three Done when lines still need a decision or a blocker before the plan is agreed.

## Finding 1: Important: 0e3x treats "Use this version as Main" as decided, and Sumeet has not judged it
Recommendation: fix now

Decision 6 records naming, switching, comparing, archiving and restoring as settled, then a separate **planner's proposal, for Sumeet to judge**: drop **Propose to Main** and replace it with **Use this version as Main**, which "works even if [Main] has". The mission Authority lets the lead make reversible engineering and layout decisions within `DESIGN.md`; product direction waits for Sumeet. Removing Git is approved. This replacement is not.

`worldcrafter-0e3x`'s Done when still requires the replacement "as decision 6 says", and that undoing it "gives back the earlier Main with later work kept". Today's adopt refuses when Main has moved (`docs/rebuild/history.md`, `DESIGN.md` Versions). The new behaviour is a product change, and it sits next to the mission's explicit out-of-scope line "Merging two versions of a world automatically."

Ask Sumeet now and write his answer into decision 6. Until then, keep **Propose to Main** in `0e3x` and take the replacement out of the Done when.

## Finding 2: Important: yx9v and 2zwj both start after cphx and both have to edit the live session and AI provenance
Recommendation: fix now

`architecture.md` names `app/src/workspace/document-session.ts` as a hotspot and says not to run two items that edit it at once. After `cphx`, atelier will offer `m1ro`, `yx9v` and `2zwj` together.

`cphx` is supposed to build the path that writes through an open session. Both later items still have to change that path and the generation provenance next to it:

- `yx9v` applies replace/insert/delete on an open document, keeps unsaved typing, the cursor and a running generation, and marks the result as AI-written.
- `2zwj` turns regeneration into passage alternatives, makes undo of a regeneration restore the earlier text, and owns the lost-request cases already filed on `yx9v` (notes of 2026-10-17 and 2026-10-18). Those cases live in `app/src/editor/ai-segment.ts`, which is the only way generation changes the tree.

`yx9v`'s own 2026-12-22 note says `2zwj` owns the regeneration traps, but `yx9v` is not blocked on `2zwj`. Block `yx9v` on `2zwj` (so provenance is one story before agent marks reuse it), or the other way if the lead would rather land agent edits first. `m1ro` can stay parallel: it is a history screen over the log.

## Finding 3: Important: "one change per agent run" and "same transaction as the write" do not yet compose with the runner's per-call commits
Recommendation: fix now

Criterion 1 and `psh6` require every world write to land in the log in the same transaction, or neither lands. Decision 3 and `psh6` also require an agent run to be one change, however many records it touches. Criterion 9 and `cphx` then undo that one change.

The runner already commits each mutation in its own batch, with the session and step, and recovers by that rule (`docs/rebuild/story-agent.md` "Each call commits separately"; `app/src/agent/runner.ts` prepares the session and step records inside `executeStoryToolCall` so a failed story transaction publishes no answer). Holding one IndexedDB transaction across a multi-call run would break that recovery. Emitting one log change per tool call would make "one Undo" reverse only the last call.

`psh6` owns the change format and does not say how those two rules meet. Add one Done when line, or one seam in `architecture.md` that `psh6` must follow: a run (and a typing burst) may append parts under one change id across the existing per-call or per-save transactions; each transaction still records its own parts with its writes; a run that stops halfway is still one change, and undo reverses the parts that landed. Without that, `psh6` will either fight the runner or fail criterion 9.

## Finding 4: Important: mnhn drops worldcrafter-ey04, which belongs to an open mission whose Outcome still names snapshot retention
Recommendation: fix now

`mnhn`'s Done when says `retention.ts` goes and `worldcrafter-ey04` is dropped, citing decision 8. `ey04` is an open `needs-human` item of mission `worldcrafter-3z9j`, waiting on Sumeet to approve thinning. `3z9j`'s Outcome still includes "device-local snapshot retention", and `ji5d` (approved, same mission) still stores a losing sync document as a `sync_conflict` snapshot (`app/src/sync/client.ts`, `docs/rebuild/sync.md`). Decision 10 of this mission says a change that arrives by sync is recorded as coming from another device instead of those snapshots, and that work is out of scope here.

Decision 8 is right that this log should not thin itself. It does not let this mission close another mission's item, and it does not rewrite `3z9j` or the sync conflict path. Take the drop out of `mnhn`. Record that snapshots going away supersedes `ey04` and `3z9j`'s retention Outcome, and that `3z9j`'s lead drops `ey04`. Say in `mnhn` or decision 10 what happens to a `sync_conflict` snapshot already on disk: it becomes history in `x81a`, and a later sync overwrite is recorded as a change from another device even though sharing history is out of scope.

## Finding 5: Useful: psh6's "reading interface" sits in an item whose Scope forbids any screen
Recommendation: defer

`psh6` Done when asks for "a reading interface" that lists changes by world, document and paragraph without loading the whole log. Its Scope says "Out: any screen". `m1ro` and `0e3x` are the screens. Say this is the log query the later items call, so an implementer does not build a listing UI in the walking skeleton.

## Finding 6: Useful: cphx does not say where the Show and Undo line lives
Recommendation: defer

The Outcome and `cphx` want one quiet line after an agent run, with **Show** and **Undo**, still there after a reload. `DESIGN.md`'s Split Pane Rule allows only the Layers popover and the narrow-screen drawer as overlays over prose. Versions is a modal. Talk pages already hold the run.

Name the place: the talk page of that run is enough, and a gloss on a changed paragraph may link to it. A new overlay or a docked strip would need Sumeet. The Chromium trial then has something to open.
