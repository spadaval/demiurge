---
schema: atelier.item
schema_version: 3
id: worldcrafter-o645
title: Rework visual system to Obsidian & Bone tokens and update DESIGN.md
status: in_review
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

- [x] `app/src/app/styles.css` and `app/src/app/controls.css` update every colour token in the complete Obsidian & Bone mapping (`--rail` `#090a0d`, `--ground` `#0e1015`, `--field` `#12151d`, `--raised` `#151821`, `--popover` `#181c27`, `--selected` `#1a1f2b`, `--hover` `#1c202c`, `--scrim`, `--rule` `#232836`, `--rule-strong` `#343c50`, `--field-rule` `#5d667c`, `--ink` `#f7f7f5`, `--ink-2` `#b5bcc9`, `--ink-3` `#848ea3`, `--accent` `#fbbf24`, `--tint`, `--brass`, `--time` `#7dd3fc`, `--time-band`, `--good` `#6ee7b7`, `--danger` `#f87171`, `--danger-fill`, `--warn`/`--warn-fill`/`--warn-rule`, `--arc` `#c084fc`, `--ai`/`--ai-wash`, `--subtext`, `--say-*`, `--kind-*`).
- [x] An automated contrast-ratio unit test asserts that `--ink`, `--ink-2`, `--ink-3`, and all semantic text hues achieve **`>= 4.5:1` WCAG AA** against every surface token from `--rail` through `--hover` (`#1c202c`), and `--field-rule` achieves `>= 3:1` against `--ground`.
- [x] `DESIGN.md` is updated across every amended rule: Obsidian & Bone token table, layered surface planes with `1px` architectural hairlines between macro regions, clarified One Job Rule (`--accent` focus/chrome only; `--arc` Etudes; `--time` story time & Horizon Bar; `--good` positive/gains; `--danger` destructive/story loss), amended Motion rule (non-bouncing scroll reveals & inline fractal zoom disabled under `prefers-reduced-motion`), wide-screen docked `.side-panel` on structured pages, sentence case everywhere, and explicit anti-slop rules (no 4-col KPI strips, no glowing gradient banners, no boxes around list rows).
- [x] Tabular monospace utility tokens/classes (`font-variant-numeric: tabular-nums`) are available for era dates, worldline badges, and meters.
- [x] `cd app && bun run check`, `bun run build`, and `bun run shots <dir>` pass on 4K (`3840×2160`) and Z Fold (`875×915`), with visual screenshot inspection confirming contrast, alignment, and zero overflow.

## Scope

In: Complete global CSS token system (`styles.css`, `controls.css`), automated WCAG contrast unit test, `DESIGN.md` updates, and visual verification via `bun run shots`.
Out: Timeline/Event Editor rebuild (`worldcrafter-8kq9`, `worldcrafter-syza`), Co-author layout changes (`worldcrafter-kv1y`), Entity Dossier redesign (`worldcrafter-31xw`), or story schema records (`worldcrafter-1tm3`, `worldcrafter-jpmc`).

## Report

Every page now has the Obsidian & Bone palette, and a test stops a colour that is hard to read from going in. `styles.css` has every value in design.md §1.

**Contrast.** `app/src/app/contrast.test.ts` reads the real values from `styles.css` and measures the three inks and all 21 hues on the seven surfaces. It also fails when a colour token is added that it doesn't name, and when the values in `DESIGN.md` differ from the stylesheet's. I broke `--ink-3`, `--field-rule` and the token list on purpose, and it failed on each. The lowest ratios, all on `--hover` unless said:

| Token | Ratio |
| --- | --- |
| `--ink` | 15.15:1 |
| `--ink-2` | 8.51:1 |
| `--ink-3` | 4.94:1 (5.78:1 on `--ground`) |
| `--kind-magic` | 5.48:1, the lowest hue |
| `--danger` | 5.87:1 |
| `--arc` | 6.15:1 |
| `--ai` | 6.18:1 |
| `--time` | 9.75:1 |
| `--good` | 10.66:1 |
| `--field-rule` on `--ground` | 3.31:1 |

`--field-rule` is 2.96:1 on `--popover`, where the Layers switches are. The item asks only for `--ground`, and a switch's knob is 5:1, so I left the value in design.md alone.

**Changed besides the values**

- A 1px `--rule` now parts the sidebar and the tab strip from the page. The co-author and the document's bar had one already. The strip's is drawn inside it, so nothing moved and the current tab's line covers it.
- A failure or a refused value is now `--warn`: a refused field or name, a save that failed, a world that didn't open. These were `--danger`, which the clarified One Job Rule keeps for destroying and losing. A refused field therefore has a yellow edge, close to the amber focus ring. The reason under it says what is wrong, but this is the one to look at if it reads as focus.
- The chosen segment of a switch uses `--selected`, as the token table says.
- `.tabular` in `controls.css` is the monospace class for era dates, worldline badges and meters. Nothing uses it or `--arc` yet; the later items do.
- `index.html`, the web manifest and `.impeccable/design.json` had copies of the old colours and are updated.

**DESIGN.md** has all the amended rules. The co-author's landing state (§1, rule 5) is left to `worldcrafter-kv1y`, as design.md says. The docked event panel and the article without a sidebar are written as rules, with a line saying that they aren't built yet. No line about Versions is changed, so `worldcrafter-bdt3` can edit those freely.

**Checks**

- `bun run build` passes. `bun run shots /tmp/shots-o645` passes with 398 shots: 166 at 3840 by 2160, 166 at 875 by 915, and 66 with the Fold on its side or its keyboard open. It fails on sideways scrolling, on a page below the window and on covered controls, and found none.
- `bun run check` passes: 6,155 tests, none failed. A first run, while another agent's checks shared the machine, failed one: "versions lose nothing in any run of edits and merges" (`src/undo/merge.test.ts`) took 101s against its limit of 60s. It takes 45s alone, so it will time out again on a busy machine. It has nothing to do with this change, and I filed nothing for it.
- I looked at 13 of the 4K shots and 12 of the Fold's, and compared Home with the old build: scenes with and without layers, Home, Timeline, Scene order, an article, Details, Settings, Versions, a story tree, an empty page, the co-author working, done and failed, refused names, a delete confirmation and a menu. Text and hairlines are clear, columns keep their left edge, and nothing is cut off.
