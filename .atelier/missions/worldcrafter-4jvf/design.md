# Design — Mission `worldcrafter-4jvf`

Complete visual token table, explicit `DESIGN.md` rule updates, reference comp ([comp-dossier.html](comp-dossier.html)), and screen layouts for **4K desktop (`3840×2160` at 100%)** and **Galaxy Z Fold 7 inner display (`875×915` touch; `~499px` page width with Co-author open)**.

---

## 1. Visual System: Obsidian & Bone (`worldcrafter-o645`)

Reference comp committed in the repository: [comp-dossier.html](comp-dossier.html).

### Complete Token Mapping (all `app/src/app/styles.css` colour tokens)

Every ink token below is verified `>= 4.5:1` WCAG AA contrast against every surface up to `--hover` (`#1c202c`), enforced by an automated contrast-ratio test in `worldcrafter-o645`:

| Token | Value | Role / Change from `#18191c` Graphite |
|---|---|---|
| `--rail` | `#090a0d` | Deepest obsidian frame: sidebar, tab strip, Co-author column |
| `--ground` | `#0e1015` | Primary page canvas |
| `--field` | `#12151d` | Quiet input fill at rest (one subtle step above ground) |
| `--raised` | `#151821` | Controls at rest, sticky Horizon Bar fill, composer, expanded fractal zoom wells |
| `--popover` | `#181c27` | Floating menus, popovers, toasts |
| `--selected` | `#1a1f2b` | Selected list rows & active segmented option |
| `--hover` | `#1c202c` | Interactive hover surface |
| `--scrim` | `rgb(4 5 8 / 0.72)` | Dialog & drawer backdrop |
| `--rule` | `#232836` | Subtle `1px` architectural hairlines separating macro regions & list items |
| `--rule-strong` | `#343c50` | Focused fields, floating borders, sticky Horizon Bar bottom edge |
| `--field-rule` | `#5d667c` | `>= 3:1` non-text UI border for switches & focused selects against `--ground` |
| `--ink` | `#f7f7f5` | Bone white — author prose, titles, current items (`15.15:1` on hover) |
| `--ink-2` | `#b5bcc9` | Ordinary interface copy, summaries, predicate nouns (`8.51:1` on hover) |
| `--ink-3` | `#848ea3` | Metadata, placeholders, quiet icons (`4.94:1` on hover, `5.78:1` on ground — meets WCAG AA) |
| `--accent` | `#fbbf24` | **One job:** current item, active tab rule, drop line, focus ring, caret |
| `--tint` | `rgb(251 191 36 / 0.11)` | Subtle amber fill strictly for sidebar current row & selected switch half |
| `--brass` | `#eab354` | Emblem, book/planning sidebar icons, empty-sky drawings |
| `--time` | `#7dd3fc` | Crisp sky — story-time dates, era coordinates, Horizon Bar time position/progress, inline fractal zoom toggles |
| `--time-band` | `rgb(125 211 252 / 0.22)` | Story-time phrase highlight behind manuscript words |
| `--good` | `#6ee7b7` | Crisp mint — chosen answers and positive acquisitions (`obtained`) *(unifies `--gain` into `--good` so only one positive hue exists)* |
| `--danger` | `#f87171` | Crisp red — destructive actions and story-state losses/conflicts (`lost`, `worsened`) |
| `--danger-fill` | `#b91c1c` | Confirmation fill for destructive actions (`#ffffff` text) |
| `--warn` | `#fcd34d` | Failures, storage/model warnings, refusal notices |
| `--warn-fill` | `#261f12` | Warning notice background |
| `--warn-rule` | `#57441e` | Warning notice border |
| `--arc` | `#c084fc` | Crisp violet — Etudes / narrative arcs (`entered`, `resolved`, active Etude badge), keeping `--accent` exclusively for focus/current chrome |
| `--ai` | `#ff7657` | **Vermilion Rule unchanged:** AI-made manuscript text waiting for writer judgement ONLY |
| `--ai-wash` | `rgb(255 118 87 / 0.08)` | Subtle wash behind pending manuscript AI segments |
| `--subtext` | `#f2cf3f` | Implied passages on the Subtext layer (unchanged) |
| `--say-0`..`--say-4` | Keep existing 5 speaker hues, contrast-verified on `#0e1015` | Per-scene speaker tints (Paired Tint Rule unchanged) |
| `--kind-*` | Keep existing 7 article-kind hues, contrast-verified on `#0e1015` | Article kind icons via `kindHue()` |

### Typography & Case
- Two voices preserved: **Literata** (`--font-prose`) for author prose, titles, and summaries; **Schibsted Grotesk** (`--font-apparatus`) for interface chrome and verb-first predicates; **tabular monospace** (`--font-mono`, `font-variant-numeric: tabular-nums`) strictly for era dates (`14 BT`, `12 AT`), worldline badges (`Prime`), and quantitative meters.
- **Sentence case everywhere** (preserving existing `DESIGN.md` rule — write `Prime`, never all-caps `PRIME`).

### Complete List of `DESIGN.md` Rules Explicitly Amended
1. **Surface palette & architectural hairlines:** Replace `#18191c` graphite with Obsidian & Bone layered planes (`--rail` → `--ground` → `--raised`) separated by `1px` `--rule` hairlines between macro regions and sticky navigation bars (never decorative boxes wrapped around individual list rows).
2. **The One Job Rule (clarified):** Preserve strict semantic hues: `--accent` stays strictly focus/caret/current chrome; `--arc` (`#c084fc`) owns Etudes/arcs; `--time` (`#7dd3fc`) owns story-time dates, the Horizon Bar's temporal progress/coordinate, and temporal fractal zoom disclosures; `--good` (`#6ee7b7`) owns chosen answers and positive state gains; `--danger` (`#f87171`) owns destructive controls and negative state losses (`lost`/`worsened`), always paired with explicit text verbs.
3. **Motion rule (amended from "Nothing slides or bounces"):** Still zero bounce, zero flashy gimmicks, and zero prose displacement; permits subtle, non-bouncing scroll-driven chapter reveals, self-drawing section hairlines, smooth era jump scrolling, and animated inline fractal zoom disclosures on Entity Dossiers and Timeline nesting, all disabled cleanly under `prefers-reduced-motion: reduce`.
4. **Docked `.side-panel` on structured pages:** Wide screens (`>= 1080px` page container) allow a docked `.side-panel` on the World Timeline for the Event Editor; below that threshold (including Z Fold) it opens as a full page. Entity Dossiers intentionally use **zero internal sidebar**.
5. **Co-author landing state (amending `DESIGN.md`'s Co-author "The list" rule in `worldcrafter-kv1y`):** Opening the Co-author lands directly in the active page's most recent conversation (or a ready fresh thread targeting it) so the composer stays permanently anchored at the foot; open/closed state and active conversation still persist across pages and reloads, and the full conversation list (including `Unfinished`, which leaving the world still guards) sits one click away behind the existing header toggle.
6. **Anti-slop discipline (preserved and sharpened):** Keep *"lists to read, not a dashboard"*. Explicitly forbid 4-column SaaS KPI strips, glowing gradient callout banners, rounded boxes wrapped around individual list rows, redundant status sidebars repeating on-screen events, and robotic `Key: Value` or `always` / `until X` / `from X` flat-table spam.

---

## 2. World Timeline (`worldcrafter-8kq9`) & Unified Event Editor (`worldcrafter-syza`)

- **Era-Grouped Fractal Spine (`worldcrafter-8kq9`):**
  - Events group strictly by **Era** (from `EraConfig`, plus `"Unplaced"` for undated events—never grouping spine headers by Etude because an event can link to multiple Etudes).
  - Events with child events (`parentEventId`) show a quiet disclosure toggle and child count (`3 nested`); expanding reveals children indented cleanly along a `1px` `--rule-strong` vertical rail (fractal Era → War/Arc → Day → Beat).
  - **View switch:** **Spine** (default on all screens, touch-friendly on Fold) and **Table** (wide screens only; hidden below `1080px` page width so Z Fold has zero horizontal scroll).
  - **Direct manipulation:** Inline click-to-date (Era + Year or relative constraint); drag-to-order rewrites only the affected adjacent `before` constraints.
  - **Etude filter (`worldcrafter-gdym`):** Quiet filter control in the Timeline header narrows the Era-grouped spine to events linked to a chosen Etude.
- **Unified Event Editor (`worldcrafter-syza`):**
  - Single component rendering in `.side-panel` beside the Timeline on wide screens (`>= 1080px` page container) and as a full page on Z Fold or deep links.
  - Inline-editable fields: Title, Summary, When (Era + Year, precision, or relative constraint), Parent Event (fractal nesting picker), Participants, Causality, Accounts (`Version`), and Linked Scenes.
  - **`"What changes here"` (replaces `"Touched by"`):** Computed list of every transition anchored to this event (existing Membership/Knowledge/Drive turns in `worldcrafter-syza`, expanding to verb-first Relationship/EntityState/Etude/Count transitions in `worldcrafter-gdym`).
  - Backstory events with no linked scenes are no longer flagged as `event_unreferenced` gaps.

---

## 3. Co-Author Sidebar Relief (`worldcrafter-kv1y`)

- **Foot-Anchored Composer Always:** Opening the Co-author lands directly in the active page's latest conversation (or a fresh thread targeting the active page) with the composer anchored permanently at the foot. Thread list (with `Unfinished`, this page, all conversations, archive) stays behind the header toggle.
- **Quiet Inline Model Selector (container-query driven):** Matches the existing `480px` message-box container query (`app/src/app/co-author.css:646`):
  - **`>= 480px` message-box width (4K desktop):** Displays active model name inline in the composer bar for 1-click switching.
  - **`< 480px` message-box width (Galaxy Z Fold 7, where column is `376px`):** Folds cleanly into the composer's action menu so the `Following` / `Pinned` / `Whole World` subject chip never truncates.
- **Honest `"What is sent"` Slip:** Adds a collapsible **Tool schemas** section alongside `System prompt`, `Model`, and `From your world`, displaying exact character counts.
- **Craft preset:** Moves the 4,111-char `craft.md` essay out of the default system prompt into an opt-in `"Story Sketch / Brainstorm"` prompt preset.

---

## 4. Scroll-Driven Entity Dossier (`worldcrafter-31xw` v1 → `worldcrafter-gdym` v2) & `Cast` Retirement

Exact visual reference: [comp-dossier.html](comp-dossier.html).

- **Zero Internal Sidebar:** Full page width for both 4K (`780px`–`960px` clean centered column) and Z Fold (`~499px` with Co-author open).
- **Slim Sticky Horizon Bar:** Compact entity name + live active Era & date coordinate (`--time` tabular monospace), clickable Era jump strip (horizontally scrollable on narrow widths if many eras), and `2px` continuous scroll-progress hairline in `--time`.
- **Masthead & Timeless Core:** Full-width masthead (`Name`, kind, inline-editable timeless summary, aliases, `⋯` anchored to the title row) and canonical body directly below—rendering Plate document if `documentId` exists, or rendering `notes` directly when `documentId` is absent (zero empty center columns).
- **Animate-on-Scroll Era Chapters & Inline Fractal Zoom:** Chronological Era sections separated by `1px` hairlines (`prefers-reduced-motion` respected). Composite events (`parentEventId` children) expand inline via animated fractal zoom disclosure (Era → Day → Beat).
- **Verb-First Predicates (`worldcrafter-gdym`):** Natural verb-first predicates instead of `Key: Value` rows or `always`/`from`/`until` spam:
  - `obtained <Item>` (`--good`) / `lost <Item>` (`--danger`)
  - `joined <Org>` / `left <Org>` (`Membership`)
  - `relocated to <Place>` (`EntityState` `location`)
  - `worsened` / `recovered` / `<status>` (`EntityState` `status`)
  - `learned <Secret>` (`Knowledge`, `--time`)
  - `pursuing <Drive>` (`Drive`)
  - `<kind>` / `<inverseKind>` `<Entity>` (directional `Relationship`, e.g., `mentors Corin` on one dossier, `mentored by Mara` on the other)
  - `entered <Etude>` / `resolved <Etude>` (`Etude`, `--arc`)
- **`Cast` Retirement & Folder Indexes (`worldcrafter-31xw`):** Remove `Cast` from sidebar World lenses and routes (redirecting legacy `Cast` tabs cleanly); upgrade Wiki Folder pages into scannable indexes; give orphan/colliding drives a clear home on People/World (and in Etudes once `worldcrafter-gdym` lands).

---

## 5. Etudes View (`worldcrafter-gdym`)

- Occupies `Cast`'s former slot in the World lenses (`Timeline`, `Etudes`, `Contradictions`).
- Filterable by scope (`All`, `World`, `Story`) and derived state (`Active`, `Dormant`, `Ended`).
- Lists title, scope, story-time span (`since` → `until`) or linked scene span, derived status (`--arc` when active), linked events, linked scenes, involved entities, linked drives (plus orphan/colliding drives section), and open questions.

---

## 6. Worldlines Vocabulary Copy (`worldcrafter-bdt3`)

- UI labels & docs rename: `Versions` (branches) → **Worldlines**; `Main` → **Prime** (sentence case); keep **Named moments** (never `"Snapshots"`); reserve **Version** strictly for conflicting accounts (`story.versions`) and prose alternatives (`Version 2 of 3`).
- Non-destructive display helper maps stored `id === "main" && name === "Main"` → `"Prime"` without mutating stored records or internal IDs (`main`, `WorldVersion`, `check:versions`).
