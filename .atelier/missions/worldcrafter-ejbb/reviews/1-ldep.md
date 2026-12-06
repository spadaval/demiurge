---
schema: atelier.review
schema_version: 3
round: 1
commit: 74a4f1487cf0820f5a66f0752f7a295c4a108202
reviewers:
- thread:delegated-task:command%3Amcp%3Ac9187672-ffc6-4a59-b830-4feed80ea78f%3Adelegate-task%3A96cf49f7-d7fb-4a7d-8075-b39e29c9bb5e
model: claude-opus-5-5
verdict: changes
created_at: 2026-12-06T06:50:40.940306940Z
---

## Summary

I read the mission, `architecture.md`, `design.md`, the six items and `docs/shaping/demiurge-ux.md` at 74a4f14, and checked their claims against the code and against the `worldcrafter-ux8o` plan on its own branch (`worldcrafter-ux8o`, 6745c66). I checked `DESIGN.md` (the One Page Rule at line 277, the Paint-Only Rule at line 279, the 340px gloss column at line 256), `app/scripts/measure-layers.ts` and `app/src/demo/measure.ts` (what `bun run measure:layers` actually measures), `app/src/workspace/tabs.ts`, `app/src/app/router.tsx` (`/model` exists, no `/settings`), `app/src/app/rail.tsx` (the `role="tablist"` switch), `app/src/talk/inbox.ts` (the inbox already counts only model-raised open topics and contradictions, which matches the attention-indicator rule), `app/src/talk/records.ts` (topic scopes `world`, `scene`, `passage`, `record`) and `app/src/app/anchored-talk.tsx` (passage Talk already exists). Every item and mission the plan names exists on `master` except the `worldcrafter-ux8o` mission and its items.

The plan matches the settled shaping brief: Forks 2 to 4 and defaults D1 to D5 each land in an item, Fork 1 and D3's "no layer on without a source" sit in `worldcrafter-ux8o`, and the no-gos (no global chat, no 3-way switcher, no special-cased drawer) are kept. I did not build or run the app, and I did not review the `worldcrafter-ux8o` plan itself.

## Finding 1: The dependency on `worldcrafter-ux8o` is wider than stated and no blocker encodes it
Recommendation: fix now

The mission's Sequencing note says only `worldcrafter-vv7s` and `worldcrafter-c3b8` expect `worldcrafter-ux8o` on `master`, and no item lists a `worldcrafter-ux8o` item in `blocked_by`. Once `worldcrafter-oo8z` and `worldcrafter-of0g` are done, `atelier list --startable` will offer `vv7s`, `rmce` and `fhxl` whether or not `ux8o` has landed. At this commit `ux8o` is not on `master` at all: its plan sits unreviewed on branch `worldcrafter-ux8o`.

More items need `ux8o` than the note says:
- `worldcrafter-rmce` puts a `Talk` action on "every Wiki Article header". The Wiki Article sheet is `worldcrafter-v21q`, and Talk scopes for non-actor entities are `worldcrafter-htym`.
- `worldcrafter-vv7s` creates, renames and moves Wiki folders and articles. The folder records, starter folders and folder commands are `worldcrafter-htym` and `worldcrafter-9tvf`. Its Scope lists only UI files, so it cannot build them itself.
- `worldcrafter-fhxl` and `worldcrafter-c3b8` check layers and 0 px reflow on a real world. Real worlds get live layers only from `worldcrafter-xwae` (today `main.tsx` gives them an empty `layerSource`).
- `worldcrafter-c3b8` verifies Wiki to Manuscript jumps, which `worldcrafter-v21q` builds.
- `worldcrafter-of0g` rewrites `shell.tsx`, `router.tsx` and the tab model while `worldcrafter-xwae` (`shell.tsx`, `gloss.tsx`, `manuscript.ts`) and `worldcrafter-v21q` (a new sheet in the current shell) change the same files. Running them in parallel means one of them is rebuilt on the other's shell.

The mission also cites `docs/shaping/world-ontology.md`, which exists only on branch `worldcrafter-ux8o`.

Fix: merge the `ux8o` plan to `master` before this one, then set real blockers (`vv7s` on `htym` and `9tvf`; `rmce` on `v21q`; `fhxl` on `xwae`; `c3b8` on `v21q` and `xwae`; and either `of0g` on `xwae` and `v21q`, or say in the mission that `of0g` goes first and those two are rebuilt on it). Then rewrite the Sequencing note to match.

## Finding 2: Reclaiming the gloss column on demand contradicts the Paint-Only 0 px reflow rule the mission keeps
Recommendation: fix now

`worldcrafter-of0g` (Done when, line 3) and the mission criterion say document panes "reclaim their 340px gloss column width when no gloss notes and no Request/Agent slip are open". The Paint-Only Rule (`DESIGN.md:279`) says turning a layer on never changes a box and must measure zero prose movement. The same mission says showing the inline `Generate`/`Prompt` affordance never moves the prose (`design.md` §1, `fhxl`).

These cannot both hold as written. Turn on Notes or World in a scene that has notes, or press `Prompt` to open the Request slip, and the gloss column comes back. Then either the prose column changes width or position, or the pane widens and the neighbouring pane's prose moves. `app/src/demo/measure.ts:45-57` compares each block's `left`, `top` and `width`, so either counts as reflow. The Authority section reserves any Paint-Only violation for Sumeet, so an implementer cannot resolve this alone.

Fix: state in the mission and `design.md` a reclaim rule that no layer toggle or slip open can trigger. One rule that fits: decide the gloss column by pane width, not by what is open. A pane too narrow for it uses the existing ≤860px layout, where gloss notes and the slip follow the prose as a keyed list (`DESIGN.md:263`), applied per pane with a container query. Alternatively, ask Sumeet to approve the reflow explicitly. Then add the chosen rule to `of0g`'s Done when.

## Finding 3: `bun run measure:layers` does not measure the new reflow risks the criteria rely on it for
Recommendation: fix now

The mission criterion for `worldcrafter-fhxl` and Done when lines in `fhxl` and `c3b8` use `bun run measure:layers` as the proof of 0 px reflow. That script (`app/scripts/measure-layers.ts:13-21`, `app/src/demo/measure.ts:71-75`) opens `?demo` in a single 1440px window and clicks `.layer-toggles [data-layer=...]` buttons in the masthead. It does not measure:
- the inline `Generate next`/`Prompt` bar appearing, or following the caret from block to block;
- opening the Request slip from `Prompt`;
- layer toggles in a split pane or a narrow pane;
- a real (non-demo) world.

These are the new reflow risks this mission adds. `fhxl` also removes the `.layer-toggles` strip the script clicks, so the script will fail for a reason unrelated to reflow. As written, the criterion can pass while the risk it names goes unmeasured.

Fix: in `fhxl`'s Done when, say what the measurement must cover: toggles driven through the `Layers ▾` popover, the inline bar shown and moved between blocks, and the slip opened from `Prompt`. Add to `c3b8` that it runs in a two-pane split. The mechanism stays the implementer's.

## Finding 4: The Settings sections differ between `design.md`, the mission and `worldcrafter-vv7s`
Recommendation: defer

`design.md` §5 gives Settings four sections, including **Sync & Storage**, and `vv7s`'s Goal mentions "Sync/Storage readiness". The mission criterion and `vv7s`'s Done when list only Models, Prompt defaults and World JSON export/import. Snapshot thinning and the storage panel are `worldcrafter-ey04`, which waits on Sumeet. `vv7s`'s implementer will not know whether to build a Sync & Storage section. For `worldcrafter-vv7s`: say whether it ships a placeholder section, a sync status, or nothing until `ey04`.

## Finding 5: The architecture says hotspot files are owned in sequence, but the blockers let three items run in parallel
Recommendation: no action

`architecture.md` (Hotspot Files) says `tabs.ts`, `tab-routes.ts`, `shell.tsx` and `router.tsx` are "owned sequentially by `of0g`, then extended by `vv7s`, `rmce`, `fhxl`". All three of those are blocked only by `oo8z` and `of0g`, so they can run at once. `vv7s` and `rmce` both list `rail.tsx` and `pages.tsx`, and all three list `styles.css`. That costs merge conflicts, not correctness. The lead should either chain them or accept the conflicts, and the architecture note should say which.

## Finding 6: `worldcrafter-c3b8` fixes "any" defect it finds, with no bound
Recommendation: defer

`c3b8`'s third Done when line fixes every visual or responsive issue found. A walkthrough at three widths across six features can turn up defects that belong in their own items. For `worldcrafter-c3b8`: fix layout defects in this item, and file anything that needs a behaviour change as a new item so the verification can finish. Separately, `docs/shaping/demiurge-ux.md` points to its problem brief and decision map under `/tmp`, which will not survive. That needs no action for this plan, but the brief alone is the durable record.
