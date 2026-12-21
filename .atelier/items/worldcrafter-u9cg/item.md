---
schema: atelier.item
schema_version: 3
id: worldcrafter-u9cg
title: Restore removed writing from Trash without exposing it in Drafts
status: building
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
implementers:
- thread:delegated-task:command%3Amcp%3A41af6a53-5dd6-4c1e-821f-1e49fc93284a%3Adelegate-task%3A41c85886-8cfd-431f-a642-47eac8105bee
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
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
- [ ] Offer clear, cancellable Move to Trash actions for all Wiki article kinds, planned and written scenes and loose drafts. Check reader mode. Settle affected title, first-prose and shared page edits or refuse removal with a reachable retry or discard action. Verify a failed article summary save cannot leave an inaccessible draft blocking departure or checkout.
- [ ] Protect against concurrent generation, Talk turns, pending Talk writes and other in-flight bible edits. Allow the removal command itself. Test a simultaneous edit and an ordinary successful removal.
- [ ] Suspend or close affected sheet editors and document tabs across panes before commit, including held sessions. No stale editor may accept writing if the subsequent refresh stalls or fails. Roll back a failed removal with tabs, content, editing and focus restored.
- [ ] Restore one identity through typed commands. Exercise a stale list, repeated clicks, remote changes, retry, reload and late-arriving prose. Preserve current prose, ownership, suspended references and placement. No edits to unrelated or newly changed records.
- [ ] Check stale links, Drafts, recents, folder and container pages, lookup and model context while removed and after restore. Exclude Scratchpad and owned prose from loose actions. Keep world recovery separate.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Use per-identity markers and the existing removal guard. No live preview of removed prose, empty-Trash action, purge, folder removal redesign or world deletion.
