---
schema: atelier.item
schema_version: 3
id: worldcrafter-b722
title: Point AGENTS.md at atelier guide, since the Agent Factory skill is being retired
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3A40ec96cc-822c-4491-a3df-37daf1c33889
ready: null
trivial: null
caused_by: null
created_at: 2026-12-27T00:54:02.015Z
---

## Goal

`AGENTS.md` sends agents to an installed skill, `/agent-factory`, that is
being removed from the host. `atelier guide` now prints the same guidance.
Point agents there. The skill was also what let a Codex agent start the
reviewer `atelier submit` names, so say that in `AGENTS.md` too.

## Ready for review

- [x] No line of `AGENTS.md` names the skill.
- [x] The commands it names in the skill's place work in this repository.

## Scope

`AGENTS.md` only.

## Report

`git grep -n 'agent-factory' AGENTS.md` finds nothing. `atelier guide`,
`atelier guide role/implementer` and `atelier guide role/reviewer` print the
guidance here with the installed `atelier`. An older `atelier` 0.13.0 has
the first two as well, with longer role texts.
