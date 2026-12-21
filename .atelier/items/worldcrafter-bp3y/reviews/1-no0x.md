---
schema: atelier.review
schema_version: 3
round: 1
commit: f94749e82219b1e7ba204f5515c44a5bedcfdfae
reviewers:
- thread:delegated-task:command%3Amcp%3Aae95b015-c348-4d08-90ef-bad3f3303457%3Adelegate-task%3A5527b91b-0dd4-4f66-a384-f2f88e1c938f
model: null
verdict: changes
created_at: 2026-12-21T17:07:03.101Z
---

## Summary

Reviewed `master...f94749e82219b1e7ba204f5515c44a5bedcfdfae` against mission `worldcrafter-b62u`, `.atelier/missions/worldcrafter-b62u/decisions.md` section 4, and item `worldcrafter-bp3y`.

Checked:
- Pure model logic in `app/src/story/scene-check.ts` against `app/src/story/learning.ts`, `app/src/story/order.ts`, `app/src/time/chronology.ts`, `app/src/story/trash.ts`, and `app/src/story/refs.ts`.
- UI components, inspector/page integration, read-only annotation/prose loading, failure handling, and responsive CSS in `app/src/app/scene-check.tsx`, `app/src/app/inspector.tsx`, `app/src/app/pages.tsx`, `app/src/app/shell.tsx`, `app/src/app/bible.ts`, and `app/src/app/styles.css`.
- Documentation updates in `PRODUCT.md` and `DESIGN.md`, and tests in `app/src/story/scene-check.test.ts` and `app/src/app/scene-check.app.test.tsx`.
- Ran the 21 focused tests (`bun test src/story/scene-check.test.ts src/app/scene-check.app.test.tsx`), `bun run lint` (Biome), and `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` in `app/` — all passed.
- Reproduced edge cases with targeted `bun` probes against `sceneCheck` and the rendered split-pane app (`happy-dom`).

Could not check:
- Full 3,905-test suite (relied on the author's report plus the focused tests, lint, and type-check).
- Live Chromium layout, 320/860/desktop widths, and two-world browser trials (owned by the mission lead).

### Size and Value

- **Complexity:** medium — two new focused modules (`scene-check.ts` and `scene-check.tsx`) integrating with existing chronology, learning, bible, annotation, and split-pane routing contracts.
- **Value:** high — the mission outcome requires an on-demand scene check reachable from written prose and scene records, with beat intentions kept separate from typed tellings.
- **Risk of merging it:** medium — no writes, sessions, or model calls are introduced, and the change is easy to iterate on, but two verified defects cause silent wrong opening-knowledge results and broken mouse/keyboard navigation from split-pane mirrors.

The value is worth the scope and complexity; no shrink or rejection is warranted once the two fix-now findings below are resolved.

## Finding 1: Important: Split-pane mirror unmounts its `At this point` link on `pointerdown` and `focus`

Recommendation: fix now

When a written scene is open in two panes, `DocumentPage` (`app/src/app/pages.tsx:81-82`) renders `<DocumentMirror>` (`live = false`, containing `<SceneCheckLink>` at line 131) in the unfocused pane and `<DocumentView>` (`live = true`) in the focused pane. `Pane` (`app/src/app/shell.tsx:729-743`) attaches `onPointerDownCapture={focus}` and `onFocusCapture={focus}`, which synchronously call `workspace.commands.focusPane(pane.id)`.

In normal mouse or keyboard use on `.document-mirror .scene-check-link`:
1. `pointerdown` (for either a plain click or Ctrl/Meta-click) flips `live` from `false` to `true`, immediately unmounting `<DocumentMirror>` and detaching the `<a>` before `pointerup`/`click` fires (`mirrorLink.isConnected` becomes `false` immediately after `pointerdown`). Because the `mousedown` target is removed from the DOM before `mouseup` (and `DocumentView` adds `.head-margin` above the title, shifting the replacement link down), real browsers drop the click instead of navigating or opening the scene record beside it.
2. Focusing the link via keyboard Tab triggers `onFocusCapture={focus}`, detaching the link and dropping `document.activeElement` to `BODY`, so keyboard users cannot Tab to and activate `At this point` from a mirror pane.

The split-pane test (`app/src/app/scene-check.app.test.tsx:226-237`) did not catch this because it dispatched a bare synthetic `MouseEvent("click", { ctrlKey: true })` directly on `.document-mirror .scene-check-link` without `pointerdown` or `focus`.

Fix the split-pane mirror interaction so clicking, Ctrl/Meta-clicking, and Tabbing to `.document-mirror .scene-check-link` preserve the link and navigate as expected, and cover `pointerdown` and `focus` in the split-pane test.

## Finding 2: Important: Fallback viewpoint check violates the opening boundary and leaks manuscript order and alphabetical ties

Recommendation: fix now

In `app/src/story/scene-check.ts:87-137`, when the viewpoint character has no explicit `Knowledge` record for a tracked `ref`, `sceneCheck` falls back to `viewpointGap(story, viewpoint.id, ref, opens, index)` and reports `"Held by recorded participation or disclosure"` whenever `ordered && gap === undefined`. Because `viewpointGap`'s `shownFrom` (`app/src/story/learning.ts:355-357, 460-509`) uses non-strict `<=` on `storyPlaces` and falls back to manuscript order for unplaced scenes, this produces wrong opening-state claims in three reproduced cases:

1. **Opening-versus-during boundary violated at `opens`:** If Mara participates in `discovery` (or an object participates with Mara in `discovery`, or Mara tells a version of `discovery`), and another character tracks it, `shownFrom` returns `[place("discovery")]` and `p <= place("discovery")` succeeds. `sceneCheck` then labels `event:discovery` and `object:key` as `"Held by recorded participation or disclosure"` under **Viewpoint at opening** ("Opening before `discovery` happens"), before `discovery` has happened — contradicting how explicit `since: "discovery"` records are treated.
2. **Unplaced scenes (`depicts: []`) leak manuscript order into story-time opening state:** `ordered` only checks `story.timeline.events`, not `story.scenes`. If an earlier-in-manuscript-order scene has `depicts: []`, includes Mara, and reveals a tracked fact `lamp`, `shownFrom` (`learning.ts:504-506`) returns `[-Infinity]` purely from `i < scene`. `sceneCheck` reports `"Held by recorded participation or disclosure"` at opening, and moving that unplaced scene after the checked scene flips Mara's story-time opening knowledge to `"No holding established at opening"`, violating `decisions.md` §4 ("Use story time for events and the viewpoint character, and telling order for the reader").
3. **Simultaneous events still decide fallback holdings alphabetically:** `ordered` accepts `startOrder(e.id, opens) === "same"`. With two events at the exact same position `[2, 2]` (`other` and `discovery`), `eventsInStoryOrder` breaks ties alphabetically (`Alpha` -> rank 0, `Discovery` -> rank 1; `Zeta` -> rank 1, `Discovery` -> rank 0), so `shownFrom` yields `0.5 <= 1` for `"Alpha"` and `1.5 <= 0` for `"Zeta"`. Renaming the simultaneous event from `"Alpha"` to `"Zeta"` flips Mara's opening status for `lamp` between `"Held by recorded participation or disclosure"` and `"No holding established at opening"`, contradicting the comment at `app/src/story/scene-check.ts:85-86`.

Without changing `learning.ts` semantics, `sceneCheck` should verify fallback holdings strictly before `opens` using chronology (rejecting participation/tellings at `opens` itself, unplaced `depicts: []` scenes, and simultaneous/unordered events — and ideally scoping uncertainty to events/scenes that could actually bear on `ref` rather than letting any unrelated unplaced event in the timeline force every fallback row to `"Opening knowledge uncertain"`). Add tests covering all three cases.

## Finding 3: Useful: Scenes depicting nested (`during`) events get an undefined opening instant

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in a7f58c88 and verified in review 2-vkuq. Nested events now supply an opening when the recorded chronology establishes it.

In `app/src/story/scene-check.ts:32-38`, `opens` only checks `span.opens` (selected by `eventsInStoryOrder`, which can break ties alphabetically) and requires `["before", "same"].includes(startOrder(span.opens, id))`. For a scene depicting `storm` and `discovery` with constraint `discovery during storm`, `storm.start <= discovery.start` gives `startOrder("storm", "discovery") === "same_or_before"`, so `opens` becomes `undefined` and every event and holding is reported as uncertain even though `storm` starts no later than every depicted event. Checking for a depicted event whose start is `before`, `same`, or `same_or_before` every other depicted event would preserve constraint-only timing for `during` relationships without guessing when starts are unordered.
