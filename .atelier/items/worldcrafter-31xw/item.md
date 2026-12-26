---
schema: atelier.item
schema_version: 3
id: worldcrafter-31xw
title: Build scroll-driven Entity Dossier with Horizon Bar and fractal zoom, and retire Cast
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-31xw-r1
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-31xw-1-gyhs
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:39:00.946Z
---

## Goal

Replace the borderless 2-column `.article-page` + unedged junk drawer with the settled **Scroll-Driven Temporal Dossier** matching [comp-dossier.html](../../missions/worldcrafter-4jvf/comp-dossier.html) (zero internal sidebar, slim sticky Horizon Bar, immediate `notes` display, animate-on-scroll Era chapters, inline fractal zoom disclosures) on existing story data, and retire the redundant `Cast` page.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §4 for exact layout, Horizon Bar, and anti-slop constraints.

Owes mission criteria 6 and 8:
- Rebuild `article-page.tsx` and its CSS as a full-width, zero-sidebar Scroll-Driven Temporal Dossier on both 4K and Z Fold (including at `~499px` with Co-author open):
  - Slim sticky **Horizon Bar** with compact entity name, live active Era/date coordinate (`--time` tabular monospace), clickable Era jump strip, and continuous `2px` scroll-progress hairline.
  - Full-width masthead (`Name`, kind, inline-editable timeless summary, aliases, `⋯` anchored to the title row).
  - Canonical body directly under masthead rendering the Plate document when `documentId` exists, or rendering `notes` directly when no document exists (zero empty center columns, zero silent writes on view).
  - Animate-on-scroll chronological Era chapters (respecting `prefers-reduced-motion: reduce`) displaying linked events with inline animated **fractal zoom** disclosures (`parentEventId` children), plus clean vertical sections for Drives, existing Memberships, Linked Scenes (`In the manuscript`), Mentions, and Citations.
- Retire `Cast` (`planning-cast.tsx`, sidebar lens, route table—redirecting legacy Cast tabs cleanly), upgrade Wiki Folder collection pages into scannable Obsidian & Bone indexes, and provide a clear home for orphan/colliding drives.

## Ready for review

- [x] `article-page.tsx` and its CSS implement the full-width, zero-sidebar **Scroll-Driven Temporal Dossier** matching [comp-dossier.html](../../missions/worldcrafter-4jvf/comp-dossier.html) on both 4K (`780px`–`960px` centered column) and Z Fold (`~499px` with Co-author open): slim sticky **Horizon Bar** (compact entity name, live active Era/date coordinate in `.tabular` `--time`, clickable Era jump strip, `2px` continuous scroll-progress hairline), full-width masthead (`Name`, kind, inline-editable summary, aliases, `⋯` anchored to the title row), and canonical body rendering the Plate document when `documentId` exists or rendering `notes` directly when absent (zero empty center columns, zero silent writes on view).
- [x] Chronological Era chapters (from `EraConfig` + unplaced events) animate cleanly on scroll with `prefers-reduced-motion: reduce` respected, display linked events with inline animated **fractal zoom** disclosures over `TimeEvent.parentEventId` (`resolveEventHierarchy` cycle-safe), and present clean unboxed vertical sections for Drives, existing Memberships, Linked Scenes (`In the manuscript`), Mentions, and Citations.
- [x] `Cast` is retired (`planning-cast.tsx`, sidebar World lens, route table—redirecting legacy Cast tabs cleanly), Wiki Folder pages are upgraded into scannable Obsidian & Bone indexes, and orphan/colliding drives have a clear home on People/World.
- [x] `DESIGN.md` and `app/scripts/shots.ts` are updated for the removed `Cast` page and new Entity Dossier.
- [x] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-31xw` (on 4K and Z Fold, with and without Co-author open, verified via visual screenshot inspection), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `article-page.tsx`, `article.tsx`, dossier styling, Horizon Bar, inline fractal zoom over `TimeEvent.parentEventId`, retiring `planning-cast.tsx`, Folder index pages, and updating `DESIGN.md` / `shots.ts` for removed `Cast` and new Dossier.
Out: New Schema v2 records (`worldcrafter-jpmc`), unified `worldStateAt` (`worldcrafter-nxmx`), lazy `notes`→Plate conversion, and verb-first Schema v2 predicates (`worldcrafter-gdym`).

## Report

An article is now read down one page, and the Cast page is gone. Nothing changes in what is stored.

**The dossier** (`article-page.tsx`, `dossier.css`, `horizon-bar.tsx`, `dossier-model.ts`)
- One column, 780px wide and 960px on 4K: name, summary, text, events era by era, then motivations, memberships, facts, scenes, mentions and citations. A part with nothing in it isn't shown. "Add to the story" at the end offers the motivation, fact, scene link and notes that are missing.
- The Horizon Bar gives the date of the event being read, jumps to each era, and has the 2px progress line. With the Co-author open on the Fold the eras scroll inside the bar.
- Notes stand in the text's place until an article has a text. A test checks that opening such an article writes nothing.
- Nested events open in place, at once when one of them names the article. An event nested in one already shown isn't listed twice.
- In Chrome with reduced motion, jumps, chapter fades and nested events are instant. The progress line stays, because it is a position like a scrollbar's; `DESIGN.md` says so.

**Cast**
- The address and any saved tab of the old page turn into the People folder's tab, or Home in a world without that folder.
- The People folder lists motivations at odds and those that are nobody's yet. Home has them when there is no such folder.
- Folder pages are indexes: icon, name, what it is about, how many scenes. A person with no summary shows what they want.

**Fixed on the way**
- Scene years on an article now use the era ("1 BT", not "-1").
- A part of a year without a calendar no longer prints as "year.002 to 12.003". The timeline uses the same function.
- An article's empty Citations heading is gone. Cite is still on selected text.

**Limits**
- An article's eras hold the events it takes part in (`participants`). Joining a group or a motivation turning is in its own part, not among the events, until `worldcrafter-gdym`.
- The demo has no eras, so `scripts/dossier-seed.ts` makes an invented world for the screenshots. I left the demo alone because `worldcrafter-8kq9` is working on the timeline.
- `worldcrafter-syza` is still named in `DESIGN.md` as not built.

**Checks**
- `bun run check`'s three parts pass: types, Biome, and 6,263 tests, run as two shards to fit this machine's memory.
- `bun run build` passes, and `bun run shots /tmp/shots-31xw` took all 420 pictures with no failure. After one last change to `dossier.css` (nested events stack below 760px) I retook the article ones and reran the style tests. I looked at the dossier on 4K, the Fold and the Fold on its side, with and without the Co-author, and at the People folder on 4K and the Fold.
- `bun run check:first-prose` passes: the first words typed in an article are all kept.
- `bun scripts/check-private-terms.ts --range master..HEAD` exits 0 but scanned nothing: this machine has no `~/.config/demiurge/private-terms.txt`, and the script skips without one. The only new story text is the invented world in `scripts/dossier-seed.ts`, which is built on the names in `comp-dossier.html`. Run the check where the list exists before relying on it.

**After review 1-gyhs** (another implementer thread took over for its three conditions)
- First notes the storage refused are on the article again, with the error and Try again, when you come back from Home. Notes typed in stay on the page until it is left, even once emptied.
- An undated event made of dated ones counts from the first of them to the last, in the article's dates and in its place among the others. The same order now holds inside nested events. Where such an event is also part of a dated one, the dates inside it win, because those are the ones shown.
- A folder counts its scenes in one pass, once per saved change instead of on every key. With 250 articles and 1,000 events the count went from 3.0 seconds to under 2 ms.

### Responses

- 1-gyhs.1: fixed in a9136132969e7db6cedbe2661dfd03efa9d766d2
- 1-gyhs.2: fixed in a9136132969e7db6cedbe2661dfd03efa9d766d2
- 1-gyhs.3: fixed in a9136132969e7db6cedbe2661dfd03efa9d766d2
