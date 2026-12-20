---
schema: atelier.item
schema_version: 3
id: worldcrafter-u9cg
title: Restore removed writing from Trash without exposing it in Drafts
status: open
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-2kjt
- worldcrafter-3oqu
- worldcrafter-22q8
- worldcrafter-z98y
- worldcrafter-x5h8
- worldcrafter-5cci
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:32.867Z
---

## Goal

Give writers a visible way to undo removal of an article, a scene or an unattached draft.

## Done when

- [ ] Add a permanent Trash link in the workspace utilities alongside Settings and Versions, reachable by keyboard and in the drawer even when Trash is empty. Remove a scene, close the Trash tab, reload and recover it from this link without entering a URL.
- [ ] Give the Trash sheet stable saved tabs and show each record’s kind, title and availability. Cover empty, loading, unavailable and failure states. Show missing owners honestly. Never open a hidden editor. Keep ordinary readers on the active view.
- [ ] Offer clear, cancellable Move to Trash actions for all Wiki article kinds, planned and written scenes and loose drafts. Verify guards for generation, pending titles, failed saves, unresolved first prose, reader mode and another pane. Restore open work if removal fails.
- [ ] Restore one identity through typed commands. Exercise a stale list, repeated clicks, remote changes, retry, reload and late-arriving prose. Preserve current prose, ownership, suspended references and placement. No edits to unrelated or newly changed records.
- [ ] Check stale links, Drafts, recents, folder and container pages, lookup and model context while removed and after restore. Exclude Scratchpad and owned prose from loose actions. Keep world recovery separate.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Use per-identity markers and the existing removal guard. No live preview of removed prose, empty-Trash action, purge, folder removal redesign or world deletion.
