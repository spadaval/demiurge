---
schema: atelier.item
schema_version: 3
id: worldcrafter-sgwl
title: Find pages and remembered lines without mixing worlds or showing removed writing
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A1e1e92d3-d1b8-4454-849b-394712a30000
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A7d874c29-54c2-4047-8ba9-757735869d22
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:42.430Z
---

## Goal

Find a remembered line, a named page or an alias in the current world. A writer should be able to tell which of several identically named pages matched without seeing private or removed material.

## Ready for review

- [x] Search the current workspace writing view. Cover active scene titles and prose, plans, book and chapter `title` and `synopsis`, Wiki folder names, article names, authored and validated legacy aliases, summaries and prose, and loose draft titles and bodies. Include current writer edits where available and a refreshable saved view for readers. Return stable page identities and enough location or position information to distinguish repeated names.
- [x] Match literal case-insensitive substrings with Unicode normalization. Rank exact names and aliases ahead of partial names, then body matches. Keep equivalent scenes in telling order. Test punctuation, repeated matches, composed and decomposed accents, multi-unit characters and extracts from the original visible text with accurate match offsets. Bound results and snippets and provide access to later hits. Distinguish a blank query from no matches.
- [x] Prove excluded material never appears in results or excerpts. Cover closed notes across marks and links, inactive alternatives, placeholders, generating segments, Trash, disputed bodies, Scratchpad, discussions, other worlds and versions, container `notes` and book craft fields such as `summary` and `eraNotes`. Keep unmatched brackets. Use the shared visible body even where the raw editor or stored document contains more.
- [x] Check unsaved text and failed saves, first article prose through adoption and retry, active alternatives, moves, removal, restoration, reload and changing versions. Recheck the page and its ownership before opening a result. Refuse stale results. Exercise missing or unreadable pages, failed whole reads, delayed reads, recovery and reader refresh. Keep partial results explicitly incomplete and never present old hits as current.
- [x] Exercise memory and IndexedDB. Measure repeated searches and edits on a large fixture, including the number of storage reads. Keep queries and excerpts in memory. Avoid rescanning storage on every keystroke. Verify that Find writes no index and makes no network calls. Document the matching, ranking, privacy and activation contract for the Find dialog. Run `bun run check` in `app`.

## Scope

Use the same workspace view for scene and other page hits, including live first article text, open loose drafts and legacy aliases. Avoid independent reads. Test removal of closed inline notes across scene, article and draft bodies. Find `stopped. Rain` across the omitted note in the word-count fixture and verify `check the date` is absent from matches and excerpts there. Search book and chapter `title` and `synopsis` only. Give each field a distinct test phrase and verify that container `notes` and book craft fields such as `summary` and `eraNotes` produce neither hits nor excerpts. Add local page and draft results under the scope in decisions.md. Provide stable identities, type, location and bounded contextual extracts, Unicode matching and deterministic ranking. Test membership changes, failed reads and recovery, stale results, held first saves, readers, world and version isolation and representative scale. No permanent index or external requests. Leave the dialog to worldcrafter-b8lv.

## Report

Find now searches the current workspace writing view without another storage
scan per query. `services.find` supplies literal matching, deterministic page
ranking, bounded original-text extracts, pagination and checked activation.
The dialog and keyboard/navigation integration remain with worldcrafter-b8lv.
Its contract is [Finding current writing](../../../docs/rebuild/find.md).

The service reads only authorized metadata and `projection.plain.text`. It
keeps exact names/aliases ahead of partial names and body matches, preserves
telling order, and distinguishes repeated chapter and parent book names by
kind and position. Current shared title/field drafts participate, including
competing sidebar and page names, first article text awaiting adoption and
live loose documents. Readers use saved metadata and bodies with Refresh.
Small noncreating draft accessors and change notifications supply this to the
shared writing view. Counts retain their body-only save status and download
retains its existing title checkpoint, flush, ownership and recovery safeguards.

Evidence:

- `bun test src/find/text.test.ts src/workspace/find.test.ts`: 27 pass,
  0 fail, 286 assertions. Memory and fake IndexedDB cover literal ranking,
  aliases, repeated locations, source offsets across a removed note, live
  edits, failed saves, alternatives, telling-order changes, removal, restore,
  reload and saved-reader refresh. Other cases cover failed first article
  saves and held adoption, missing/malformed pages, failed whole reads,
  delayed reads, version/ownership checks, departure and recovery. Closed
  notes across bold/link leaves disappear in scene, article and draft bodies;
  unmatched brackets survive. Private container notes/craft fields,
  placeholders, generation, Trash, disputed prose, Scratchpad by ID and
  purpose, discussions/excerpt titles, requests, snapshots and other worlds
  cannot produce hits or excerpts.
- Activation refuses a stale hit before navigation and performs a fresh shared
  ownership/version read for a still-current hit. A closed, newly private
  body produces no old hit while its save awaits version validation; the
  result is explicitly incomplete/checking. Failed whole reads expose no old
  results. Ready text is withheld until recovery saves and a ready read
  confirms it. Reader refresh does not overlay unsaved writer text.
- The million-word fixture has 1,000 scenes. The latest targeted run took
  218.2 ms for the shared load, 4.5 ms for first common search, 1.6 ms for a
  rare phrase in the last scene, 51.1 ms for 20 repeated common/rare pairs,
  and 72.2 ms for 20 edits with queries. It performed one coherent writing
  read; queries and typing added zero. An unchanged scene retained its
  projection identity. A separate million-character field verifies a
  decomposed-accent match at the end without a per-character index.
- Pagination reaches all 205 matching pages, defaults to 50 rows and caps
  requests at 100. Extracts cap at 240 UTF-16 units and 16 highlights while
  preserving graphemes. A fetch spy observes zero requests, and storage dump,
  write counters and the workspace key-value store stay unchanged by queries.
- Full `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY
  NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app`: validation
  passed: 4,304 tests, 0 failures, 257,299 assertions in 167 files. The full
  test run took 133.04 seconds. It prints React act warnings; the existing
  worldcrafter-d93c item tracks the generate profile-save warnings.
  `atelier check`, `atelier check --staged`, `git diff --check` and
  `git diff --cached --check` passed. The staged scope contains only this
  item, the service/draft plumbing and tests, and the two contract notes.
  A final standalone TypeScript and Biome pass also succeeded.

Limits: these are service tests and local Bun measurements, not a dialog or
browser integration verdict or latency guarantee. The mission lead owns
separate browser probes. No physical phone, Safari, live sync or deployed
worker was exercised. Metadata held only in local component state has no
shared draft to observe. Find reports unavailable when `Intl.Segmenter` is
missing and leaves the existing count fallback usable. Extremely long single
graphemes can yield an empty excerpt rather than a split character. Each row
represents one page's best field/first occurrence, not every occurrence in
that document. No UI, other item, live service/model, build, server, watcher,
deployment, review, merge or push was performed for this item.
