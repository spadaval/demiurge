---
schema: atelier.item
schema_version: 3
id: worldcrafter-76it
title: Let outside agents read and change a world through MCP
status: open
mission: null
labels:
- needs-human
- feature
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:52.692Z
---

## Goal

A writer who works with Claude, Codex or another agent can let it read and change a Demiurge world directly, through MCP. Sumeet said on 2026-12-22 that this makes more sense than shaping the data to fit plain files in Git.

Every change such an agent makes would be recorded and undoable like the built-in agent's (mission worldcrafter-cele), which is what makes it safe to allow.

This needs a plan of its own before anyone starts it.

## Done when

- [ ] A plan agreed with Sumeet replaces this list.

## Unknowns

- **How an outside agent reaches a world.** Worlds live in the browser, and MCP needs something to connect to. The options are a small local program, the Cloudflare Worker once sync is on, or the open tab itself.
- What it may do. The story agent's tools (`app/src/story/tools.ts`) are the obvious starting set.
- How it is kept to one world, and how the writer sees and stops it.

## Scope

In: access for agents the writer already uses. Out: hosting agents.
