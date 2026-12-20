---
schema: atelier.item
schema_version: 3
id: worldcrafter-oatq
title: Set up NanoGPT with one key and reuse more of each story prompt
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:55aaa6717fc206edae417b86d5f859fc4b246eb93683cf37a8b15979e322e94e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T00:48:35.935Z
---

## Goal
Writers can use NanoGPT with just a key and keep more input identical across successive requests.

## Ready for review
- [ ] NanoGPT defaults to the supplied Flash 1214 model on the direct Chat Completions endpoint with Auto routing. Tests cover saving, role use, tool calls, overrides and key handling.
- [ ] Compare serialized inputs for successive synthetic Writing, Agent, Talk and Brainstorm calls. Improve avoidable early changes without changing instruction priority, roles, chronology, selection, budgets or backend support.
- [ ] Document setup and before and after prefix measurements. Add regression tests and run bun run check.

## Scope
Use synthetic data and mocked HTTP. Make no paid requests.
