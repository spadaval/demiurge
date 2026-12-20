---
schema: atelier.item
schema_version: 3
id: worldcrafter-vuq8
title: Give the World Scratchpad an isolated owner through save and restore
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afc86e297-e6b4-4ac0-9397-808cacf0c780
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.174Z
---

## Goal

Keep one autosaved World Scratchpad outside ordinary drafts and automatic model context.

## Done when

- [x] Create lazily under the reserved document ID in decisions.md. Test concurrent offline creation, conflicting legacy document IDs, conflict snapshots, partial sync, direct routes and stale tabs.
- [x] Prove unique ownership, recovery after failed writes, sync record coverage, JSON and history round trips and exclusion from active manuscript and model inputs.

## Scope

Include route, tab, Drafts, owner and request-builder guards. No Process or discussion UI.


## Report

The World Scratchpad now keeps raw ideas out of ordinary drafts and automatic model requests. Its sidebar link opens one Plate editor per world. Opening or focusing a blank pad creates nothing. The first content edit commits `demiurge:world-scratchpad` and its singleton `scratchpad` owner in one batch, then hands the same editor to normal document autosave and recovery snapshots. Failed first writes and handoffs keep the writing in memory and in workspace departure guards. Split panes share the editor and mirror it elsewhere.

A `purpose: world-scratchpad` document marker distinguishes a real offline pad from unrelated legacy prose at the same ID. Owner-only and document-only arrivals remain unknown ownership. A late owner cannot claim an unmarked document. Creation refuses existing prose, legacy world entries and scene/article owners. New scene, article, legacy outline and world-entry attachments refuse the reserved ID. New workspace holds and held-session saves recheck ownership; ownership refusal is distinct from a storage outage, so it does not reopen the database.

Reserved IDs stay out of Drafts, manuscript prose and Wiki migration/reconciliation. Old document routes and legacy/split saved tabs open the Scratchpad sheet. Scene prose reads, legacy context before and after Wiki preparation, invalid-bible fallback, direct request assembly, generation resend/regeneration and bookkeeping all quarantine it. Existing conflicting records remain intact for backup and repair.

Two genuine offline pads converge through the existing conflict snapshot. A pad versus unrelated reserved-ID prose stops sync before either is replaced. The Worker also rejects purpose changes at a current revision, protecting the server copy against older editors that omit the marker. The in-process Worker tests cover both sync orders and a racing stale push; no live service was used.

Validation:

- `bun run check` in `app` passes TypeScript, Biome and all 2,355 tests across 125 files.
- Memory and IndexedDB tests cover atomic creation/refusal, failure recovery, partial ownership and JSON round trips. Git checkpoint restore keeps the owner, purpose, prose and conflict snapshot together.
- Added app tests cover first-edit handoff, direct routes, orphan quarantine and one editor across panes at 400, 860 and 1600px. The existing sheet styles supply the phone layout.
- The lighthouse TypeScript fixture and sync tests cover every current story record kind. The historical JSON, document fixtures and bundle remain unchanged.
- `git diff --check`, the staged diff, `atelier check` and `atelier check --staged` were checked before committing.

Limits: reserved-ID collisions require backups and explicit repair; the app does not rename or combine unrelated prose. New Scratchpad backups contain an additive owner kind and document purpose that old builds must refuse rather than discard. Live cross-device sync, device-wipe recovery and visual taste were not tested. The owner should judge the reused sheet/sidebar styling; no browser or dev server was started. No Process, discussion UI or overview redesign was added. The lead owns independent review and landing.

Exact reviewer task:

Review `worldcrafter-vuq8` independently with Gemini 4 Neon. Run `atelier status`, read `AGENTS.md`, run `atelier review worldcrafter-vuq8`, and read the item, the `worldcrafter-o2wm` mission and its decisions. Inspect the submitted diff and fact-check the report. Reproduce reserved-ID quarantine in Drafts, direct routes and legacy/split saved tabs; stale scene links through `storedProse`; valid legacy context before/after `prepareWiki` and through invalid-bible fallback; new attachments and stale held-session saves; two real offline pads with a conflict snapshot; pad-versus-legacy collisions in both sync orders, stale pushes and current revisions; partial owner arrivals, first-write/snapshot failures, JSON/history restore and all-record-kind sync. Confirm unrelated prose survives and no Scratchpad bytes reach automatic model requests or a stale generation resend. Run `bun run check` in `app` and Atelier checks. Record actionable findings and an Atelier verdict. Do not push, merge, deploy, delegate or close backlog items. The lead handles fixes and landing.
