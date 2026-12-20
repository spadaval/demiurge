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
world and book values with `render --section craft`; article/scene `show` and
the agent's `wiki` expose their respective metadata. Folder defaults suggest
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
nothing. New records receive creation and update times; legacy creation times
stay absent. The bible's update time follows material edits; explicit CLI init
records its creation. Seeds, migration, readers, plain persistence, unchanged
commands and second saves do not invent or churn authored times. An unchanged
CLI save also preserves the file's write time. Physical sync times stay outside
the authored payload.

PRODUCT.md, DESIGN.md and docs/rebuild/authored-metadata.md document the contract.
World names remain exclusively in the registry. No decision was made for
worldcrafter-54d6 and no automatic annotations, Scratchpad, Trash or overview
pages were added.

Verification: `bun run check` passed TypeScript, Biome and all 2,295 tests
across 123 files. Focused regressions also passed, including 93 tests covering
legacy compatibility, the agent log/replay, tool schemas and record changes.
The added coverage exercises both adapters and world import/export round trips, explicit UI/compound/CLI/agent mutation times,
net no-ops and second saves, pristine starters, old reads, alias spellings and
redirects, article-summary acceptance for all three article kinds, and the Wiki
default-kind picker. The pinned v1/v2/v3 world files and old Git bundle remain
unchanged. `git diff --cached --check`, `atelier check --staged` and
`atelier check` passed before submission.

Risks and limits: craft values and statuses remain optional authored text, with
no imposed workflow or inference. Historic creation times and pristine app
seed times remain unknown. The item is ready for independent review; this
implementation thread does not approve or land its own change.
