---
schema: atelier.review
schema_version: 3
round: 2
commit: 23862454166c518a65dc95f616ca7c1f8fcb598d
reviewers:
- thread:delegated-task:command%3Amcp%3A2c437ae9-9b60-4f0c-919f-133ea1387cc3%3Adelegate-task%3A17843be4-13d3-47ba-bd5d-7edbf6873d37
model: Gemini 4 Neon
verdict: changes
created_at: 2026-12-23T03:16:48.716Z
---

## Summary

- **Complexity:** medium. Removing the pre-apply approval gate touches two story-tree items (`worldcrafter-gkw1`, `worldcrafter-acfb`) and wires them onto `worldcrafter-cphx`'s selective undo and `worldcrafter-n5hu`'s companion link records, crossing the seam between two open missions (`worldcrafter-n5hu` and `worldcrafter-cele`).
- **Value:** high. Matches Sumeet's 2026-12-22 direction ("easy reverts beats an approval flow in almost all circumstances") and removes an unnecessary review gate from bringing story-tree ideas into the world.
- **Risk of merging it:** medium. It is a plan amendment, so it is cheap to tighten now, but removing the approval step shifts all safety onto atomic apply, durable Undo reachability, deterministic overwrite reporting, and strict separation from Scratchpad Process's saved proposals.

The amendment is worth making and tightly scoped; no `Shrink:` or `Reject:` finding is warranted. Four gaps in the amended text would mislead implementers into breaking Scratchpad Process, losing Undo on navigation or reload, leaving overwrite disclosure to model prose, or silently dropping provenance links on partial undo.

Reviewed the amendment diff (`2d6935f1367d..23862454166c` across `.atelier/missions/worldcrafter-n5hu/{mission,decisions}.md` and `.atelier/items/worldcrafter-{gkw1,acfb}/item.md`) and the full mission plan at `23862454166c` against `worldcrafter-cele` (`mission.md`, `decisions.md`, `architecture.md`, `worldcrafter-psh6`, `worldcrafter-cphx`, `worldcrafter-m1ro`), `docs/rebuild/{story-proposals,story-trees}.md`, `app/src/agent/{proposals,proposal-plan}.ts`, `app/src/app/{story-review,story-reviews}.tsx`, `app/src/story/{store,commands,containers}.ts`, and `app/src/storage/types.ts`. Did not run `bun run check` or Chromium (plan-only change).

## Finding 1: Important: Reusing the saved proposal service leaks tree runs into Saved Reviews and blocks Scratchpad Process
Recommendation: fix now

`decisions.md` §5 says *"The whole set is still prepared and checked before any of it is written, so a failed or stopped request changes nothing. The saved proposal service can do that part,"* and `worldcrafter-gkw1` Scope says *"The staging in `docs/rebuild/story-proposals.md` already prepares and checks a whole set before writing it. Its review step isn't used here."* At the same time, the amendment deleted `worldcrafter-gkw1`'s older-build compatibility clause (*"Builds that don't know the new form show it as unsupported and leave it alone"*).

In `app/src/agent/proposals.ts`, `createProposalService().stage()` is coupled to durable `agentRecords` of `kind: "proposal"`:

- `stage()` writes a `kind: "proposal"` record (`state: "collecting"`) at step 0 (`proposals.ts:555-582`) and updates it to `state: "pending"` when complete (`:773-779`), before a separate `accept()` transaction runs.
- `proposalInventory()` (`:430-448`) scans every `kind: "proposal"` record and marks any record whose schema version or `offered` tools are outside `PROPOSAL_VERSION = 1` / `PROPOSAL_TOOLS` (which excludes tree-reading tools, `setArticleMetadata`, and scene placement) as `invalid`.
- Scratchpad Process runs with `spec.exclusive: true` (`:513-525`), which **refuses to start** whenever `proposalInventory()` finds *any* `invalid`, `collecting`, or `pending` `kind: "proposal"` record.
- `SavedStoryReviews` (`app/src/app/story-review.tsx:505-578`, mounted on World home and Scratchpad) displays every `kind: "proposal"` record and surfaces every `invalid` one as an alert banner.

If `worldcrafter-gkw1` or `worldcrafter-acfb` calls `proposals.ts`'s `stage()` (+ `accept()`), two things break in normal use:

1. A tree-to-world run interrupted by a tab close or reload while `collecting` (or between `stage` and `accept`) leaves a stuck `kind: "proposal"` record that shows up in `SavedStoryReviews` and **blocks Scratchpad Process** until the writer manually opens Saved Reviews and declines a review they were never meant to see. Even completed runs clutter `SavedStoryReviews` on World home and Scratchpad.
2. Extending `kind: "proposal"` with tree-reading tools, `setArticleMetadata`, or scene placement causes older builds opening a backup or synced world to flag those records as `invalid` in `proposalInventory()`, surfacing `Unavailable review` alerts and blocking Scratchpad Process there.

Clarify in `decisions.md` §5 and `worldcrafter-gkw1` Scope/Done when that tree-to-world and tree-to-scenes runs reuse pure planning/guard validation (`app/src/agent/proposal-plan.ts`) and `transactStory`, **not** `kind: "proposal"` records in `proposals.ts`. Keep the request and what the agent read in their own inert record kind (or in `requests`) so tree runs never appear in `SavedStoryReviews` and never affect Scratchpad Process's `exclusive` check on current or older builds.

## Finding 2: Important: The post-apply summary, Show, and Undo have no durable home on a story tree across navigation or reload
Recommendation: fix now

Before this amendment, the output of `worldcrafter-gkw1` and `worldcrafter-acfb` was a durable saved proposal that survived navigation and reload. Now the changes apply immediately, and the writer's safety net is *"says what it changed, and one Undo takes it all back"* (`mission.md` Outcome) with **Show**, **Undo**, and the overwrite/contradiction notes (`worldcrafter-gkw1` Done when lines 4–6; `worldcrafter-acfb` Done when lines 1 and 6).

In `worldcrafter-cphx`, Done when line 7 explicitly keeps that line durable by anchoring it *"in the conversation it came from ... It is still there after a reload"*, and Done when line 9 requires read-only tabs to show **Show** without **Undo**. Story trees intentionally have no conversation (`decisions.md` §1; `docs/rebuild/story-trees.md`). Moreover, `worldcrafter-gkw1` depends only on `worldcrafter-34g9` and `worldcrafter-cphx`—not on `worldcrafter-m1ro` (single-document history) or `worldcrafter-0e3x` (world history)—and even `worldcrafter-m1ro` only opens one document's history, not a multi-record tree import or its contradiction/overwrite summary.

In normal use, the first thing a writer does after the agent adds articles or planned scenes is click one of those articles or scenes to inspect it (leaving the tree page), or reload the tab. Under the current Done when lines, an implementer can keep the summary, **Show**, and **Undo** only in transient page state, making **Undo** and the contradiction/overwrite summary disappear as soon as the writer inspects what was created or reloads.

Add a Done when line to `worldcrafter-gkw1` (and apply it to `worldcrafter-acfb`) requiring the applied result—its summary, overwrite/contradiction notes, `changeId`, **Show**, and **Undo** (Show-only in a read-only tab)—to be stored durably with the request/tree and remain reachable on the tree page after navigating away to inspect created records and after reload.

## Finding 3: Important: Overwrite disclosure in worldcrafter-gkw1 is specified as agent behavior instead of a deterministic diff
Recommendation: fix now

The amendment adds to `worldcrafter-gkw1` Done when line 5: *"The agent checks for existing articles by name and alias and updates them instead of making duplicates. It never overwrites what the writer wrote in a field without saying so in the summary."*

Because the pre-apply review panel is gone, this line is what prevents silent overwrites of existing article text. As written, *"It"* refers to *"The agent"*, which lets an implementer satisfy the line with a prompt instruction and a cooperative stub-model fixture—yet a real model can and will overwrite an existing `summary`, `notes`, or `name` without mentioning it in its prose reply. In addition, story records do not carry per-field authorship (only `worldcrafter-psh6`'s log records who last wrote a field), so *"what the writer wrote in a field"* is ambiguous unless defined as any existing non-empty field value that was replaced or cleared.

Meanwhile, `app/src/agent/proposal-plan.ts`'s `effects()` already computes exact canonical `before` and `after` values for every touched field before commit. Reword `worldcrafter-gkw1` Done when line 5 so the app—not the model's prose—deterministically derives every replaced or cleared existing field from the canonical before/after effects and lists it in the summary (and test it with a stub model that overwrites an existing field without mentioning it in its reply).

## Finding 4: Important: Partial undo removes provenance links for records that later work kept
Recommendation: fix now

`decisions.md` §9 states unconditionally: *"Undoing the change removes its links too."* `worldcrafter-gkw1` Done when line 4 states: *"One Undo reverses the whole request, links included, and keeps later work (worldcrafter-cphx)."*

Under `worldcrafter-cele/decisions.md` §4 and `worldcrafter-cphx`, undo reverts each part only if it still matches what the change wrote and nothing later depends on it; otherwise the newer record stays. Suppose a tree-to-world request creates Article A and Article B along with companion link records `link(A -> N1)` and `link(B -> N2)` in `treeRecords` in one change `C`. The writer then edits Article A (or adds a scene referencing Article A) and clicks **Undo** on `C`:

- `worldcrafter-cphx` keeps Article A and deletes Article B.
- Because `link(A -> N1)` is a separate record in `treeRecords` that was never edited after `C`—and `storyFromRecords` (`app/src/story/store.ts:280-296`) does not check `treeRecords`—generic part-by-part undo in `worldcrafter-cphx` deletes `link(A -> N1)` even though Article A stayed in the world (and in a one-article import, Undo keeps the edited article while silently deleting its `"From story tree"` link).

This sits directly inside the *"keeps later work"* partial-undo case required by Mission criterion 5, `worldcrafter-gkw1`, and `worldcrafter-acfb`, and crosses the seam into `worldcrafter-cphx` (which lands before `worldcrafter-gkw1`). Specify in `decisions.md` §9 and `worldcrafter-gkw1` that on a partial undo, a companion link record is removed only when its target record's change was actually undone (staying when later work kept the created or updated record), and note the hook/check `worldcrafter-gkw1` needs with `worldcrafter-cphx` so the link and its target record stay in sync.
