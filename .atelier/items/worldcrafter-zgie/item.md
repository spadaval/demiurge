---
schema: atelier.item
schema_version: 3
id: worldcrafter-zgie
title: Keep a deleted record's last contents, so a deletion merges like any other change
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T03:56:08.814Z
---

## Goal

Taken from deferred finding worldcrafter-tpzx/3-0mi6.5, in .atelier/items/worldcrafter-tpzx/reviews/3-0mi6.md:

> Finding 5: Useful: Undoing the deletion of one paragraph, alternative or beat puts the old text over another device's edit
> Recommendation: defer
>
> A types in a paragraph and deletes that paragraph, B edits it and syncs first, A syncs and undoes its deletion. B's text is gone on every device and the conflict offers only "gone", on both storages. It loses text, and is deferred only because the lead is replacing how deletions are stored. That item needs a test for it, since a mark on deleted records doesn't cover a part of one. A fix for finding 4 that goes part by part may settle it too.

## Ready for review

## Scope
