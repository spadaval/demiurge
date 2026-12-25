---
schema: atelier.item
schema_version: 3
id: worldcrafter-gdym
title: Wire verb-first living transitions onto Dossier and Event Editor, add Etudes view and lazy notes conversion
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-nxmx
- worldcrafter-31xw
- worldcrafter-8kq9
- worldcrafter-syza
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:40.224Z
---

## Goal

Bring Schema v2 and `worldStateAt` to life in the UI: wire **verb-first predicates** onto the Scroll-Driven Entity Dossier and Event Editor `"What changes here"`, ship the **Etudes view** and **Timeline/Event Etude filter**, and implement **lazy deterministic `notes`→Plate body conversion** on first edit.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §§4–5, [comp-dossier.html](../../missions/worldcrafter-4jvf/comp-dossier.html), and [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §5.

Owes mission criteria 7 and 8:
- Wire verb-first predicates (`obtained`/`lost` in `--good`/`--danger`, `joined`/`left`, `relocated to`, `worsened`/`recovered`, `learned` in `--time`, `pursuing`, directional `Relationship` `kind`/`inverseKind`, and `entered`/`resolved` Etude in `--arc`) onto Entity Dossier Era chapters and Event Editor `"What changes here"`—with zero `Key: Value`, `Holding:`, `always`, or competing `until X` / `from X` spam.
- Build the **Etudes view** occupying `Cast`'s former World lens slot (`Timeline`, `Etudes`, `Contradictions`) with World/Story scope and derived Active/Dormant/Ended filters, linked events/scenes/entities/drives/open questions, and an explicit home for orphan & colliding drives.
- Add the quiet **Etude filter** to the World Timeline header and Etude linking to the Event Editor.
- Implement lazy deterministic `notes` → Plate conversion on first prose edit of an entity with non-empty `notes` and no `documentId` (deterministic doc ID `doc:article:${ref.kind}:${ref.id}` and block IDs `blk:${docId}:${index}` inside one transaction so two offline devices editing the same entity converge cleanly during sync). Update `write` so `body` only writes when an entity has no prose yet (`editProse` edits existing prose).

## Ready for review

The lead refines the checkable list once `worldcrafter-nxmx`, `worldcrafter-31xw`, `worldcrafter-8kq9`, and `worldcrafter-syza` land. It must verify verb-first rendering on Dossiers and Event Editor (including directional `Relationship` inverse reading), Etudes view + Timeline filter, concurrent deterministic `notes`→Plate sync tests, `cd app && bun run check`, `bun run build`, and `bun run shots <dir>` on 4K and Z Fold.

## Scope

In: Verb-first Dossier & Event Editor transitions, Etudes view & route/lens, Timeline/Event Etude filter, lazy deterministic `notes`→Plate conversion, and `shots.ts` updates.
Out: Schema v2 records (`worldcrafter-jpmc`), resolver/agent wiring (`worldcrafter-nxmx`), and final assembled evals (`worldcrafter-pq2y`).
