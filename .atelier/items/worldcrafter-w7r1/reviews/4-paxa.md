---
schema: atelier.review
schema_version: 3
round: 4
commit: 1e54cc907b4d5a9b3e4c0c04829ce28a0db9ddd5
reviewers:
- thread:delegated-task:command%3Amcp%3A04976b19-4cbe-4581-a0bc-8971ea631e20%3Adelegate-task%3Aa573c135-8317-4d1e-94f3-44bcfb519582
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-16T04:57:57.377Z
---

## Summary

Reviewed the changes since round 3 in `5bc62905f31326b3a3f2c0b8e01543edd7475896` against the submitted head `1e54cc907b4d5a9b3e4c0c04829ce28a0db9ddd5`. Checked saved-reading assignment creation, copying, updates and restoration; beat deletion; passage history transitions; inline node operation tracking; and the eight new regressions. Both carried findings are fixed. Found no new blocking issue.

Independently ran `bun run check` in `app`: typecheck and Biome passed, followed by 2,101 passing tests across 110 files. `git diff --check master...1e54cc907b4d5a9b3e4c0c04829ce28a0db9ddd5` passed. Also ran 38 temporary Bun probes using real document sessions, the passage controller and memory storage. All passed. They cover multi-paragraph, linked and mixed-mark HTML paste outside inline readings at four positions, with and without undo/redo, then save/reopen, Original restoration and return to the alternative; wrapping and unwrapping links; and active or never-active copies across changed paragraph boundaries with distinct beats or an unanchored paragraph, including undo/redo and reopening. Removed the temporary probe file after checking the results.

This round concentrates on passage integrity and the reported fixes, with spot checks of the shell cache, context bounds and provider transport. I did not repeat the production build, browser/offline flows, live-provider checks or deployment, and make no new verification claim about them.

## Finding 1: Important: branching across beats silently assigns the whole passage to the first beat
Recommendation: fix now
Was: 3-aimn.2
Response: fixed in 5bc62905f31326b3a3f2c0b8e01543edd7475896
Now: fixed

Each saved block reading now retains its own per-paragraph assignments, including copies that have never been active. Switching uses that mapping regardless of the current paragraph count, and outgoing readings retain their current mapping. Undo and redo replay the assignments together with the prose, including revisions that share paragraph IDs. Restoration filters deleted beats. The new regressions and independent probes cover the reported equal-count and inactive-copy failures, anchored/unanchored mixtures, persistence and history replay.

## Finding 2: Important: rich-text paste makes an inline alternative unrestorable
Recommendation: fix now
Was: 3-aimn.3
Response: fixed in 5bc62905f31326b3a3f2c0b8e01543edd7475896
Now: fixed

Inline tracking now accounts for inserted and removed text-bearing nodes as well as text operations, using the block text and offsets before the operation. Version replacement and its history replay suppress those internal node edits and apply their explicit range transition once. The new regressions cover formatted paste before and over a reading, with undo/redo, reopening, restoration and return to the pasted reading. The additional paste and link-formatting probes passed while retaining the exact-span identity check.
