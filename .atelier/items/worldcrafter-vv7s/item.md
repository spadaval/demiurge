---
schema: atelier.item
schema_version: 3
id: worldcrafter-vv7s
title: Build vertically stacked Story + World Wiki sidebar, dedicated Settings page, and actionable cold-start Home
status: open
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
- worldcrafter-v21q
- worldcrafter-okua
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.645966458Z
---

## Goal

Replace the mutually exclusive 3-way `Manuscript / World / Topics` rail switch with a vertically stacked IDE sidebar showing **Story** (Manuscript `Book › Chapter › Scene` + Drafts + Story Mechanics lenses) and **World** (arbitrary nested Wiki folder tree with starter folders, `+ Folder`, `+ Article`, rename, and move) simultaneously; add a dedicated **Settings** page (`/settings` with Models & Samplers, Agent/Prompt defaults, World JSON export/import, and Sync/Storage readiness, keeping `/model` redirecting cleanly); and upgrade `HomePage` so a cold start presents concrete next steps.

Owed to the Outcome: writers see Manuscript and World together like an IDE file tree, manage real Wiki folders/articles, and have one predictable Settings home. Expects `worldcrafter-ux8o` on `master`; detailed checklist to be refined by the mission lead once `worldcrafter-of0g` lands.

## Done when

- [ ] Left sidebar stacks collapsible **Story** and **World** (arbitrary nested Wiki folder tree with folder/article creation, rename, and move) vertically, with no 3-way `Manuscript / World / Topics` tab switcher.
- [ ] Dedicated **Settings** page (`/settings`, with `/model` redirect) is reachable from a single named Settings entry in the sidebar footer and exposes Models & Samplers, Agent/Prompt defaults, and World JSON export/import without swallowing the slip's per-session vs. profile-default overrides.
- [ ] **Settings → Models & Samplers** has a **Test connection** action for the selected profile (Sumeet's planner note, 2026-12-06). It sends through the same path generation uses (direct or the Worker proxy), so it fails where generation would, and it reports in plain words which of these it hit: a mistyped or unreachable URL or a CORS/network error, an auth failure, a missing or unloaded model, or success. Tests cover each outcome against a fake server.
- [ ] Cold-start `HomePage` shows concrete next actions for the current world state; `cd app && bun run check` passes.

## Lead notes

- Settings ships no **Sync & Storage** section in this item (plan review `1-ldep.4`). The app has no sync or storage UI today, and the storage panel is `worldcrafter-ey04`, which waits on Sumeet. The Goal's "Sync/Storage readiness" means only that the page's sections leave room for one.
- Sumeet ruled out two additions to Settings on 2026-12-06: no editor-width setting (pane splits handle width), and no token-probabilities UI (deferred until logprobs in views are designed).
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Build the sidebar's collapse: `⌘B` and the toggle at its head, as `DESIGN.md` specifies. `worldcrafter-of0g` left it to this item.
- Remove the sidebar's "Speaking in this scene" panel (`SpeakersPanel` in `app/src/app/rail.tsx`). `DESIGN.md`'s sidebar has no such panel, and the `Layers ▾` popover from `worldcrafter-fhxl` lists the scene's speakers with their swatches.

## Scope

In: `app/src/app/rail.tsx`, `app/src/app/model-settings.tsx` (or new `settings.tsx`), `app/src/app/pages.tsx`, `app/src/app/router.tsx`, `app/src/app/styles.css`, and tests. Out: Talk backstage (`worldcrafter-rmce`) and inline Generate/Layers (`worldcrafter-fhxl`).
