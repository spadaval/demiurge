---
schema: atelier.item
schema_version: 3
id: worldcrafter-gdym
title: Wire verb-first living transitions onto Dossier and Event Editor, add Etudes view and lazy notes conversion
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-nxmx
- worldcrafter-31xw
- worldcrafter-8kq9
- worldcrafter-syza
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-gdym-r1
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

- [ ] Verb-first predicates (`obtained`/`lost` in `--good`/`--danger`, `joined`/`left`, `relocated to`, `worsened`/`recovered`/`<status>`, `learned` in `--time`, `pursuing`, directional `Relationship` `kind` on `from` / `inverseKind` on `to` or symmetric fallback, and `entered`/`resolved` Etude in `--arc`) render cleanly on Entity Dossier Era chapters (`article-page.tsx`/`dossier-model.ts`) and Event Editor `"What changes here"` (`event-changes.ts`/`event-editor.tsx`) — with zero `Key: Value`, `Holding:`, `always`, or competing `until X`/`from X` clutter. Covered by unit/app tests including directional `Relationship` inverse reading.
- [ ] **Etudes view** occupies `Cast`'s former World lens slot (`Timeline`, `Etudes`, `Contradictions` in `rail.tsx` / `router.tsx`), filterable by scope (`All`, `World`, `Story`) and derived state (`Active`, `Dormant`, `Ended`), displaying title, scope, story-time or scene span, derived status (`--arc` when active), linked events, linked scenes, involved entities, linked drives, open questions, and an explicit section for orphan & colliding drives, plus add/remove Etude & EtudeLink controls.
- [ ] Quiet **Etude filter** in the World Timeline header narrows the Era-grouped spine/table to events linked to a chosen Etude, and the Event Editor supports linking/unlinking Etudes on an event.
- [ ] **Lazy deterministic `notes`→Plate conversion:** on first prose edit of an entity with non-empty `notes` and `documentId === undefined`, creates the Plate document in the same transaction using deterministic IDs (`doc:article:${ref.kind}:${ref.id}` and block IDs `blk:${docId}:${index}`), sets `documentId`, and clears `notes` — verified by a concurrent two-device sync convergence test proving no duplicate documents are minted. Co-author `write` accepts `body` only when an entity has no prose document yet (`editProse` modifies existing prose), keeping combined prompt + tool schema chars `<= 14,000` (`eval-coauthor.ts --measure-only`).
- [ ] `DESIGN.md` and `app/scripts/shots.ts` are updated for verb-first Dossiers, Event Editor transitions, and the Etudes view.
- [ ] `cd app && bun run check:fast`, `bun run build`, `bun run shots /tmp/shots-gdym` (on 4K and Z Fold, visually inspecting Dossier, Event Editor, Timeline Etude filter, and Etudes view PNGs), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Verb-first Dossier & Event Editor transitions, Etudes view & route/lens, Timeline/Event Etude filter, lazy deterministic `notes`→Plate conversion, and `shots.ts` updates.
Out: Schema v2 records (`worldcrafter-jpmc`), resolver/agent wiring (`worldcrafter-nxmx`), and final assembled evals (`worldcrafter-pq2y`).
