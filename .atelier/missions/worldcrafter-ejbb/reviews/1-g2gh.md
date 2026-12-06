---
schema: atelier.review
schema_version: 3
round: 1
commit: 74a4f1487cf0820f5a66f0752f7a295c4a108202
reviewers:
- thread:delegated-task:command%3Amcp%3Ac9187672-ffc6-4a59-b830-4feed80ea78f%3Adelegate-task%3A5b541eb6-9601-432c-9947-840fd08fddf0
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T06:50:47.413697808Z
---

## Summary

Complexity: high. Pane groups change routing, persistence, editor-session ownership, and the layout contract across several items.

Value: high. The plan addresses current navigation and writing workflows and follows the settled UX brief's split-pane, stacked-sidebar, scoped-Talk, and inline-generation direction.

Risk of merging it: high. Incorrect shared-document lifecycle or persistence migration can silently lose writing or workspace state; the missing prerequisite gate also permits building against the wrong World contract.

I reviewed commit `74a4f1487cf0820f5a66f0752f7a295c4a108202`: the mission, architecture, design contract, all six items, and `docs/shaping/demiurge-ux.md`. I traced the current tab model, workspace session leases, routes, manuscript adapter, generation entry points, and layer measurement harness. For context only, I read the proposed `worldcrafter-ux8o` mission and ontology brief from that separate local branch; neither is present in the reviewed tree. I did not run app checks or a browser walkthrough because this commit supplies a plan rather than its implementation. I cannot validate the eventual World schema or rendered design yet.

The work is worth its size. Keeping the data-model migration in a prerequisite mission is sensible, provided the executable dependency graph enforces that boundary.

## Finding 1: Important: Gate the World-dependent work on the actual prerequisite items
Recommendation: fix now

`.atelier/missions/worldcrafter-ejbb/mission.md:28` says `worldcrafter-vv7s` and verification wait for `worldcrafter-ux8o` to land, and line 61 puts the World model, starter folders, and manuscript migration outside this mission. However, `vv7s`, `rmce`, and `of0g` list only this mission's design/shell items as blockers. Once those finish, Atelier can offer World-dependent implementation before the prerequisite exists. `rmce` also needs the new Wiki Article header, although the sequencing paragraph does not name it.

At this commit neither `.atelier/missions/worldcrafter-ux8o/mission.md` nor `docs/shaping/world-ontology.md` exists. The current manuscript adapter still reads the legacy outline, and `app/src/story/story.ts` has no `WikiFolder`. Checking for that type as suggested by `architecture.md:19` would not establish that the Article sheet, backlinks, real scene creation, or live layers have landed.

The separate proposed `worldcrafter-ux8o` branch assigns those deliverables to `worldcrafter-htym` (storage/folders), `worldcrafter-xwae` (real manuscript/layers), and `worldcrafter-v21q` (Article sheet/backlinks). Once those prerequisite records are available to the plan, add item-level blockers for the consumers: the stacked sidebar needs the model and real manuscript; Talk backstage needs the Article sheet; the final walkthrough needs all of them, directly or transitively. Either gate `of0g` on the Article sheet too or explicitly prove its walking skeleton using existing sheets and defer Wiki integration to a dependent item. Include the referenced settled ontology brief before `oo8z` codifies it. This preserves the intended split between missions without letting an implementer rebuild the excluded model inside the UI work.

## Finding 2: Useful: Carry pane resizing into the shell item's acceptance checks
Recommendation: defer

For `worldcrafter-of0g`: `.atelier/missions/worldcrafter-ejbb/mission.md:41` promises panes that can be resized and restored, but the shell item's Goal and Done when (`.atelier/items/worldcrafter-of0g/item.md:23-30`) cover split, focus, close, reload, and migration without resizing. Its proposed state also omits any size representation. The implementer can choose the mechanism, but should explicitly verify resizing two panes and restoring the resulting layout, or have the mission lead remove resizing from the promised first delivery. This can be settled when refining `of0g`.

## Finding 3: Useful: Extend reflow evidence to the new controls and split-pane geometry
Recommendation: defer

For `worldcrafter-fhxl` and `worldcrafter-c3b8`: `.atelier/missions/worldcrafter-ejbb/design.md:9` requires both layers and the inline Generate/Prompt affordance to leave prose geometry unchanged. The acceptance checks cite `bun run measure:layers`, whose current harness (`app/scripts/measure-layers.ts:13-15`, `app/src/demo/measure.ts:64-123`) opens one 1440px demo pane and toggles layer buttons. It never shows/hides the new inline bar or opens Prompt, and cannot establish the invariant in the new narrow split panes.

When implementing these items, extend the geometry comparisons to those interactions and to a split layout, including the transition between no visible gloss and visible notes/slips. That transition matters because `of0g` also reclaims unused gloss width. Update the harness to operate the Layers popover as part of the real interaction. Passing the existing single-pane layer measurement alone should not be reported as proof of every new paint-only behavior.
