---
schema: atelier.item
schema_version: 3
id: worldcrafter-oe4n
title: Say where a waiting Process review is, and list memberships with the people they join
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T05:51:36.478Z
---

## Goal

Taken from deferred finding worldcrafter-ipub/1-onkn.1, in .atelier/items/worldcrafter-ipub/reviews/1-onkn.md:

> Finding 1: Useful: exclusive refusal still tells the writer to open a saved story review after that list is gone
> Recommendation: defer
>
> **Case:** A writer starts Process while another exclusive run is pending or invalid, or a second Process in the same tab loses the exclusive race (`scratchpad-process.test.ts` asserts the details contain `"saved story review"`).
>
> **What breaks:** The Scratchpad no longer has a list of saved reviews. `proposals.ts` still refuses with "Open the saved story review and accept or decline it before another Process run. Unsupported reviews need a compatible app." The waiting set is on the Process menu (dot) and on Home as a row. For an unsupported record the second sentence still holds, and Home still lists waiting rows. They are not stuck; the sentence points at a list this item removed.
>
> **Required fix:** Point them at the Process menu or Home, or name the waiting review, instead of a saved list.

## Ready for review

## Scope
