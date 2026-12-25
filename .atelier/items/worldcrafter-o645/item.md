---
schema: atelier.item
schema_version: 3
id: worldcrafter-o645
title: Rework visual system to Obsidian & Bone tokens and update DESIGN.md
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8892f929-2bcd-48c9-831f-f222283badbb%3Adelegate-task%3Aimpl-worldcrafter-o645-r1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:58.717Z
---

## Goal

Land the complete **Obsidian & Bone** visual foundation once in `app/src/app/styles.css`, `app/src/app/controls.css`, and `DESIGN.md`—matching the settled reference comp [comp-dossier.html](../../missions/worldcrafter-4jvf/comp-dossier.html)—so every subsequent screen builds directly in the target aesthetic with verified WCAG AA contrast.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §1 for the full token mapping and all amended `DESIGN.md` rules.

## Ready for review

- [ ] `app/src/app/styles.css` and `app/src/app/controls.css` update every colour token in the complete Obsidian & Bone mapping (`--rail` `#090a0d`, `--ground` `#0e1015`, `--field` `#12151d`, `--raised` `#151821`, `--popover` `#181c27`, `--selected` `#1a1f2b`, `--hover` `#1c202c`, `--scrim`, `--rule` `#232836`, `--rule-strong` `#343c50`, `--field-rule` `#5d667c`, `--ink` `#f7f7f5`, `--ink-2` `#b5bcc9`, `--ink-3` `#848ea3`, `--accent` `#fbbf24`, `--tint`, `--brass`, `--time` `#7dd3fc`, `--time-band`, `--good` `#6ee7b7`, `--danger` `#f87171`, `--danger-fill`, `--warn`/`--warn-fill`/`--warn-rule`, `--arc` `#c084fc`, `--ai`/`--ai-wash`, `--subtext`, `--say-*`, `--kind-*`).
- [ ] An automated contrast-ratio unit test asserts that `--ink`, `--ink-2`, `--ink-3`, and all semantic text hues achieve **`>= 4.5:1` WCAG AA** against every surface token from `--rail` through `--hover` (`#1c202c`), and `--field-rule` achieves `>= 3:1` against `--ground`.
- [ ] `DESIGN.md` is updated across every amended rule: Obsidian & Bone token table, layered surface planes with `1px` architectural hairlines between macro regions, clarified One Job Rule (`--accent` focus/chrome only; `--arc` Etudes; `--time` story time & Horizon Bar; `--good` positive/gains; `--danger` destructive/story loss), amended Motion rule (non-bouncing scroll reveals & inline fractal zoom disabled under `prefers-reduced-motion`), wide-screen docked `.side-panel` on structured pages, sentence case everywhere, and explicit anti-slop rules (no 4-col KPI strips, no glowing gradient banners, no boxes around list rows).
- [ ] Tabular monospace utility tokens/classes (`font-variant-numeric: tabular-nums`) are available for era dates, worldline badges, and meters.
- [ ] `cd app && bun run check`, `bun run build`, and `bun run shots <dir>` pass on 4K (`3840×2160`) and Z Fold (`875×915`), with visual screenshot inspection confirming contrast, alignment, and zero overflow.

## Scope

In: Complete global CSS token system (`styles.css`, `controls.css`), automated WCAG contrast unit test, `DESIGN.md` updates, and visual verification via `bun run shots`.
Out: Timeline/Event Editor rebuild (`worldcrafter-8kq9`, `worldcrafter-syza`), Co-author layout changes (`worldcrafter-kv1y`), Entity Dossier redesign (`worldcrafter-31xw`), or story schema records (`worldcrafter-1tm3`, `worldcrafter-jpmc`).
