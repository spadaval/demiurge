---
schema: atelier.item
schema_version: 3
id: worldcrafter-mm5p
title: Give each job one place to set its model and instructions in Settings
status: building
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

A writer can see which model each job uses, set it up and adjust its instructions in one place. Settings should use the available pane width and keep routine decisions easy to find.

## Ready for review

- [ ] Writing, Agent & Talk, Brainstorm and World File are easy to reach. The form uses wide panes for related fields and fits narrow panes without horizontal scrolling.
- [ ] Agent & Talk shows its actual model source and keeps the system prompt and step limit there, including when using Writing. With no saved model, the writer can configure the agent here. Switching sections retains drafts and cannot send prompt edits to the wrong profile.
- [ ] Model setup makes the common path easy, keeps advanced controls and provider options accessible, and preserves connection testing, credential safety, existing profiles, read-only behavior and per-world storage.
- [ ] Existing settings links, history and World File still work. Tests cover the redesigned flows and DESIGN.md matches them.

## Scope

Settings, its entry points, tests and design notes. Keep request and storage formats compatible.
