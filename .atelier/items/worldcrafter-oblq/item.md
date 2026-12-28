---
schema: atelier.item
schema_version: 3
id: worldcrafter-oblq
title: Build World Rules UI and Continuity custom-rule findings view
status: building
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

- [ ] World Rules page lets writers create, toggle, edit, test-run, add from starter templates, and delete/undo `StoryRule` records, with live status and `lastRunAt` from `WorldRulesService`.
- [ ] Continuity / Contradictions combines synchronous built-in contradictions with async custom rule findings and `RuleRunError` entries (with clickable ref navigation and manual re-run), and sidebar counts stay responsive without blocking on worker execution.
- [ ] `shots.ts` includes dedicated World Rules and Continuity-with-rules fixtures; `bun run build && bun run shots <dir>` passes on 4K (`3840x2160`) and Z Fold (`875x915`) with zero overflow, zero explanatory filler, and visual screenshot inspection.
- [ ] Continuity has the Pacing fold with scene links and a `shots.ts` fixture on both screens, and the hardening in the lead's notes is done and tested.
- [ ] `cd app && bun run check` passes.

## Scope

In: World Rules page UI, Continuity custom-rule findings integration, sidebar status wiring, `DESIGN.md` updates, component tests, and `shots.ts` fixtures.
Out: `StoryRule` engine/sandbox (`worldcrafter-dgiq`), Pacing/Counterfactuals (`worldcrafter-meyc`), and Simulation (`worldcrafter-cwqk`, `worldcrafter-0tvf`).
