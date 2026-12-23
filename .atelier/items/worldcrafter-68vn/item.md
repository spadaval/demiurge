---
schema: atelier.item
schema_version: 3
id: worldcrafter-68vn
title: Write, save and suggest what happens next as one list under the page
status: approved
mission: worldcrafter-n5hu
labels: []
priority: medium
blocked_by: []
implementers:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T06:00:18.749Z
---

## Goal

A writer can note what could happen next without paying for a page of each, and always knows what the foot of the page is for. The box under a story tree's page mixed the two: every idea had to be generated, and Continue, Another way and Write it myself were three modes of one button. Sumeet asked for them to be separated on 2026-12-23 and agreed this design.

## Ready for review

- [x] Every page ends with one list, What happens next: the pages that follow, the ideas not written yet, each with Change, Delete and Write, and a field for another. A new tree and New start are the same list with no page above.
- [x] Enter in the field saves the idea, writes nothing and keeps the field. Command or Control+Enter saves it and writes its page. An idea that can't be saved goes back in the field.
- [x] Write on an idea fills in that idea instead of adding another. An idea opens on its own, and its page can be typed by hand with no model.
- [x] Suggest asks the Brainstorm model for ideas and no pages. Suggestions are never stored, and go on leaving the page or asking for others. Keep saves one; Write saves and writes one. Asking for others tells the model which were passed over.
- [x] Without a model, Suggest and Write say which to choose and link to its section of Settings.
- [x] Ideas are dimmed in the outline under their page and make no fork. "Version x of y" counts only pages of the same idea.
- [x] The box, Continue, Another way, Write it myself, the starters, the model's name and the Instructions dialog are gone. Trees send the Writing guidance from Settings. What was sent is in the More menu.
- [x] `bun run check:story-trees` passes at 320, 860 and 1,400 pixels with mouse, touch and keyboard, and covers saving, changing, suggesting, keeping and writing ideas.
- [x] Type check, lint, tests and build pass. `docs/rebuild/story-trees.md`, `DESIGN.md`, `PRODUCT.md` and the trial steps in the mission's notes describe it.

## Scope

In: the story tree page and what it asks the models. Out: World access, and starting a tree without a world. No stored format changes: an idea is a node with no text, which already existed, so a revert reads everything this writes. Replaces `worldcrafter-qy5b`, which wanted suggestions stored with their node and put in the box; Sumeet chose to let them go instead.

## Report

- **Edited instructions are no longer sent.** Anyone who changed a tree's Instructions has to copy them into Writing guidance in Settings. The old text stays in the browser under `worldcrafter:<world>:tree-prompt` and nothing reads it.
- **Old trees read as before.** Nodes made by Continue go by their text. Siblings with different requests used to count as versions; now each is its own row in the list.
- **The check scripts leaked Chrome.** A script that threw or was stopped left Chrome running and its 170 MB profile in `/tmp`, which ran out of quota during this work and failed an unrelated test. `scripts/chrome.ts` now ends Chrome's whole process group and removes the profile however the script ends. Tried four ways of ending: the old script left 3 profiles and 30 processes, the new one none.
- **No real model was called.** `readIdeas` is tested on made-up replies of the usual shapes. How good the suggestions are is for Sumeet to judge.
- **The 300-page timing depends on what else the machine does.** On a quiet machine unfolding took 47 to 70 ms. With other threads running it went over the 100 ms limit, and `master` did as well: alternated three times, medians were 60, 131 and 135 ms on `master` and 69, 160 and 135 ms here.
- **The review's one finding is fixed.** Save or Keep pressed while Write is still storing an idea no longer adds it twice.
