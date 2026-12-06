---
schema: atelier.item
schema_version: 3
id: worldcrafter-vv7s
title: Build vertically stacked Story + World Wiki sidebar with a quiet foot, and actionable cold-start Home
status: in_review
mission: worldcrafter-ejbb
labels:
- ui
- wiki
- settings
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
- worldcrafter-htym
- worldcrafter-9tvf
- worldcrafter-okua
- worldcrafter-ah3e
implementers:
- thread:delegated-task:command%3Amcp%3Ad18ef80a-6757-4a61-ae7f-891c4d43cb49%3Adelegate-task%3A13fdef92-5a00-4df3-aae9-21de4a966025
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.645966458Z
---

## Goal

Replace the mutually exclusive 3-way `Manuscript / World / Topics` rail switch with the vertically stacked IDE sidebar `DESIGN.md` (Sidebar) specifies: **Story** (the Manuscript as `Book › Chapter › Scene`, Drafts, and the Story lenses) above **World** (Cast & Drives, then the Wiki folder tree), both visible at once, with a foot that reaches Settings, World Talk and the open topics. Upgrade `HomePage` so a cold start names the next step.

The lead reshaped this item on 2026-12-06. The Wiki tree and its create, rename, move and delete actions landed in `worldcrafter-okua`; this item keeps that tree and moves it into the World section. The Settings sheet is `worldcrafter-ah3e`. The sidebar foot, with its zero-noise attention count, moved here from `worldcrafter-rmce`, so that one item owns `app/src/app/rail.tsx`.

Owed to the Outcome: writers see Manuscript and World together like an IDE file tree, with no ambient noise, and a cold start that says what to do.

## Done when

- [x] The sidebar stacks two collapsible sections, **Story** and **World**, with no `Manuscript / World / Topics` tab switch. Each folds from its heading by click, Enter or Space, scrolls on its own when both are open, and keeps its fold state per world.
- [x] **Story** holds the Manuscript tree in reading order with the chronology spark, Drafts when there are any, the four Story lenses with a count only when it is not zero, and "+ Scene". **World** holds Cast & Drives, then the Wiki tree from `worldcrafter-okua` with its "+ Folder" and "+ Article" and every action it has today.
- [x] The foot has three quiet rows: "Settings" (opening `/settings`), "World Talk" and "Open topics". "World Talk" carries a count only when the World inbox holds model-raised open topics or kept contradictions, and the count opens the World inbox. At zero nothing shows: "Nothing in the world inbox" is gone, and so is the footer's model line.
- [x] The whole sidebar collapses with `⌘B` and the toggle at its head, and the panes take its width. The "Speaking in this scene" panel is gone.
- [x] Cold-start `HomePage` follows `DESIGN.md` (Home): the world's name, one line of state, and one primary button for that state ("Set up a model", "Start the first scene", or "Continue" the last scene edited), with "New scene", "New article" and "Start World Talk" beneath as text actions. Each action works in a fresh non-demo world.
- [x] App tests cover both sections visible together in a fresh non-demo world, folding, the foot at zero and with a count, `⌘B`, and each Home state. `cd app && bun run build && bun run measure:layers` still reports 0 px, and `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Do not rebuild the Wiki tree. Move `worldcrafter-okua`'s component into the World section and restyle only what `DESIGN.md` asks.
- `SpeakersPanel` in `app/src/app/rail.tsx` goes because `DESIGN.md`'s sidebar has no such panel and the `Layers ▾` popover lists the scene's speakers with their swatches.
- `worldcrafter-rmce` runs alongside this item and does not touch `app/src/app/rail.tsx`.
- `worldcrafter-rmce` landed the sheets the foot links to: World Talk at `/talk` (`WORLD_TALK_TAB`) and the open-topics index at `/topics` (`OPEN_TOPICS_TAB`). It left the rail's old `TopicsPanel` and `InboxFoot` in `app/src/app/topics.tsx` for this item to remove.

## Scope

In: `app/src/app/rail.tsx`, `app/src/app/topics.tsx` (removing the rail's old panels), `app/src/app/pages.tsx` (`HomePage`), `app/src/app/shell.tsx` for the collapse, `app/src/app/styles.css`, and tests. Out: the Settings sheet (`worldcrafter-ah3e`), the Talk action on page heads (`worldcrafter-rmce`), inline Generate and Layers (`worldcrafter-fhxl`).

## Report

The sidebar now shows the Story and the World together, folds each from its heading, collapses with `⌘B`, and ends in a three-row foot; Home names the next step for the world's state.

**Sidebar (`app/src/app/rail.tsx`).** The `Manuscript / World / Topics` switch is gone. Two sections stack: **Story** (the books' scene trees with the chronology spark, a book's title as a Label only when it has one, "Drafts" when any document is in neither the manuscript nor the Wiki, then Reader-Order, Open Questions, Timeline & Counts and Contradictions) with "+ Scene" on its heading; and **World** (Cast & Drives, then `worldcrafter-okua`'s Wiki tree) with "+ Folder" and "+ Article" on its heading. Lens counts show only when not zero. Each heading is a native `button` with `aria-expanded`, so click, Enter and Space fold it. A heading action unfolds its section first, so the form it opens shows. Open sections are `flex: 0 1 auto` with their own scrolling body, so they split the height by content; a `rule` line divides them.

**State (`app/src/app/sidebar.ts`, new).** A per-world store at `worldcrafter:<world>:sidebar` keeps the folded sections and the collapse, like the layer state. It is in `AppServices` as `sidebar`. It also carries a non-persisted `newArticle` counter so Home's "New article" can open the Wiki's form.

**Wiki tree (`app/src/app/wiki-tree.tsx`).** Not rebuilt. `WikiTree` now hands its heading actions and its body to a render prop so the World section can set them; its forms, row actions and outcome lines are unchanged. It opens its new-article form when `sidebar.newArticle` changes.

**Foot.** Three rows: "Settings" (`/settings`), "World Talk" (`/talk`) and "Open topics" (`/topics`). "World Talk · N" appears only while `worldInbox` holds model-raised open topics or kept contradictions, and the count links to `/inbox`. "Nothing in the world inbox" and the model line are gone. The demo's "held in memory" line stays, as a safety state.

**Collapse (`app/src/app/shell.tsx`, `styles.css`).** `⌘B`/`Ctrl+B` and the toggle at the sidebar's head collapse it on a wide screen; the grid drops to one column and the first pane's 32px toggle brings it back. At 1180px and below the same keys and toggles open and close the drawer instead, and the collapse rules sit in a `min-width: 1181px` query so a collapsed wide layout never hides the drawer. `SpeakersPanel` is deleted, and the rail's `TopicsPanel` and `InboxFoot` are removed from `topics.tsx` (`useNewTopic` is now exported for Home).

**Home (`app/src/app/pages.tsx`).** The world's name in the Display setting ("Untitled world" when a real world has none, which is every IndexedDB world today), one `ink-2` line of state, and one primary button: "Set up a model" (Settings at Models) when no profile is set, "Continue 4 The Ferry" for the most recently saved scene, or "Start the first scene". Beneath it: "New scene", "New article" (unfolds World, un-collapses the sidebar, opens the drawer on narrow screens, and focuses the new-article form) and "Start World Talk" (a new world topic). The writing actions hide in a read-only tab.

**Tests.** New `app/src/app/sidebar.app.test.tsx` runs in a fresh non-demo world: both sections shown together with their contents and no switch, folding and the heading action unfolding, fold state across a reload, the foot at zero and with a count that opens the inbox, `⌘B` and both toggles on a wide window and the drawer on a narrow one, and the three Home states with each of the text actions. `topics.styles.test.ts` checks the scrolling sections and the wide-only collapse rules. Tests that drove the old rail were moved to the foot and World Talk: `topics.app.test.tsx` starts topics from World Talk's "New topic", `inspector.test.tsx` expects the new lens order and no zero count, and `generate.app.test.tsx` reaches Settings from the foot.

**Checks.** `cd app && bun run check`: tsc, Biome and 2012 tests pass. `bun run build && bun run measure:layers`: largest prose movement 0 px in the wide, split and narrow layouts. I looked at the demo at 1440×900 in headless Chrome: the two sections, the spark and the foot render as `DESIGN.md` describes. I could not screenshot a fresh world, because headless `file://` has no IndexedDB, so Home's look is checked by tests only.

**Outside the listed scope:** `services.ts` and `hooks.tsx` (the sidebar store), `wiki-tree.tsx` (the render prop), and the test files above.

**Choices a reviewer may question.** With no model and scenes present, Home still leads with "Set up a model", as `DESIGN.md` lists that state first; the state line then counts the scenes. "Continue" uses the workspace's document order (newest save first), so it is the last scene saved, not the last opened. The Cast & Drives row keeps its count when not zero, as the Story lenses do.

**Round 2.** The Story's manuscript is now a `Book › Chapter › Scene` tree (`treeRows` in `rail.tsx`): a titled book's row, then each chapter's row ("Chapter N" when a chapter run has no title), then its scenes, indented 14px a level. Book and chapter rows are native buttons with `aria-expanded`, fold what is under them, and keep their folds per world in the sidebar store (`tree` in `worldcrafter:<world>:sidebar`). The chronology spark draws one point per visible scene row and is scaled to the whole book, so folding never rescales it; a folded book hides its spark and axis. For `⌘B`, the root cause was the editor: `BoldPlugin` bound the chord. It is now configured with no shortcut (bold stays reachable through Markdown's `**`), and the shell also listens in the capture phase. The new test sends a realistic `keydown` (`code: "KeyB"`, cancelable) from the focused editable. It fails on the round-1 code and passes with either change. New tests: the demo's full tree and chapter and book folding with the spark alignment (`manuscript.app.test.tsx`), and two books with three chapters in a fresh world (`sidebar.app.test.tsx`). `bun run check` passes (2014 tests). `measure:layers` reports 0 px in all three layouts. A headless-Chrome screenshot of the demo shows the tree with each spark point on its scene's row. Not built: arrow-key movement through the tree (`DESIGN.md`, Rows), which no Done when line asks for.

### Responses

- 1-ghn3.1: fixed in d0cd5a5633f23a3520e32d943a9623b7ef18f6e4
- 1-ghn3.2: fixed in d0cd5a5633f23a3520e32d943a9623b7ef18f6e4
