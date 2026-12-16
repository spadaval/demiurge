---
schema: atelier.item
schema_version: 3
id: worldcrafter-mm5p
title: Give each job one place to set its model and instructions in Settings
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- f3f67e20-b592-4b22-a7be-365846ddafde
ready: null
trivial: null
caused_by: null
created_at: 2026-12-16T20:02:44.944Z
---

## Goal

Save each provider connection once and assign it to any number of roles. Each role can keep multiple providers and choose its active one. A writer can see which model each job uses, set it up and adjust its instructions in one place. Settings should use the available pane width and keep routine decisions easy to find.

## Ready for review

- [x] Many-to-many provider assignments survive reload. Editing a shared connection updates all its roles. Switching providers preserves role instructions and other assignments.
- [x] Writing, Agent & Talk, Brainstorm and World File are easy to reach. The form uses wide panes for related fields and fits narrow panes without horizontal scrolling.
- [x] Agent & Talk shows its actual model source and keeps the system prompt and step limit there, including when sharing a provider with Writing. With no saved model, the writer can configure the agent here. Switching sections retains drafts and cannot send prompt edits to the wrong profile.
- [x] Model setup makes the common path easy, keeps advanced controls and provider options accessible, and preserves connection testing, credential safety, existing profiles, read-only behavior and per-world storage.
- [x] Existing settings links, history and World File still work. Tests cover the redesigned flows and DESIGN.md matches them.

## Scope

Settings, per-world provider storage, role resolution, entry points, tests and design notes. Read existing profiles and preserve request identity.

## Report

Save a provider once and make it available to several roles. The Providers table shows the active connection for each role. Selecting a different provider on a role keeps its other choices, including their individual models and sampling settings. Guidance, the Talk prompt and step limit belong to the role. A writer can save them before connecting anything.

The first save writes the per-world catalog under the existing backend-profile key. Legacy Writing fallbacks become explicit assignments. The agent keeps the identity that its Talk defaults use. A shared provider stores one credential. A URL change in a second pane no longer carries a draft key to that server. A dedicated agent now honors its saved output limit. The old Talk binding always replaced it with 2,000 tokens.

Chrome rendered the Settings sheet without horizontal overflow in 49 cases at widths from 320 to 1,200 pixels. The form measured 1,065 pixels across in the 1,200 pixel pane, up from 560. A local browser exercise saved two providers, switched Agent & Talk, reloaded and verified the active roles and agent edits. Connection tests used a stub server. No live provider received a request.

`bun run check` passed type checking, Biome and all 2,133 tests.
