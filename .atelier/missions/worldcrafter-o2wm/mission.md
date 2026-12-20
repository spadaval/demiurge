---
schema: atelier.mission
schema_version: 3
id: worldcrafter-o2wm
title: Keep existing stories intact while writers switch worlds and outline chapters
status: done
labels: []
lead: mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
planners:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
created_at: 2026-12-20T05:02:30.612Z
---

## Why

On 19 December 2026 the owner asked for a writing workspace where someone can start a second world or plan a book before drafting a line. The app currently opens just one local world, and the manuscript hides chapters without prose.

## Outcome

A writer working offline can keep the existing world, name a second one, bring a backup into its own world, and outline chapters with planned scenes. Titles can repeat or change without moving prose or changing what the reader knows. Typed commands preserve optional context and let the writer undo removal without losing references.

## Success criteria

- The compatibility suite opens the original database in place, loads historical world JSON and Git bundles, checks out old checkpoints and exercises the CLI, agent, lighthouse fixture and demo. Both memory and IndexedDB preserve legacy outlines, timelines, identifiers and prose.
- Storage and app tests create, rename, switch, remove and restore worlds. Exercise competing tabs, interrupted creation and import, unavailable storage, failed writes and removal, stale checkout links, blocked reloads and independent settings, history and tabs. JSON import always creates a new world. Verify existing worlds stay untouched even when empty, including on cancellation, invalid input and failure.
- Story and app tests outline three empty chapters, move populated and empty containers, display planned scenes and type first prose. Repeated titles, unassigned scenes and missing prose survive a second migration with unchanged identities, reader disclosure and telling order.
- Command, context and persistence tests cover optional metadata, isolation of the Scratchpad, and Trash round trips for scenes, articles and loose prose. Restores keep links and ownership. Removed material cannot appear in active content or new model requests.
- Run `bun run check` in app for every item and on the assembled base. Update PRODUCT.md and DESIGN.md with the delivered behavior. Check workspace controls at phone widths up to 860px. Record any visual judgment left to the owner. These checks do not prove live cross-device sync or recovery from a device wipe.

## Scope

Enabler and first working path (1A): worldcrafter-wjxy protects existing files and opens the existing world through its registry identity.

Delivery follows the order below when dependencies permit. Each item lands independently. The owner included 1D because new pages need shared ownership rules before they can safely list loose prose, change metadata or remove articles. The typed commands and existing delete actions exercise those rules before the new pages arrive.

1. 1B · worldcrafter-lelf adds guarded world management and recoverable removal. worldcrafter-ebkm previews and imports a copy.
2. 1C · worldcrafter-rlne introduces ordered containers and compatible commands. worldcrafter-1p7u exposes planning and first prose in the manuscript.
3. 1D · worldcrafter-uqj7 adds optional metadata, worldcrafter-vuq8 stores one private Scratchpad and worldcrafter-oyj1 adds recoverable Trash commands.

Later missions own the navigation redesign, container pages, Trash UI, Scratchpad processing, discussions, proposal review, global search, counts and manuscript export. Live sync, automatic mention recognition and full Wiki CLI parity remain separate.

## Authority

The owner authorized local implementation, independent review, Atelier merges and pushes to master. Preserve existing browser keys and locks. Never purge data, overwrite populated worlds, deploy, spend money, change credentials or enable external services. The owner ruled out all in-place JSON import and merging files into existing worlds (worldcrafter-58ir). Leave worldcrafter-54d6 to the owner. Escalate changes to product direction and irreversible operations. Use synthetic fixtures only.

## Result

Writers can now keep their original world, create another or import a separate copy, and outline a book offline before writing prose. All eight items landed on master. I verified the assembled app at `4701e6b`.

- **Existing work.** Git verified the pinned Lighthouse bundle. The compatibility suite covers original database registration, old checkout, CLI, agent and demo isolation. With both memory and IndexedDB, a second preparation of each pre-change v1, v2 and v3 JSON fixture left all records unchanged, including prose, the planned scene, legacy outline and timeline.
- **Switching and recovery.** The world and import tests cover empty and populated sources, cancellation, interrupted creation and restore, storage failures, checkout isolation and competing writers. In Chromium, both the sidebar and recovery page left a v7 writer connected until it saved and closed. A second reader opened the upgraded world with the last edit intact.
- **Planning and first prose.** In Chromium at 320, 860 and 1,400 pixels I made three chapters before any document existed. I renamed and moved the third into the middle, reloaded, planned Interlude there and activated Start writing twice. Scene 2.1 had one document. I wrote in the Scratchpad, exported both documents, imported a separate copy, changed its Scratchpad, then removed and restored the source world. Its records and prose still matched the originals. The container and disclosure tests cover repeated titles, missing memberships and moves with hidden or planned scenes.
- **Metadata, isolation and restore.** Metadata tests preserve notes, authored aliases and optional fields through edits and backups without inventing dates on old records. On the assembled app a failed save kept the editor open and dirty. A v5 backup with a removed article and a Scratchpad opened in its own world with identical records. The Scratchpad opened and the old article link exposed no prose. On both adapters, restoring that last article kept the knowledge records, scene links and prose and the next export used v4. A migrated article's legacy entry and prose stayed out of chat and completion context while removed. Two devices using the in-process Worker kept independent removals in either sync order.
- **Checks and review.** Every item passed the clean merge check. On the assembled base, `bun run check` passed TypeScript, Biome and 2,410 tests across 126 files. PRODUCT.md and DESIGN.md describe the delivered scope. Across eight items, 20 independent review rounds averaged 2.5 rounds per item and about seven minutes from review start to verdict. Seven findings were new after round one. No deferred finding or dispute remains in this mission.

An independent checkpoint on the same commit verified all five success criteria. The reviewer used both storage adapters and the CLI, moved a chapter whose only scene was in Trash, restored three removed records in a separate copy and checked that a Talk topic on a removed actor refused a turn before any model call. No blocker was found.

These were local tests with synthetic writing. Physical phone ergonomics and the appearance of the narrow layout still need the writer's judgment. Live sync, deployed service workers, real providers and device-wipe recovery were not tested. Use the current app on all devices and retain an old-format export if an older reader is needed. Permanent deletion is outside this mission. A Trash page, direct page creation, proposal review, discussions, search and manuscript export remain separate work.

## Authorization

- Go-ahead from owner for the plan at b461ddbae454f608c3b143c46ac21428c714732a, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-20T05:08:33.320Z: Implement the program. Start with world management, ordered books and chapters, and optional metadata. Keep removal reversible.
- Go-ahead from owner for the plan at 267383e44b3cd273ecde07ed74e4fa6d12c39f96, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-20T05:15:45.416Z: No in-place import at all - once we have a multi-world system, import can always create a new world. The user can delete their old world if they want to.

## Plan responses

- 1-pil8.1: fixed in 36ad0a2f30af43fa77ddc64f65ca6d8818abcb3c
- 1-pil8.2: fixed in 36ad0a2f30af43fa77ddc64f65ca6d8818abcb3c
- 1-800y.1: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.2: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.3: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.4: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.5: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.6: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
- 1-800y.7: fixed in e7a3e85456021a4c7991ac8e04ec41bcec71af1e
