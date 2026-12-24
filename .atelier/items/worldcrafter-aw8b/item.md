---
schema: atelier.item
schema_version: 3
id: worldcrafter-aw8b
title: Finish the edges of sync a first trial can do without
status: open
mission: worldcrafter-ezlm
labels: []
priority: medium
blocked_by:
- worldcrafter-avfl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T05:56:54.675Z
---

## Goal

Sync handles the cases a first trial can do without. These lines left worldcrafter-avfl on 2026-12-24 so that Sumeet could try sync sooner. Do this item only if the trial in worldcrafter-zcsu says sync is worth keeping.

## Done when

- [ ] A read-only tab shows the sync status.
- [ ] When changes arrive in an open scene or article, the cursor stays where its text survives.
- [ ] World entries, titles, scene plans, discussions, Trash and story trees show what arrived without a reload. The status says what applying is waiting for.
- [ ] A discussion started on another device can go on here before its agent session has arrived (decision 10).
- [ ] Conflicts are marked where they are in the text, and each names the devices. Going on typing in the paragraph leaves the conflict listed, tested with a writer who is typing there when it arrives.
- [ ] A device whose storage was cleared, a copied browser profile and an expired sign-in each lead to a tested message and a way on.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe sync.
- [ ] The random runs see a text lost from a deleted paragraph, beat or alternative (finding `1-ihoq.2` of worldcrafter-zgie).
- [ ] When both devices write the first text of the same World article before syncing, the clash shows both texts and links both to the article. Today both sides read "This can't be shown as text" (worldcrafter-avfl's round 1 review, finding 2).
- [ ] `cd app && bun run check` passes.

## Scope

Out: other versions (worldcrafter-9xrl), requests and sessions (worldcrafter-qzzq), history from other devices (worldcrafter-m2op).
