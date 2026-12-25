---
schema: atelier.item
schema_version: 3
id: worldcrafter-saek
title: Let the co-author run a script that calls its six tools, as one change
status: building
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-ref9
implementers:
- c932b11b-bcb7-4e7a-bc88-f7e897f0783c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:01:17.821Z
---

## Goal

The co-author can do in one call what repeats or depends on what is there, such as "in every scene where Mara appears before chapter 4, change her title". Sumeet asked for a code-mode tool on 2026-12-24. Decision 7 has the choices, and "Scripts" in `architecture.md` has how its save has to be ordered.

## Ready for review

- [ ] The story agent is offered `run` beside the six tools of worldcrafter-ref9, and nothing else. The seven definitions together are under 6,500 tokens by the app's own estimate, what a script gets back included.
- [ ] `run` runs a script that calls the six, and gives back what the script returned or printed with one report of everything it changed. What `read` gives a script can be changed and given back to `write`: a test writes back every record of a full world and nothing changes.
- [ ] All a script did lands as one change with one Undo. Tests cover one script that makes a scene and starts its text, and one that edits an open scene while it removes another.
- [ ] A script that throws, is stopped, or runs past its time saves nothing. When the writer changed the world while it ran, their change is kept and the script runs again on it, at most twice. Then the call is refused and says why.
- [ ] A new check in the built app, listed in `AGENTS.md`, tries to reach the network, the app's storage and the page from a script and fails at each. It stops an endless loop while the page goes on answering.
- [ ] The three Scratchpad pages of worldcrafter-ref9's trial, and one task that touches many records, are done with `run` offered and without it. The report compares rounds, refused calls and mistakes, and says whether both ways stay.
- [ ] `cd app && bun run check` passes.

## Scope

In: the tool, the sandbox, its check, the prompt and `docs/rebuild/story-agent.md`. It can land before or after worldcrafter-2tw1. Whichever lands second merges `master` first, since both change `runner.ts`. Out: running scripts on a server.
