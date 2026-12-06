---
schema: atelier.item
schema_version: 3
id: worldcrafter-c3b8
title: Verify real-world cold start, split panes, Wiki/Manuscript jumps, and inline Generate in browser (widescreen and 860px)
status: approved
mission: worldcrafter-ejbb
labels:
- ui
- verification
priority: medium
blocked_by:
- worldcrafter-vv7s
- worldcrafter-rmce
- worldcrafter-fhxl
- worldcrafter-ah3e
implementers:
- thread:delegated-task:command%3Amcp%3Ad4f9b611-dedc-468c-ae17-66b647ec9af9%3Adelegate-task%3A92e7f733-0ae1-483d-8a05-8d38016ab516
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.797276159Z
---

## Goal

Run an end-to-end real-browser walkthrough of the built app (on a fresh real world, NOT `?demo`) at widescreen (`≥1440px`), laptop (`1280px`), and narrow (`860px`) viewports: verify cold start, creating a scene and a Wiki article in starter folders, splitting a Scene beside a Wiki article and beside its `Talk` backstage, jumping from a Wiki fact backlink to the Manuscript, toggling `Layers ▾` with 0 px reflow, and triggering inline `Generate next` + `Prompt`. Capture screenshots and fix any layout or interaction defects found.

## Done when

- [x] Real-world (non-demo) cold start, folder/article creation, split panes, Talk backstage, bidirectional Wiki ↔ Manuscript jumps, collapsible `Layers ▾`, and inline `Generate next` + `Prompt` are verified in Chromium at `≥1440px`, `1280px`, and `860px`.
- [x] `cd app && bun run measure:layers` reports 0 px prose reflow and `cd app && bun run check` passes.
- [x] Any visual or responsive issues found are fixed and screenshots are recorded in the Report for Sumeet's sign-off.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Fix layout defects in this item. File anything that needs a behaviour change as a new item, so the verification can finish (plan review `1-ldep.6`).
- Check one defect `worldcrafter-of0g` reported: in a narrow split pane, "Split right" wraps onto its own row.
- Moving a tab between panes is `worldcrafter-5eu0`, outside this mission; do not verify it here.
- `worldcrafter-v21q`'s Article sheet has not been seen in a browser. Check its layout at all three widths: the title, the prose column, the Infobox and "In the Manuscript". Screenshot an actor's article for Sumeet, and say in the Report that it no longer has the record sheet's Touches / Touched by list (the Infobox and backlinks replace it), so he can judge whether anything is missed.
- Also walk Settings (`worldcrafter-ah3e`): Test connection against a wrong URL, and Export, then Import into a fresh browser profile through the `?import` page.
- Headless Chrome has no IndexedDB on a `file://` page, which is why `worldcrafter-vv7s` has no screenshot of a fresh world. Serve `app/dist/` over HTTP after `bun run build`: start a static server as a background process, on a port of its own, and stop it before you finish. That is not the dev server `AGENTS.md` forbids, but do not use `vite` or any watch command for it.
- Check what `worldcrafter-vv7s` landed and nobody has seen in a real world: Home in its three states (no model set, no scenes, a scene to continue) with each action, the stacked Story and World sections with a folded book and chapter, the foot's three rows and its "World Talk · N" count, `⌘B` from inside the prose editor, and the drawer at 860px. Screenshot Home and the sidebar at each width.
- Known and filed, so do not fix them here: two books with one title fold together (`worldcrafter-4uym`), no arrow-key movement in the trees (`worldcrafter-xoxn`), no context menus (`worldcrafter-5eu0`), no hint in the Layers popover (`worldcrafter-z2a8`), and Import may replace a world that has content (`worldcrafter-58ir`).
- Save the screenshots for Sumeet in `.atelier/items/worldcrafter-c3b8/screenshots/`, named by width and surface (`1440-home-no-model.png`), and link each from the Report. Keep to about twenty and compress them; a temporary folder does not last until he reads the Report.
- For inline `Generate next` use a scripted local endpoint that speaks the completions API, as the tests' fake model does. Do not call an outside provider.

## Scope

In: real-browser verification, targeted CSS/UI polish fixes, and verification report. Out: new features outside Mission `worldcrafter-ejbb`.

## Report

Every surface the Goal lists works in a fresh real world at 1440, 1280 and 860px. The walk found four layout defects, now fixed in `bff59cb`, and three behaviour defects, filed as items. `bun run measure:layers` reports 0 px prose movement in all three layouts, and `bun run check` passes (2014 tests).

**How it was walked.** `bun run build`, then one Bun process served `app/dist/` over HTTP on a port of its own and, under `/v1`, a scripted fake model that speaks the OpenAI chat and completions APIs and streams a fixed paragraph. Playwright (`playwright-core`, in a scratch folder, not the repo) drove Playwright's Chromium with a profile per run. The server is stopped. No outside provider was called. The headless browser refuses persistent storage, so every screenshot carries the app's "The browser refused persistent storage" notice; a normal browser profile would not show it.

**What was walked, at each width.**
- Cold start in a fresh profile: Home with no model, then (after Settings) with no scenes, then with a scene to continue, each action followed. Settings: Test connection against `http://localhost:1/v1` shows the "Couldn't reach a model server" message, then passes against the fake model.
- New scene, a title and two paragraphs, and an article in the People starter folder through "+ Article".
- Export as JSON, then `?import` in a fresh profile. The import file was the export plus a book with two chapters, a second scene, a fact about Mira Vell, and scene links (Mira in both scenes, planted in the second). The app has no control for a writer to link a scene to an article; only the story agent can, so a hand-made world shows "No scene links it yet" on every article until recognition (`worldcrafter-eh1z`) lands.
- Folding a book and a chapter, the foot's three rows, `Ctrl+B` from inside the prose (it collapses the sidebar, or opens the drawer at 860px, and bolds nothing), and the drawer at 860px.
- Split right from a scene, Mira's article in the new pane, and Talk on the scene opening its Talk page in the other pane (a tab in the one strip at 860px). A topic sent to the fake model streams its reply.
- Wiki → Manuscript: "In the Manuscript" on Mira's article opens the scene. Manuscript → Wiki: the second scene's Subtext note ("Planted · Mira Vell") opens her article.
- `Layers ▾`, its popover inside the pane at every width; inline Generate next at the caret, the AI segment streaming in, and Prompt opening the request slip.

**Fixed (`bff59cb`).**
- In a pane under 960px (a split pane, or the window at 860px) the head took three rows, 113px: tabs, then the stamp, then the controls, with "Split right" on that last row (the defect `worldcrafter-of0g` reported). The tabs and controls now share the first row while they fit, the controls wrapping below the tabs at the right when they don't, and the stamp goes under them: 79px at 860px and in a 490px pane with two tabs. With many tabs open the head still takes three rows. The Layers popover hangs from the button's right edge again. I amended the ≤860px line in `DESIGN.md` to say this, since it had said the head row wraps whole under the tabs.
- "Split right" showed, disabled, at 860px and below. DESIGN.md says it hides; it does now.
- The foot's World Talk was marked current on a scene's Talk page (`/talk?about=…`), because the link matched the search partially. It now matches `/talk` exactly; `sidebar.app.test.tsx` checks both pages and fails without the fix.
- The Wiki tree folded with text triangles (▾ ▸) while Story, the section heads, books and chapters used the outline chevron. Both trees now use one `Chevron` (`app/src/app/chevron.tsx`).

**Filed, needing a behaviour change.**
- `worldcrafter-598n`: an unsent "New topic" keeps its tab across a reload, which then shows "This topic doesn't exist (any more)". The walk left two such tabs.
- `worldcrafter-t4nh`: the Prompt slip says "Not a scene: facts as at the start of the story" and "No world cards" for every scene made with New scene, because it reads the position from the older timeline store.
- `worldcrafter-zqqn`: an article's backlinks number scenes 1 and 2 where the sidebar, tab and margin say 1.1 and 2.1.

**For Sumeet to judge.**
- Mira Vell's article ([1440](screenshots/1440-article-actor.png), [860](screenshots/860-article-actor.png); in a split at [1440](screenshots/1440-split-scene-article.png) and [1280](screenshots/1280-split-scene-article.png)) no longer has the record sheet's Touches / Touched by list. The Infobox and "In the Manuscript" replace it. The Infobox shows what she holds (drives, memberships, knowledge, facts, events she takes part in), and "In the Manuscript" shows the scenes that name her and the facts, events, drives and open questions that do, grouped by kind. Her article in this world shows only Drives and Facts, because the rest are empty; check whether a record you rely on in Touches has no place in either.
- New scene leaves focus on the page, not in the title or the prose, so a writer clicks before typing. "+ Article" focuses its name field. I did not change it.
- The AI segment draws a red outline around its box (see [1280](screenshots/1280-generated.png)); it reads as doubled at a glance.

**Screenshots** (in `screenshots/`, palette-compressed, 586KB together):
- Home: [1440 no model](screenshots/1440-home-no-model.png), [1440 no scenes](screenshots/1440-home-no-scenes.png), [1440 continue](screenshots/1440-home-continue.png), [1280 continue](screenshots/1280-home-continue.png), [860 no model](screenshots/860-home-no-model.png).
- Sidebar: [1440, book folded](screenshots/1440-sidebar-book-folded.png), [1280, chapter folded](screenshots/1280-sidebar-chapter-folded.png), [860 drawer, chapter folded](screenshots/860-sidebar-drawer.png).
- Article: [1440](screenshots/1440-article-actor.png), [860](screenshots/860-article-actor.png).
- Split and Talk: [1440 scene + article](screenshots/1440-split-scene-article.png), [1440 scene + Talk](screenshots/1440-talk.png), [1280 scene + article](screenshots/1280-split-scene-article.png), [1280 scene + Talk](screenshots/1280-split-scene-talk.png), [860 Talk tab](screenshots/860-talk.png).
- Manuscript → Wiki: [1440 Planted note](screenshots/1440-scene-planted-note.png).
- Layers and Generate: [1440 Generate next at the caret](screenshots/1440-inline-generate.png), [1280 AI segment](screenshots/1280-generated.png), [860 Layers popover](screenshots/860-layers.png), [860 Prompt slip](screenshots/860-prompt.png).
- Settings: [1440 wrong URL](screenshots/1440-settings-wrong-url.png).

**Measured.** `cd app && bun run measure:layers`, after the round-1 fix: one pane at 1440px, slowest toggle 28.9 ms; two panes at 2560px, 15.9 ms; a 900px pane, 18.2 ms. Every one of the 42 movement samples is a finite 0, and the popover is inside the pane in each layout.

My first run reported 0 px wrongly (review finding `1-xoxn.1`). In the 900px pane, notes or the request slip made the page overflow, and its scrollbar took 15px from the prose, so lines rewrapped. The page script marked that as `Infinity`, CDP returned it as `null`, and `Math.max` read `null` as 0. Now:
- `app/src/demo/measure.ts` records `null` for a step whose boxes can't be compared, and `app/scripts/measure-verdict.ts` counts anything but a finite 0 as movement, with `measure-verdict.test.ts` covering the null case. On the unfixed CSS the harness fails on "toggle world, toggle time, open the request slip (Prompt)".
- `.page` reserves the scrollbar's gutter (`scrollbar-gutter: stable`), so an overflowing page no longer narrows the prose.

The screenshots were taken before the gutter fix. In a browser with classic scrollbars, every page is now 15px narrower on the right; nothing else in them changes.

**Lead, 2026-12-06: the screenshots were retaken.** The 21 files in `screenshots/` are now the mission's close verifier's, taken at `6c0f69e` after every fix above, under the same names. The first set showed the three-row pane head this item removed. The world in them is the verifier's (scenes "The Letter" and "The Bridge"), so the captions above still say what each shows, but the words on the page differ.

### Responses

- 1-xoxn.1: fixed in ec298f7ce27052e580cdfaae0e1ea65ec66bf401
