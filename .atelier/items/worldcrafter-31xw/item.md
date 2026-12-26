---
schema: atelier.item
schema_version: 3
id: worldcrafter-31xw
title: Build scroll-driven Entity Dossier with Horizon Bar and fractal zoom, and retire Cast
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-31xw-r1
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

- [ ] `article-page.tsx` and its CSS implement the full-width, zero-sidebar **Scroll-Driven Temporal Dossier** matching [comp-dossier.html](../../missions/worldcrafter-4jvf/comp-dossier.html) on both 4K (`780px`–`960px` centered column) and Z Fold (`~499px` with Co-author open): slim sticky **Horizon Bar** (compact entity name, live active Era/date coordinate in `.tabular` `--time`, clickable Era jump strip, `2px` continuous scroll-progress hairline), full-width masthead (`Name`, kind, inline-editable summary, aliases, `⋯` anchored to the title row), and canonical body rendering the Plate document when `documentId` exists or rendering `notes` directly when absent (zero empty center columns, zero silent writes on view).
- [ ] Chronological Era chapters (from `EraConfig` + unplaced events) animate cleanly on scroll with `prefers-reduced-motion: reduce` respected, display linked events with inline animated **fractal zoom** disclosures over `TimeEvent.parentEventId` (`resolveEventHierarchy` cycle-safe), and present clean unboxed vertical sections for Drives, existing Memberships, Linked Scenes (`In the manuscript`), Mentions, and Citations.
- [ ] `Cast` is retired (`planning-cast.tsx`, sidebar World lens, route table—redirecting legacy Cast tabs cleanly), Wiki Folder pages are upgraded into scannable Obsidian & Bone indexes, and orphan/colliding drives have a clear home on People/World.
- [ ] `DESIGN.md` and `app/scripts/shots.ts` are updated for the removed `Cast` page and new Entity Dossier.
- [ ] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-31xw` (on 4K and Z Fold, with and without Co-author open, verified via visual screenshot inspection), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `article-page.tsx`, `article.tsx`, dossier styling, Horizon Bar, inline fractal zoom over `TimeEvent.parentEventId`, retiring `planning-cast.tsx`, Folder index pages, and updating `DESIGN.md` / `shots.ts` for removed `Cast` and new Dossier.
Out: New Schema v2 records (`worldcrafter-jpmc`), unified `worldStateAt` (`worldcrafter-nxmx`), lazy `notes`→Plate conversion, and verb-first Schema v2 predicates (`worldcrafter-gdym`).
