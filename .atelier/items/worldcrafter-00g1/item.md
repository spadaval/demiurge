---
schema: atelier.item
schema_version: 3
id: worldcrafter-00g1
title: Fix four rare cases where the co-author's tools misplace a chapter or misreport an edit
status: open
mission: worldcrafter-9t1b
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:49:41.195Z
---

## Goal

Taken from deferred finding worldcrafter-saek/1-47ds.3, in .atelier/items/worldcrafter-saek/reviews/1-47ds.md:

> Finding 3: Useful: Deleting a passage with other versions via `editProse` inside `run` drops the closed-passage warning
> Recommendation: defer
>
> When `editProse` is called directly and deletes all paragraphs of a passage that has other versions, `app/src/agent/prose-tools.ts` (lines 757–761) warns the model so it can tell the writer that Undo brings them back (`docs/rebuild/story-agent.md`, "Editing prose"). When `editProse` runs inside `run`, `proseResults` in `app/src/agent/script.ts` (lines 267–286) builds fresh `lines` containing only `Wrote in the text of ${of}:` and written blocks, dropping that warning (and `answerOf` only gives `{ blocks }` to the script). Undo still restores the passage, so this is safe to defer.

## Ready for review

## Scope
