---
schema: atelier.review
schema_version: 3
round: 1
commit: 9feed6270d5f2ad6fb48687f4d968816f8c680bd
reviewers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A82099bb6-4901-42f9-80d8-458367ac299e
model: null
verdict: approve
created_at: 2026-12-23T10:01:39.876Z
---

## Summary

### Sizing

- **Complexity:** high — a new pair of story-agent tools, a block-ID edit applier with note-aware word diff, a session `shownProse` contract, beat/alternative follow-up, and a mark overlay derived from the log.
- **Value:** high — this is the mission's way for the agent to change existing prose, and the Outcome needs it.
- **Risk of merging it:** medium — it writes under open editors, but through `Workspace.writeOutside`, with stale hashes, a single run change, and Undo as the way back. Failures show. Prose is not silently dropped in the cases the tests cover.

Reviewed `master...9feed6270d5f2ad6fb48687f4d968816f8c680bd` against the Goal, every Done when line, decision 11, Boundary 3 entry point 2, and `docs/rebuild/story-agent.md` / `history.md`.

What I checked and how:
- Read `app/src/agent/prose-tools.ts` (refusals, one-batch save, `shownProse`, `loadStoryInQueue`), `app/src/content/block-edits.ts` and `inlines.ts`, `editBeats` / `editBranches` / `followBlocks` in `app/src/app/passages-model.ts`, `app/src/undo/agent-marks.ts`, the mark UI (`agent-mark-view.tsx`, `agent-marks.css`, `agent-marks.ts`), runner/prompt wiring, `Workspace.writeOutside` / `DocumentSession.hold`, and the docs (`PRODUCT.md`, `DESIGN.md`, `story-agent.md`, `history.md`, `data-model-boundaries.md`).
- Checked the choices in the report: quote-from-message, notes left on delete, Original kept when an alternative is edited, grey rule vs vermilion, Ctrl+Z vs the turn line, dismissals as agent records with no copied log text.
- Ran in this checkout at `9feed627`: `cd app && bun run check` — `tsc --noEmit` and `biome check` passed; **4,942 pass, 0 fail**. That includes `prose-tools.test.ts` (memory and IndexedDB), `block-edits.test.ts`, `run-change.app.test.tsx` (marks, dismiss, open the request, Undo under an open scene), and the three-scene undo after the writer edited one.

Could not check: a live model, physical touch or Safari, a speaker's cue beside a mark, or a fresh `bun run check:undo` Chromium pass (the script and CSS match DESIGN.md's 960px / 44px rules; I did not rebuild `dist/` or launch Chrome).

The Done when lines hold in the scripted tests. The change is worth its size. Two gaps in how alternatives and beats follow a delete or an insert next to an AI segment do not block the merge.

## Finding 1: Useful: Deleting every paragraph of a passage alternative leaves the branch pointing at missing IDs

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Fixed before merge in 8c202b9d: an edit that deletes all of a passage's text closes the passage

`editBranches` (`app/src/app/passages-model.ts`) updates a blocks branch only when `blockRun(after, followBlocks(...))` still finds a consecutive run. `followBlocks` returns the original IDs when that list would be empty, so a delete of every block in the scope takes the `if (!run) return branch` path and does not set `any`. If nothing else in the annotation changed, the branches record is not rewritten.

The page no longer has those IDs. Outline still lists the branch (`passages.tsx` maps `state.branches`). `applyBlockSwitch` then fails with `separated`, so the writer cannot switch to the kept Original or another version. Undo of the agent's turn brings the paragraphs back and the switch works again. The other readings are still in the annotation; they are not on the page.

This is the case "cut these two paragraphs" when they are the whole alternative. Untouched alternatives stay attached, which is what the Done when line asks. Repair: when `followBlocks` is empty, still save the branch (or drop it from the page) so Restore original can put the kept reading back without first undoing the agent.

## Finding 2: Useful: A paragraph inserted inside or after an AI segment does not take the beat of the text it follows

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Fixed before merge in 8c202b9d: an inserted paragraph takes its neighbour's beat

`editBeats` walks only top-level blocks in `after`. A new paragraph inside an AI segment is never seen, so it gets no anchor. An insert after the last child of a segment is placed after the segment (`block-edits.ts`); the walk then sets `beat` from `anchors[segmentId]`, which is usually missing, and the new top-level paragraph is stored with `null`.

Typing into ordinary paragraphs does assign the previous block's beat, and the test "beats, alternatives, citations and passages stay" covers that path. Ready AI segments are in normal use after a generation. A later beat outline will not list the new paragraph with the generated passage. The prose itself is the text that was asked for.
