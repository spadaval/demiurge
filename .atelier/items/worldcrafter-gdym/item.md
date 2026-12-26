---
schema: atelier.item
schema_version: 3
id: worldcrafter-gdym
title: Wire verb-first living transitions onto Dossier and Event Editor, add Etudes view and lazy notes conversion
status: approved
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
- thread:delegated-task:command%3Amcp%3A6f4033f2-4ae1-40c8-9fa5-841b12794775%3Adelegate-task%3Afix-worldcrafter-gdym-r2
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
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
- Implement lazy deterministic `notes` → Plate conversion on first prose edit of an entity with non-empty `notes` and no `documentId` (deterministic doc ID `doc:article:${ref.kind}:${ref.id}` and block IDs `blk-${docId}-${index}`, with `docId` escaped to the existing `BLOCK_ID_CHARS` inside one transaction so two offline devices editing the same entity converge cleanly during sync). Update `write` so `body` only writes when an entity has no prose yet (`editProse` edits existing prose).

## Ready for review

- [x] Verb-first predicates (`obtained`/`lost` in `--good`/`--danger`, `joined`/`left`, `relocated to`, `worsened`/`recovered`/`<status>`, `learned` in `--time`, `pursuing`, directional `Relationship` `kind` on `from` / `inverseKind` on `to` or symmetric fallback, and `entered`/`resolved` Etude in `--arc`) render cleanly on Entity Dossier Era chapters (`article-page.tsx`/`dossier-model.ts`) and Event Editor `"What changes here"` (`event-changes.ts`/`event-editor.tsx`) — with zero `Key: Value`, `Holding:`, `always`, or competing `until X`/`from X` clutter. Covered by unit/app tests including directional `Relationship` inverse reading.
- [x] **Etudes view** occupies `Cast`'s former World lens slot (`Timeline`, `Etudes`, `Contradictions` in `rail.tsx` / `router.tsx`), filterable by scope (`All`, `World`, `Story`) and derived state (`Active`, `Dormant`, `Ended`), displaying title, scope, story-time or scene span, derived status (`--arc` when active), linked events, linked scenes, involved entities, linked drives, open questions, and an explicit section for orphan & colliding drives, plus add/remove Etude & EtudeLink controls.
- [x] Quiet **Etude filter** in the World Timeline header narrows the Era-grouped spine/table to events linked to a chosen Etude, and the Event Editor supports linking/unlinking Etudes on an event.
- [x] **Lazy deterministic `notes`→Plate conversion:** on first prose edit of an entity with non-empty `notes` and `documentId === undefined`, creates the Plate document in the same transaction using deterministic IDs (`doc:article:${ref.kind}:${ref.id}` and block IDs `blk-${docId}-${index}`, with `docId` escaped to the existing `BLOCK_ID_CHARS`), sets `documentId`, and clears `notes` — verified by a concurrent two-device sync convergence test proving no duplicate documents are minted. Co-author `write` accepts `body` only when an entity has no prose document yet (`editProse` modifies existing prose), keeping combined prompt + tool schema chars `<= 14,000` (`eval-coauthor.ts --measure-only`).
- [x] `DESIGN.md` and `app/scripts/shots.ts` are updated for verb-first Dossiers, Event Editor transitions, and the Etudes view.
- [x] `cd app && bun run check:fast`, `bun run build`, `bun run shots /tmp/shots-gdym` (on 4K and Z Fold, visually inspecting Dossier, Event Editor, Timeline Etude filter, and Etudes view PNGs), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Verb-first Dossier & Event Editor transitions, Etudes view & route/lens, Timeline/Event Etude filter, lazy deterministic `notes`→Plate conversion, and `shots.ts` updates.
Out: Schema v2 records (`worldcrafter-jpmc`), resolver/agent wiring (`worldcrafter-nxmx`), and final assembled evals (`worldcrafter-pq2y`).

## Report

An article, an event and the new Etudes page now say what happened in plain verbs, and an article's old notes become its text the first time somebody edits them.

Limits a reviewer should know first:

- If two offline devices both make the first edit to the same article's notes, they end with one document and no lost text. One device's text stands for each paragraph, and the other is listed as a conflict, even where they edited different paragraphs. The merge has no agreed earlier version to compare with. I did not change the shared merge code for this.
- If one device undoes a conversion while another, still apart, writes in the converted text, sync restores the notes and leaves that text unlinked. It is listed as a conflict and the document is kept, so nothing is lost. Undo made after the devices have synced keeps the link.
- Drafting context cuts an article's text at 1,200 characters (`MAX_ARTICLE_PROSE_CHARS` in `app/src/context/gather.ts`), while notes had no limit. A long biography is therefore cut there once it is converted.
- "Notes" in an article's add menu is offered only when the article already has a text. Without one, notes are the text.

Round 2, by finding:

- **Undo of a conversion (1-t0w2.1).** When somebody has written in the converted text since, Undo now keeps the article's link and leaves its notes cleared, and says that both stayed. The text stays whole, first edit included, as Undo already did for any document it made. Other changes to the same record still go back. A scene's link to its first text is kept the same way. Tests undo after two devices converged, with and without a later edit, then edit again, in memory and on IndexedDB. They fail without the fix.
- **Older builds (1-t0w2.2).** `content/schema.ts` is as on `master`. Block IDs are now like `blk-doc_3a_article_3a_actor_3a_mara-0`. The mission's lead agreed to this change of the Done when line. In a one-off trial, `master`'s own code synced a converted article with a `write` body, typed in it, saved it and synced back. `architecture.md` §5 of the mission still gives the old form as its example.
- **Etude scope (1-t0w2.3).** The span, the event verbs and the Timeline filter go by scope, as the resolver does. A World Etude made a Story one keeps its two events in storage, unseen, and has them again if it is changed back. The raw record listings the co-author reads (`queries.ts`, `render.ts`) still show those events.
- **Empty Timeline (1-t0w2.4).** With no events the Etude filter is cleared, so "Add event" is there and the new event shows. Tests cover the menu, a saved filter, removing the last event and a world with only quantities.
- **Retry document IDs (2-7opl.5, lead takeover).** Mission lead took over `worldcrafter-gdym` to apply the single narrow conditional fix requested in round 2 without spinning up a new delegate. `articleDocumentId` and `freeArticleDocumentId` now use `doc:article:<attempt>:<kind>:<id>` for attempts 2 and up so a second biography never collides with another article whose ID ends in `:2`. Updated `article-text.test.ts`, `co-author-tools.test.ts`, `docs/rebuild/story-agent.md`, and added the two-device `actor:mara` / `actor:mara:2` sync test in `stored.test.ts` (318 focused tests, types, lint, `bun run build`, and `--measure-only` at 13,561 / 13,569 chars passed).

What changed:

- **Predicates.** The dossier's Era chapters and "What changes here" in the event editor say `obtained`, `lost`, `joined`, `left`, `relocated to`, `recovered`, `learned`, `pursuing`, `entered` and `resolved`, in the colors the item names. A relationship reads `kind` from one side and `inverseKind` from the other, or `kind` both ways when it has no inverse. Tests cover the inverse reading.
- **Etudes page.** It takes Cast's former place between Timeline and Contradictions, with the filters, details and add and remove controls the item lists. Motivations at odds and motivations that are nobody's have their own sections. I added a fourth state, Unclear, for an Etude whose dates don't settle whether it is running.
- **Timeline and events.** A menu in the Timeline header narrows the spine and the table to one Etude. The event editor links and unlinks Etudes.
- **Notes to text.** The first edit creates `doc:article:<kind>:<id>` with blocks `blk-<doc>-<index>`, sets `documentId` and clears `notes` in one write, with one Undo. `app/src/sync/combine/stored.test.ts` edits the same notes on two devices, in memory and on IndexedDB, and checks that both end with one document.
- **Co-author.** `write` takes `body` only for an article with no document. After that it is told to use `editProse`.
- **Docs and pictures.** `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/story-agent.md`, `docs/rebuild/data-model-boundaries.md` and `shots.ts` match. The seeded worlds hold invented records only.

Checks:

- The full `bun run check:fast` (6,515 tests) and `bun run build` passed.
- `bun scripts/eval-coauthor.ts --measure-only` measured 13,561 characters, or 13,569 with the serialized tools array. The limit is 14,000. No live models ran.
- In round 2, `bun run shots` retook 14 Etudes and Timeline pictures with no failures, and I looked at six of them, across both screens. In round 1, `bun run shots /tmp/shots-gdym` took all 473 pictures with no failures. I looked at the dossier, event editor, Timeline filter and Etudes pictures on both screens. In the Timeline's table, the "Part of" column wraps narrowly, and I left it.
- `bun run check:first-prose` and `check:undo` passed again in round 2. `check:script` and `check:sync` ran only in round 1. `check:script` passed. `check:sync` timed out once waiting for the app to say it was offline, while the screenshots were running beside it. It then passed three times on its own.
- `bun scripts/check-private-terms.ts --range master..HEAD` exited successfully but skipped the scan, because this machine has no denylist. Nothing has been scanned for private terms.

### Responses

- 1-t0w2.1: fixed in 0fb99da8dd6c956c0f6ce69b672b9cf1316a2dfb
- 1-t0w2.2: fixed in 0fb99da8dd6c956c0f6ce69b672b9cf1316a2dfb
- 1-t0w2.3: fixed in 0fb99da8dd6c956c0f6ce69b672b9cf1316a2dfb
- 1-t0w2.4: fixed in 0fb99da8dd6c956c0f6ce69b672b9cf1316a2dfb
- 2-7opl.5: fixed in 66b81ec07bbd63d6e846068f793d055cb68ebfe4
