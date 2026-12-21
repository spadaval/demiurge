---
schema: atelier.item
schema_version: 3
id: worldcrafter-sgwl
title: Find pages and remembered lines without mixing worlds or showing removed writing
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A1e1e92d3-d1b8-4454-849b-394712a30000
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:42.430Z
---

## Goal

Find a remembered line, a named page or an alias in the current world. A writer should be able to tell which of several identically named pages matched without seeing private or removed material.

## Ready for review

- [ ] Search the current workspace writing view. Cover active scene titles and prose, plans, book and chapter `title` and `synopsis`, Wiki folder names, article names, authored and validated legacy aliases, summaries and prose, and loose draft titles and bodies. Include current writer edits where available and a refreshable saved view for readers. Return stable page identities and enough location or position information to distinguish repeated names.
- [ ] Match literal case-insensitive substrings with Unicode normalization. Rank exact names and aliases ahead of partial names, then body matches. Keep equivalent scenes in telling order. Test punctuation, repeated matches, composed and decomposed accents, multi-unit characters and extracts from the original visible text with accurate match offsets. Bound results and snippets and provide access to later hits. Distinguish a blank query from no matches.
- [ ] Prove excluded material never appears in results or excerpts. Cover closed notes across marks and links, inactive alternatives, placeholders, generating segments, Trash, disputed bodies, Scratchpad, discussions, other worlds and versions, container `notes` and book craft fields such as `summary` and `eraNotes`. Keep unmatched brackets. Use the shared visible body even where the raw editor or stored document contains more.
- [ ] Check unsaved text and failed saves, first article prose through adoption and retry, active alternatives, moves, removal, restoration, reload and changing versions. Recheck the page and its ownership before opening a result. Refuse stale results. Exercise missing or unreadable pages, failed whole reads, delayed reads, recovery and reader refresh. Keep partial results explicitly incomplete and never present old hits as current.
- [ ] Exercise memory and IndexedDB. Measure repeated searches and edits on a large fixture, including the number of storage reads. Keep queries and excerpts in memory. Avoid rescanning storage on every keystroke. Verify that Find writes no index and makes no network calls. Document the matching, ranking, privacy and activation contract for the Find dialog. Run `bun run check` in `app`.

## Scope

Use the same workspace view for scene and other page hits, including live first article text, open loose drafts and legacy aliases. Avoid independent reads. Test removal of closed inline notes across scene, article and draft bodies. Find `stopped. Rain` across the omitted note in the word-count fixture and verify `check the date` is absent from matches and excerpts there. Search book and chapter `title` and `synopsis` only. Give each field a distinct test phrase and verify that container `notes` and book craft fields such as `summary` and `eraNotes` produce neither hits nor excerpts. Add local page and draft results under the scope in decisions.md. Provide stable identities, type, location and bounded contextual extracts, Unicode matching and deterministic ranking. Test membership changes, failed reads and recovery, stale results, held first saves, readers, world and version isolation and representative scale. No permanent index or external requests. Leave the dialog to worldcrafter-b8lv.
