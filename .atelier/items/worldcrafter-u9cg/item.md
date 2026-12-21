---
schema: atelier.item
schema_version: 3
id: worldcrafter-u9cg
title: Restore removed writing from Trash without exposing it in Drafts
status: changes_requested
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

- [x] Add a permanent Trash link in the workspace utilities alongside Settings and Versions, reachable by keyboard and in the drawer even when Trash is empty. Remove a scene, close the Trash tab, reload and recover it from this link without entering a URL.
- [x] Give the Trash sheet stable saved tabs and show each record’s kind, title and availability. Cover empty, loading, unavailable and failure states. Show missing owners honestly. Never open a hidden editor. Keep ordinary readers on the active view.
- [x] Offer clear, cancellable Move to Trash actions for all Wiki article kinds, planned and written scenes and loose drafts. Check reader mode. Settle affected title, first-prose and shared page edits or refuse removal with a reachable retry or discard action. Verify a failed article summary save cannot leave an inaccessible draft blocking departure or checkout.
- [x] Protect against concurrent generation, Talk turns, pending Talk writes and other in-flight bible edits. Allow the removal command itself. Test a simultaneous edit and an ordinary successful removal.
- [x] Suspend or close affected sheet editors and document tabs across panes before commit, including held sessions. No stale editor may accept writing if the subsequent refresh stalls or fails. Roll back a failed removal with tabs, content, editing and focus restored.
- [x] Restore one identity through typed commands. Exercise a stale list, repeated clicks, remote changes, retry, reload and late-arriving prose. Preserve current prose, ownership, suspended references and placement. No edits to unrelated or newly changed records.
- [x] Check stale links, Drafts, recents, folder and container pages, lookup and model context while removed and after restore. Exclude Scratchpad and owned prose from loose actions. Keep world recovery separate.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Use per-identity markers and the existing removal guard. No live preview of removed prose, empty-Trash action, purge, folder removal redesign or world deletion.

## Report

Writers can undo removal in the notice or reopen Trash from workspace controls after closing the tab. The list reads marker identities and titles without opening prose. Missing owners wait for sync. Restore checks current storage and changes only the requested marker. A read-only tab can browse the list. No purge or world removal changes.

An article sheet can still hold the editor after its document tab closes. The removal guard now suspends affected editors and fields across panes, flushes writing and checks the stored links again. Failed writes leave the same tabs and editors available. A slow or failed read after commit keeps the stale editor from accepting more words. The guard checks affected field drafts and competing work without counting its own command. A scene's pending first link cannot offer removal as a loose draft.

In isolated Chromium worlds at 320, 860 and 1,400px, used the keyboard to cancel, confirm, open Trash, close the tab, reload and restore each of a written scene, plan, person, organisation, object, place and loose draft. All 21 cycles matched every original story and document record, including the three existing markers. Only the loose draft returned to Drafts. The first reload had added a spurious migration record for the removed scene. Wiki migration now skips hidden documents without recording them as migrated. The regression also covers a late legacy entry.

At all three widths, held the read after removing an open article, refused a failed summary's removal and aborted a marker write with a kept article and active document preview. No stale typing reached storage, the summary stayed reachable, and rollback preserved selection of the preview and focus on retry. Checked stale links and active lists with nine markers, partial records and late prose. App tests cover reader tabs, concurrent edits, held sessions, retry, stale restore, active lookup and model context.

In app, bun run check passed TypeScript, Biome and 2,562 tests across 132 files. The browser fixtures simulate storage failures and missing records. Physical phones, live sync and deployed service workers remain unverified. The density of the mobile list and prominence of removal controls remain visual judgments.

### First review follow-up

All three findings reproduced. A failed read could leave the article locked after a restore elsewhere. The hold now distinguishes the potentially old reading at commit from each subsequent successful read. The story store serializes reads with removal. Seeing the active identity again releases the old editor and stops suspending new sessions, even if the views never saw the marker.

The Wiki confirmation now follows live title, summary and plan drafts. A repeated save failure shows its reason in place even with the article closed. Saving or discarding clears the warning and returns focus to Try again. Escape stays inside the confirmation while removal runs, so an aborted write still has a focus target and a visible retry.

At 320, 860 and 1,400px in Chromium, blocked the reads after moving Ivo to Trash, simulated a restore by removing only his marker in an isolated test database, then used Try again. Verified that a new sentence committed to the same document alongside the original. Also held a summary retry, failed it again, saved from the confirmation, and pressed Escape during a separate removal that failed. Recovery controls fit the drawer and kept keyboard focus. All 21 reload and restore cycles and the earlier failure and visibility checks passed again. The full app check passed TypeScript, Biome and 2,565 tests across 132 files.

### Responses

- 1-ey5m.1: fixed in cb860afe4ab732cd6545df52ca99c81a34ea9c88
- 1-ey5m.2: fixed in cb860afe4ab732cd6545df52ca99c81a34ea9c88
