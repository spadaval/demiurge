---
schema: atelier.item
schema_version: 3
id: worldcrafter-uqj7
title: Edit optional craft, folder and article metadata through typed commands
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afc470bda-8c2b-45dc-8cc9-b03b4cf57e1a
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:38.661Z
---

## Goal

Expose optional metadata to writers and agents through the same typed commands without requiring forms.

## Done when

- [x] Round-trip world and book summary, genre, style, tense and POV defaults, era notes, folder description and default kind, article summary and aliases, article and scene tags and status, and bible creation and update times.
- [x] Keep premise separate, preserve legacy matches and merge redirects, and test that bookkeeping targets summary while retaining notes.
- [x] Use explicit mutation times for authored records as specified in decisions.md. Test unchanged saves, legacy reads and pristine starter data for zero timestamp churn.

## Scope

No identity semantics for worldcrafter-54d6 or automatic annotation work from worldcrafter-eh1z.

## Report

World and book craft metadata, folder metadata and article/scene metadata now
survive typed edits, record persistence, story JSON and world backups. The five
new set-metadata commands are available to the CLI and story agent. Omission
keeps a field, null clears it, and no setup form is required. The CLI exposes
world and book values with `render --section craft`. Use `show` for articles
and scenes and the agent’s `wiki` for folders. Folder defaults suggest
the type for new Wiki articles while existing kinds stay unchanged.

The premise, book synopsis and author notes remain separate from summaries.
Bookkeeping's prompt, subject, previous-text comparison, suggestion label,
command and Apply path now use article summary for actors, objects and entities.
Authored article aliases feed existing context matching alongside legacy aliases.
`Story.aliases` remains record-ID redirects. `Alias:` now matches while the old
`Aliases:` and `Aliase:` spellings, AKA variants and Also known as still work.
Duplicate article reconciliation retains the new summaries, aliases and tags.

An explicit command time stamps authored records. The direct UI bible API,
agent, CLI and compound scene/plan commands share that implementation. Compound
commands stamp their final result once, so edits that cancel each other write
nothing. New records receive creation and update times. Legacy creation times
stay absent. The world's authored time tracks edits to its own defaults and
summary. CLI init records its creation. Seeds, migration, readers, ordinary
saves and unchanged commands leave authored times alone. An unchanged
CLI save also preserves the file's write time. Physical sync times stay outside
the authored payload.

PRODUCT.md, DESIGN.md and docs/rebuild/authored-metadata.md document the contract.
World names remain exclusively in the registry. No decision was made for
worldcrafter-54d6 and no automatic annotations, Scratchpad, Trash or overview
pages were added.

The first submission passed TypeScript, Biome and 2,295 tests. They covered
both adapters, world backups, CLI and agent changes, empty starters, alias
spellings and redirects, summary approval for all three article kinds and
the Wiki default picker. The pinned world files and Git bundle are unchanged.

### Follow-up after review

The mission lead took over for the review fixes and compatibility trials.
Editor mentions and Sources suggestions now use authored and migrated names
for actors, objects and entities. Tests check duplicate spellings, articles
without documents and self-links. All six names in a migrated alias trial
still matched after export and reimport. The reader rejects book craft
fields on chapters.

Opening a backup with the previous app in Chromium discarded the summary
when it shared the premise record. With the separate `worldMetadata` record,
that app refused bible edits and kept the complete record set unchanged.
Both adapters returned the same starter and v1 to v3 fixture exports as
before this item.

An article edit used to rewrite the premise record just to stamp it. If it
synced first, an offline premise edit was lost. Likewise a scene move could
overwrite a concurrent title change. Both sync orders now keep both edits
on memory and IndexedDB with the in-process Worker. Tests also cover a third
device independently changing the world defaults. Edits to the same record
still use the existing conflict policy.

Saving an unchanged plan added anchors in five cases in a legacy outline.
The same commands and the Chromium sidebar now write nothing. The ordering
trials found no regressions in 6,816 transfers or 25,585 moves followed by
removals. At 320 and 1,400 pixels the Keepers folder suggested Place and let
the writer pick Object. Only the new object was written. These synthetic
trials did not exercise live sync, service workers or physical phones.

After adding worldMetadata to the shared record coverage fixture, `bun run check`
passed TypeScript, Biome and 2,303 tests across 123 files. The pinned legacy
fixtures stayed unchanged. Git verified the Lighthouse bundle. The staged
diff and Atelier checks passed.

### Responses

- 1-bico.1: fixed in bc2c1dde898a2d962761ed746c5df746cce15c39
