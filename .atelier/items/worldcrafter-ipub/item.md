---
schema: atelier.item
schema_version: 3
id: worldcrafter-ipub
title: Review what Process proposes in a column beside the Scratchpad, in the writer's words
status: building
mission: null
labels: []
priority: high
blocked_by:
- worldcrafter-5y4f
implementers:
- thread:delegated-task:command%3Amcp%3Aa453c33c-40da-42a6-99f2-f64829cf60cd%3Adelegate-task%3Abcd9e4b4-754a-4fee-a6c9-849408bed9d8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T04:27:13.091Z
---

## Goal

Looking over what Process proposes should feel like reading the world it will become, beside the ideas it came from. Sumeet, 2026-12-23, on the review as it is: "I _HATE_ how it just renders a random box at the top of the screen", and "Redesign this whole fucking system to actually work and not be a design crime." Asked where the review should go, he chose a column beside the Scratchpad over a page of its own: "Putting it in a separate page feels strange."

Today the confirmation, the progress line and the review all open in the page's head and push the writing down. The review shows record IDs, "Before" and "After" for records that are new, the model's terms, and raw validator text. A list of saved reviews with a Refresh button stands under the Scratchpad. All of this breaks DESIGN.md: the prose never moves, never show a record's ID, no boxes round groups, say only what helps.

## Ready for review

- [ ] The review opens in a column at the right of the Scratchpad, as the right column of the writing page does (DESIGN.md, "The bar and the right column" and "Agent Slip"). Its room is kept while it is closed, so opening and closing it moves no line of the writing. On a page too narrow for the column it is a sheet at the bottom.
- [ ] The review lists what would be added under headings in the writer's words (`story-words.ts`), each row a name or a sentence with what it is linked to. A link names the record and never shows an ID. A new record shows no "Before". A change to an existing record shows the old and new words with `TextComparison`.
- [ ] One primary button adds the set to the world. Declining and "What was sent" are in the column's menu. After adding, the column says so and offers Undo, and each name opens its record.
- [ ] Each row can be left out and put back. Leaving a record out also leaves out what needs it, and says which record it needs. Adding applies only what is left. What was left out is not kept.
- [ ] Before sending, a `Dialog` shows the chosen text, the model, and "What is sent". Nothing opens in the page's head.
- [ ] While a run goes on, when it is ready and when it failed, one `.notice` at the foot of the page says so, with Stop, Review or Try again. Try again sends the same chosen text without asking the writer to select it again, if it is unchanged. Focus never leaves the writing for any of these.
- [ ] A failure is said in words a writer can read, with the model's own error under Details.
- [ ] The Scratchpad has no list of saved reviews. A dot on Process marks a review that waits, and its menu opens it. Home still lists reviews that wait, as rows, without IDs or a Refresh button. Failed, stopped and declined attempts are listed nowhere.
- [ ] A read-only tab shows the review without the ways to decide.
- [ ] `bun run check`, `bun run build`, and `bun run shots` at 1440x900 and 390x844 pass, with shots for the column open, the sheet, the dialog and each notice. The column's state is marked `still`.
- [ ] DESIGN.md's Scratchpad section says what was built.

## Scope

- `app/src/app/`: `scratchpad.tsx`, `scratchpad-process-ui.tsx`, `story-review.tsx`, `story-reviews.ts`, their CSS and tests, `world-home-page.tsx`, `scripts/shots.ts`; `app/src/agent/proposals.ts` and `proposal-plan.ts` for adding part of a set; DESIGN.md.
- A mock of the direction, made before the column was chosen, shows the dialog, the notices and the rows. Its review is a page in a tab: take the rows from it and not the placement.
- Not what the model is offered or told: worldcrafter-5y4f.
