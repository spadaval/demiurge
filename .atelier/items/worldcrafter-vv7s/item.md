---
schema: atelier.item
schema_version: 3
id: worldcrafter-vv7s
title: Build vertically stacked Story + World Wiki sidebar with a quiet foot, and actionable cold-start Home
status: building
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

- [ ] The sidebar stacks two collapsible sections, **Story** and **World**, with no `Manuscript / World / Topics` tab switch. Each folds from its heading by click, Enter or Space, scrolls on its own when both are open, and keeps its fold state per world.
- [ ] **Story** holds the Manuscript tree in reading order with the chronology spark, Drafts when there are any, the four Story lenses with a count only when it is not zero, and "+ Scene". **World** holds Cast & Drives, then the Wiki tree from `worldcrafter-okua` with its "+ Folder" and "+ Article" and every action it has today.
- [ ] The foot has three quiet rows: "Settings" (opening `/settings`), "World Talk" and "Open topics". "World Talk" carries a count only when the World inbox holds model-raised open topics or kept contradictions, and the count opens the World inbox. At zero nothing shows: "Nothing in the world inbox" is gone, and so is the footer's model line.
- [ ] The whole sidebar collapses with `⌘B` and the toggle at its head, and the panes take its width. The "Speaking in this scene" panel is gone.
- [ ] Cold-start `HomePage` follows `DESIGN.md` (Home): the world's name, one line of state, and one primary button for that state ("Set up a model", "Start the first scene", or "Continue" the last scene edited), with "New scene", "New article" and "Start World Talk" beneath as text actions. Each action works in a fresh non-demo world.
- [ ] App tests cover both sections visible together in a fresh non-demo world, folding, the foot at zero and with a count, `⌘B`, and each Home state. `cd app && bun run build && bun run measure:layers` still reports 0 px, and `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Do not rebuild the Wiki tree. Move `worldcrafter-okua`'s component into the World section and restyle only what `DESIGN.md` asks.
- `SpeakersPanel` in `app/src/app/rail.tsx` goes because `DESIGN.md`'s sidebar has no such panel and the `Layers ▾` popover lists the scene's speakers with their swatches.
- `worldcrafter-rmce` runs alongside this item and does not touch `app/src/app/rail.tsx`.
- `worldcrafter-rmce` landed the sheets the foot links to: World Talk at `/talk` (`WORLD_TALK_TAB`) and the open-topics index at `/topics` (`OPEN_TOPICS_TAB`). It left the rail's old `TopicsPanel` and `InboxFoot` in `app/src/app/topics.tsx` for this item to remove.

## Scope

In: `app/src/app/rail.tsx`, `app/src/app/topics.tsx` (removing the rail's old panels), `app/src/app/pages.tsx` (`HomePage`), `app/src/app/shell.tsx` for the collapse, `app/src/app/styles.css`, and tests. Out: the Settings sheet (`worldcrafter-ah3e`), the Talk action on page heads (`worldcrafter-rmce`), inline Generate and Layers (`worldcrafter-fhxl`).
