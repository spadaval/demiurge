---
schema: atelier.item
schema_version: 3
id: worldcrafter-saek
title: Let the co-author run a script that calls its six tools, as one change
status: approved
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

- [x] The story agent is offered `run` beside the six tools of worldcrafter-ref9, and nothing else. The seven definitions together are under 6,500 tokens by the app's own estimate, what a script gets back included.
- [x] `run` runs a script that calls the six, and gives back what the script returned or printed with one report of everything it changed. What `read` gives a script can be changed and given back to `write`: a test writes back every record of a full world and nothing changes.
- [x] All a script did lands as one change with one Undo. Tests cover one script that makes a scene and starts its text, and one that edits an open scene while it removes another.
- [x] A script that throws, is stopped, or runs past its time saves nothing. When the writer changed the world while it ran, their change is kept and the script runs again on it, at most twice. Then the call is refused and says why.
- [x] A new check in the built app, listed in `AGENTS.md`, tries to reach the network, the app's storage and the page from a script and fails at each. It stops an endless loop while the page goes on answering.
- [x] The three Scratchpad pages of worldcrafter-ref9's trial, and one task that touches many records, are done with `run` offered and without it. The report compares rounds, refused calls and mistakes, and says whether both ways stay.
- [x] `cd app && bun run check` passes.

## Scope

In: the tool, the sandbox, its check, the prompt and `docs/rebuild/story-agent.md`. It can land before or after worldcrafter-2tw1. Whichever lands second merges `master` first, since both change `runner.ts`. Out: running scripts on a server.

## Report

One script now does what took a model a dozen calls. Asked to rename a people in 33 records of a full world and tag everybody in certain events, both models needed about half the calls and read a fifth to a third as much.

`app/src/agent/script.ts` runs a script on a copy of the world and saves all it did as one edit. `script-sandbox.ts` is what keeps it in. `docs/rebuild/story-agent.md` ("Scripts") describes both.

**The trial.** Haiku 5.5 and Opus 5.6, each with `run` offered and without it, as subagents calling the tools from a shell. Three Scratchpad pages from an empty world, then the rename and the tags on a full one. The second result was compared with the exact right answer, record by record.

| | Calls | Refused | Characters read back | Wrong records |
|---|---|---|---|---|
| Three pages, Haiku with `run` | 4 | 0 | 14,916 | |
| Three pages, Haiku without | 6 | 1 | 17,034 | |
| Three pages, Opus with `run` | 13 | 0 | 66,561 | |
| Three pages, Opus without | 6 | 0 | 21,205 | |
| Many records, Haiku with `run` | 7 | 0 | 24,195 | 0 |
| Many records, Haiku without | 12 | 0 | 69,357 | 1 (a tag on Crimson Witches) |
| Many records, Opus with `run` | 6 | 0 | 27,909 | 0 |
| Many records, Opus without | 15 | 0 | 139,141 | 0 |

**Both ways stay.** Nobody used `run` for the pages: one large `write` suits notes, and a script suits a rule. Opus's 13 calls there are more reading and checking, none of it by script. Each model ran each job once, so small differences mean nothing.

Both models wrote working scripts from the first one on, so the tool's description did not have to change after the trial.

**What the browser showed.** `bun run check:script` tries 17 ways out of the sandbox, and shows that those that can work on a page do work there. None got through. It also found a bug the tests could not: Chrome reports a refused call that nobody waited for later than the script's end, so such a script was saved as if all had gone well. It fails now, and the check tries that 40 times.

**Left as it is:**

- `run` has been tried in Chrome only. A browser that can't start a worker in a sandboxed frame gets a refusal that says so, and the six tools go on working.
- A script starts over when anything in the story changed while it ran, also something it never read. A script over all 143 records of the trial world took a quarter of a second, so the window is small.
- A script can't be replayed exactly if it uses the time or random numbers.
- After a rename, the answer lists texts that state an event's year, though no date changed. That is older than this item, and filed as worldcrafter-omh8.

`bun run check`, `bun run build`, `bun run check:script` and `bun run check:undo` pass.

### Responses

- 1-47ds.1: fixed in fc3e89e45a5219a679f1fd02e83c66825beea189
- 1-47ds.2: fixed in fc3e89e45a5219a679f1fd02e83c66825beea189
