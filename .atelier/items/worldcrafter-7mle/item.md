---
schema: atelier.item
schema_version: 3
id: worldcrafter-7mle
title: Choose different models from one connection for each role
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:55aaa6717fc206edae417b86d5f859fc4b246eb93683cf37a8b15979e322e94e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T01:42:27.626Z
---

## Goal

Save one connection and choose a different model from it for Writing, Agent & Talk and Brainstorm.

## Ready for review

- [x] The provider editor manages a list of model IDs and a default. Existing connections and assignments still work.
- [x] One searchable picker per role lets writers browse providers and choose models independently. Off, read-only settings, save and discard still work.
- [x] Check reloads, model removal, request selection, keyboard and narrow layouts. Update the guides and run the app checks.

## Scope

Model IDs come from the writer or an existing preset. The editor makes no model discovery calls.

## Report

A provider holds the default and any additional model IDs beside one set of credentials. Loading an older catalog includes the IDs from remembered role overrides. The picker shows the provider and model together. It opens on that provider, with All providers for searching across connections. The phone layout puts the providers in a scrolling strip above the results.

Roles marked Default follow the provider's default. Other selections keep their exact ID, including when that ID is later promoted to default. A role must switch away or turn Off before its explicit model can be removed. Removing a remembered ID leaves sampling settings intact. A stale role draft cannot resave an ID that disappeared while editing.

In an isolated Chrome fixture I checked widths from 320 to 1,080 pixels, including a 355 pixel high window. I saved two providers, selected a second NanoGPT model by search and Enter, and reloaded. I tested Escape and focus return, arrow keys across groups, a local server default, discard and dismissal by clicking outside. No real credentials or provider calls were used. Tests check the selected model in a mocked connection request, reload with three different models on one provider, migration, protected removal, read-only mode and a single stored API key.

From `app/`, `bun run check` passed TypeScript, Biome and 2,169 tests across 113 files.
