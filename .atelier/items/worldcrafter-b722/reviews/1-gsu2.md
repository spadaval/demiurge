---
schema: atelier.review
schema_version: 3
round: 1
commit: 5257d3027e617ce801bab96765e6195c473f1b72
reviewers:
- thread:delegated-task:command%3Amcp%3Ac1ac6d59-c64b-481f-b2ad-616defa68bb1%3Adelegate-task%3Aef7f86d2-fbee-4ee1-a5ad-f8cfafaebdb4
model: null
verdict: approve
created_at: 2026-12-27T01:16:30.302Z
---

## Summary

**Complexity:** low, a two-file documentation and item-record edit with no code or workflow changes.
**Value:** medium, replaces a broken pointer to the retired `/agent-factory` skill in `AGENTS.md` with live `atelier guide` commands.
**Risk of merging it:** low, doc-only edit that is easy to revert if anything is off.

Checked:
- `git diff master...5257d3027e617ce801bab96765e6195c473f1b72` touches only `AGENTS.md` and `.atelier/items/worldcrafter-b722/item.md`, with no unrelated edits, private paths, or host names.
- `git grep -inE 'agent[ -]factory|skill' AGENTS.md` returns no matches; surrounding text is coherent and does not contradict the new pointer.
- Ran `atelier status`, `atelier guide`, `atelier guide role/implementer`, and `atelier guide role/reviewer` in the worktree; all succeed and match what `AGENTS.md` describes.
- Ran `atelier check`; all records validate. The repository has no `.github/workflows` and no PR or CI runs on this branch.

Could not check: did not run the app `[[merge_check]]` (`cd app && bun install --frozen-lockfile && bun run check`) since no code under `app/` changed; `atelier merge` runs it on merge.

## Finding 1: Useful: Nearby lines in Work Tracking still name retired conventions

Recommendation: defer

Pre-existing lines right below the edit in `AGENTS.md` still say `tick every Done when line` (current item records use `## Ready for review`) and describe planning on `master` with `atelier new`, `set` and `ready`. Not caused by this change and does not block merging it.
