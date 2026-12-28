---
schema: atelier.item
schema_version: 3
id: worldcrafter-oblq
title: Build World Rules UI and Continuity custom-rule findings view
status: in_review
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-dgiq
- worldcrafter-meyc
- worldcrafter-vrfy
implementers:
- thread:delegated-task:command%3Amcp%3A8bfddc54-6042-4b31-a14d-e7f77c6aee0b%3Adelegate-task%3A5653ac40-98c1-4197-a0bc-2a909c71120f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T07:12:07.136Z
---

## Goal

Build the Obsidian & Bone World Rules management page and wire async `WorldRulesService` findings and errors cleanly into the Continuity / Contradictions page and sidebar indicators.

See [design.md](../../missions/worldcrafter-whvh/design.md) §2 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §6.

Owes mission criterion 7:
- Build the **World Rules** page (reachable from World sidebar and Continuity):
  - Rule list showing enable/disable switch, name, live status dot (`idle`, `running`, `passing`, `N findings`, `error`) and `lastRunAt` from in-memory `WorldRulesService`.
  - Inline code editor (`--code` monospace font, `--field` Obsidian surface) with **Run** button displaying live findings/errors immediately, and Delete/Undo.
  - **Add starter rule** menu inserting real editable `StoryRule` records from starter templates (Co-location, Held-object, Canon-anchor prerequisite).
- Wire `WorldRulesService` into the **Continuity / Contradictions** view and sidebar contradiction indicator:
  - Combine synchronous `storyContradictions` with cached async `RuleFinding[]` and `RuleRunError[]` (each tagged with rule name and clickable refs jumping straight to the event, scene, or beat).
  - Include a quiet **Run rules** refresh action and clean loading/error states without blocking synchronous continuity browsing.
- Add explicit `shots.ts` fixtures for the World Rules page and Continuity custom-rule findings view on both `3840x2160` and `875x915`, and update `DESIGN.md`.

- Lead's notes, 2026-12-28 (see the mission's `notes.md` and `architecture.md` section 10):
  - This item now owns every change to the Continuity page, so it also adds the compact **Pacing** fold from `design.md` section 2: zero-delta stretches, unpaid plants, aging reader questions and thread gaps from `story/pacing.ts` (`worldcrafter-meyc`), each linking to its scenes, with a `shots.ts` fixture on both screens.
  - Hardening the two reviews of `worldcrafter-dgiq` left for this item, since it is what makes rules run without being asked: reject `code.length > MAX_RULE_CODE` in `checkRule` in `story/story.ts` as commands already do, and ignore an answer from the `sucrase` worker that is not a string under that length; strip `sourceMappingURL` and `sourceURL` comments from a rule's code before it is run; give the rules service one `AbortController` and cancel a run for an older digest when a newer one starts, and don't start the `sucrase` worker for a run already cancelled; keep `sucrase`'s first result instead of transforming valid code twice; and make the state key in `placeOf` in `story/rule-world.ts` tell `since: null` from an event named `"null"`.
  - Rules run only when the page or `check` asks, or debounced after the story or the rules change while Continuity or the Rules page is open. Never on each key.

## Ready for review

- [x] World Rules page lets writers create, toggle, edit, test-run, add from starter templates, and delete/undo `StoryRule` records, with live status and `lastRunAt` from `WorldRulesService`.
- [x] Continuity / Contradictions combines synchronous built-in contradictions with async custom rule findings and `RuleRunError` entries (with clickable ref navigation and manual re-run), and sidebar counts stay responsive without blocking on worker execution.
- [x] `shots.ts` includes dedicated World Rules and Continuity-with-rules fixtures; `bun run build && bun run shots <dir>` passes on 4K (`3840x2160`) and Z Fold (`875x915`) with zero overflow, zero explanatory filler, and visual screenshot inspection.
- [x] Continuity has the Pacing fold with scene links and a `shots.ts` fixture on both screens, and the hardening in the lead's notes is done and tested.
- [x] `cd app && bun run check` passes.

## Scope

In: World Rules page UI, Continuity custom-rule findings integration, sidebar status wiring, `DESIGN.md` updates, component tests, and `shots.ts` fixtures.
Out: `StoryRule` engine/sandbox (`worldcrafter-dgiq`), Pacing/Counterfactuals (`worldcrafter-meyc`), and Simulation (`worldcrafter-cwqk`, `worldcrafter-0tvf`).

## Report

A writer can now keep rules for their world on a **World rules** page, and **Continuity** lists what breaks them beside the contradictions it already showed. No one but me has used either page yet.

### Known limits

- Findings aren't stored. After a reload the sidebar counts only contradictions until one of the two pages, or the co-author, has run the rules. Rules that failed to run are never in that count.
- A co-author check of an older story can be stopped by a page's newer run. It says so.
- A removed rule that is brought back goes to the end of the list, because it is created anew.
- For up to 8 seconds the Undo message can cover the status words beside Run, when that row is held at the window's lower edge.
- While a rule is run on 200 scenes, a key takes 26 ms to show instead of 4.
- With the Fold on its side, its keyboard up and the co-author holding the focus, only Run shows under the open rule. The code scrolls into sight when it is tapped.

### When rules run

- When World rules or Continuity opens, unless the same story and rules were the last to run.
- One second after the last save of the story or a rule, while one of the two pages is open.
- On **Run** (that rule alone, on or off), on **Run again** (all that are on), and when the co-author calls `check`.
- Never on a key, and never by themselves while neither page is open. A newer run stops the older one.

### How code is saved

It follows the inspector's long text (`RecordText`, whose keeping is now `useKeptField` in `inspector-edits.tsx`): it saves on leaving the field, and words that couldn't be saved are kept and listed on Home. Run saves first. What differs is the keys: Enter makes a line with the same indentation, Tab and Shift+Tab indent, Ctrl or ⌘ with Enter runs, and Escape moves to Run so that Tab can leave.

### The eight points

1. **The page never hangs on a rule.** `rules.app.test.tsx`: "each way to fail is named on both pages, and never a pass", "contradictions are there while a run that never ends goes on". `rule-checks.test.ts`: "only a run it passed is a pass", "a run that breaks fails each rule rather than leaving its pass".
2. **When they run.** `rule-checks.test.ts`: "as a page opens, and once after several saves in a row", "never while no page shows them, nor for a save just before it closed", "a newer run stops the older, whose rules aren't taken for anything".
3. **Direct changes with Undo.** `rules.app.test.tsx`: "a starter is added on and open, and Undo takes it away", "so are a switch, a name, a description and code", "a removed rule comes back whole, with what was being written", "Undo won't take back what was changed again since", "code past the limit isn't saved, and its words are kept".
4. **No explaining text.** The empty page has one line, as the other empty pages do. The code field is a plain `textarea`.
5. **Findings lead somewhere.** "a finding names its rule and opens its records, and one that is gone is no link".
6. **Both screens.** `bun run shots` took 521 pictures and its checks passed: no sideways scroll, nothing over a control. I looked at every new one.
7. **Pacing.** "the open rule and the Pacing fold are as they were left", "a world without a pacing signal has no fold".
8. **Hardening.** Each point in the lead's notes has a test in `rules.test.ts`, `rule-records.test.ts` or `rule-sandbox.test.ts`. One existing test changed on purpose: two runs asked at once are still one, but a newer run now stops an older one instead of both finishing.

### Tried in the built app

`bun run check:rules` (new) adds a starter, finds its finding on Continuity, follows the link, breaks the code, sees the rule named, mends it, removes it, undoes that and reloads, at 3840 and 875 px. It then types beside 200 scenes:

| Screen | No run | During a run |
| --- | --- | --- |
| 4K | 4 ms, slowest 14 (40 keys) | 26 ms, slowest 40 (21 keys) |
| Fold | 4 ms, slowest 17 (40 keys) | 25 ms, slowest 40 (23 keys) |

The first figure is the median time until a key is on the screen. `bun run check:script` passes too.

### What I chose

- The page is titled "Continuity", because it now holds more than contradictions. Its address is still `contradictions`, so open tabs and links keep working.
- An added rule is switched on at once. Adding it and then having to switch it on would be two steps for one wish.
- A rule that finds more than 30 things shows them 30 at a time.
- `showWorld` in the tests now closes the page it showed before. My own test left one open, and 445 later tests failed because it kept taking focus and keys.
