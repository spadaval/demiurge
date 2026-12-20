---
schema: atelier.item
schema_version: 3
id: worldcrafter-oatq
title: Set up NanoGPT with one key and reuse more of each story prompt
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
created_at: 2026-12-20T00:48:35.935Z
---

## Goal
Writers can use NanoGPT with just a key and keep more input identical across successive requests.

## Ready for review
- [x] NanoGPT defaults to the supplied Flash 1214 model on the direct Chat Completions endpoint with Auto routing. Tests cover saving, role use, tool calls, overrides and key handling.
- [x] Compare serialized inputs for successive synthetic Writing, Agent, Talk and Brainstorm calls. Improve avoidable early changes without changing instruction priority, roles, chronology, selection, budgets or backend support.
- [x] Document setup and before and after prefix measurements. Add regression tests and run `bun run check`.

## Scope
Use synthetic data and mocked HTTP. Make no paid requests.

## Report

Choose NanoGPT in Settings, enter the API key and save. The first provider serves all three roles. Further providers follow the existing assignment rules. The preset uses the generic Chat Completions client directly at `https://api.nano-gpt.com/api/v1` with `deepseek/deepseek-v4.1-flash-1214-uncensored`. The mocked Settings test saves and reloads the catalog, runs a streamed Talk wiki lookup and follow-up, checks the bearer header and unpinned request body, changes only Writing's model and checks that switching servers clears the key.

For the same synthetic request pairs before and after the prompt changes, I compared the UTF-8 bytes of `JSON.stringify(body.messages)` from the start up to the first difference. The Writing, Brainstorm, bookkeeping and Talk tests capture the HTTP bodies. The isolated card case uses the builder's request. Tools are checked separately for equality within a loop. The baseline for Talk used the new preset with the original prompt code.

| Calls compared | Before (bytes) | After (bytes) |
| --- | ---: | ---: |
| Writing, continue the linked Arrival scene after adding “Ivo lit the lamp.” | 864 | 3,396 |
| Brainstorm, same edit and a new direction | 887 | 3,419 |
| Mention Al again after Harrow with the same cards | 665 | 1,043 |
| Bookkeeping, append “The needle spun.” | 1,556 | 1,669 |
| Bookkeeping, switch from a scene to an article | 129 | 1,359 |
| Bookkeeping, advance to the first tool results | 1,888 | 1,888 |
| Talk, advance to the wiki result | 7,597 | 7,597 |
| Talk, ask the next question | 8,713 | 8,713 |

The saved document count could be out of date and changed before the rest of the bible. Writing and Brainstorm omit that count. The planner still sees it. Mention recency still decides what fits, then the selected mentions render by stable ID after pins and links. A custom measure that would overflow in that order retains the original order. Bookkeeping keeps the target in the system role after the rules and puts its count after the passage. The tool loops already append to history, so their code is unchanged. Raw completion still ends at the story.

These are shared input bytes. Provider chat templates, tokenization, routing and cache behavior can all affect reuse. A moving story window, changed world material or different selected cards can still cut the prefix short. No private text or paid requests were sent. Live model availability, browser CORS, cache hits and costs remain unverified.

From `app/`, `bun run check` passed TypeScript, Biome and all 2,159 tests across 113 files.
