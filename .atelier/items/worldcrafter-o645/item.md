---
schema: atelier.item
schema_version: 3
id: worldcrafter-o645
title: Rework visual system to Obsidian & Bone tokens and update DESIGN.md
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:58.717Z
---

## Goal

Land the settled **Obsidian & Bone** visual foundation once in `app/src/app/styles.css`, `app/src/app/controls.css`, and `DESIGN.md` so that every new screen (`worldcrafter-1tm3`, `worldcrafter-kv1y`, `worldcrafter-31xw`, `worldcrafter-jpmc`) builds directly in the target aesthetic instead of being styled twice.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §1 for exact color tokens, typography rules, and anti-slop discipline.

## Ready for review

- [ ] `app/src/app/styles.css` and `app/src/app/controls.css` adopt the Obsidian & Bone surface hierarchy (`#090a0d` rail, `#0e1015` ground, `#151821` elevated, `#1c202c` hover, `#232836` / `#343c50` hairlines), bone ink (`#f7f7f5` / `#b5bcc9` / `#6c7486`), and crisp semantic accents (`#7dd3fc` time/sky, `#6ee7b7` gain/mint, `#f87171` danger/red, `#fbbf24` arc/accent gold) while preserving Vermilion (`--ai`) strictly for manuscript AI text and ensuring accessible contrast on all existing pages.
- [ ] `DESIGN.md` is updated to reflect the Obsidian & Bone tokens, layered surface planes with `1px` architectural hairlines between macro regions, wide-screen docked `.side-panel` rules for structured pages, anti-slop rules (no KPI strips, no glowing gradient banners, no boxes around individual list rows), and `prefers-reduced-motion` rules.
- [ ] Tabular monospace utility tokens/classes are available for era dates, worldline badges, and numeric meters.
- [ ] `cd app && bun run check`, `bun run build`, and `bun run shots <dir>` pass on both 4K (`3840×2160`) and Z Fold (`875×915`), and the screenshots are visually inspected for contrast, alignment, and zero overflow.

## Scope

In: Global CSS tokens, shared controls (`styles.css`, `controls.css`), `DESIGN.md` updates, and visual verification via `bun run shots`.
Out: Rebuilding the Timeline/Event Editor (`worldcrafter-1tm3`), Co-author layout changes (`worldcrafter-kv1y`), Entity Dossier redesign (`worldcrafter-31xw`), or new story schema records (`worldcrafter-jpmc`).
