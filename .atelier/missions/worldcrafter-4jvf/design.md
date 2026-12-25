# Design — Mission `worldcrafter-4jvf`

Visual tokens, explicit `DESIGN.md` updates, screen layouts, and interaction rules for both target displays: **4K desktop (`3840×2160` at 100%)** and **Galaxy Z Fold 7 inner display (`875×915` touch; `~499px` page width with Co-author open)**.

---

## 1. Visual System: Obsidian & Bone (`worldcrafter-o645`)

### Core Tokens (replacing matte `#18191c` graphite)
- **Surfaces:**
  - `--rail: #090a0d` (sidebar, tab strip, Co-author column)
  - `--ground: #0e1015` (primary page canvas)
  - `--raised / --surface-1: #151821` (elevated regions, Horizon Bar, composer, controls at rest)
  - `--surface-2 / --hover: #1c202c` (interactive hover, expanded inline zoom wells)
  - `--rule: #232836` (subtle `1px` architectural hairlines separating macro regions)
  - `--rule-strong: #343c50` (focused fields, floating popovers, sticky bar bottom edge)
- **Ink:**
  - `--ink: #f7f7f5` (crisp bone white — prose, titles, active items)
  - `--ink-2: #b5bcc9` (secondary interface text, predicates, summaries)
  - `--ink-3: #6c7486` (muted metadata, placeholders, icons)
- **Semantic Accents (zero muddy warm-brown/olive washes):**
  - `--time: #7dd3fc` (crisp sky — era dates, Horizon Bar progress/active dot, zoom affordances, temporal coordinates)
  - `--gain: #6ee7b7` (crisp mint — positive acquisitions/gains, `obtained`, chosen answers)
  - `--danger: #f87171` (crisp red — warnings, losses, conflicts, destructive actions)
  - `--arc / --accent: #fbbf24` (crisp gold — active Etudes/arcs, focus rings, current tab rule, caret)
  - Preserve existing `--ai` (vermilion, strictly manuscript AI text only per Vermilion Rule), `--say-*` speaker hues, and `--kind-*` icon hues tuned for contrast against `#0e1015`.
- **Typography:**
  - Retain the two voices: **Literata** (`--font-prose`) for author prose, titles, and narrative summaries; **Schibsted Grotesk** (`--font-apparatus`) for UI chrome and verb-first predicates; **tabular monospace** (`font-variant-numeric: tabular-nums`) strictly for era dates (`60 BF`, `100 AF`), worldline badges (`PRIME`), and quantitative meters.

### Explicit `DESIGN.md` Rule Updates
1. **Surface separation:** Replace matte `#18191c` graphite with layered Obsidian & Bone planes (`#090a0d` → `#0e1015` → `#151821`) separated by `1px` architectural hairlines between macro regions.
2. **Docked panel on structured pages:** Wide screens (`>= 1080px` page container) allow a docked `.side-panel` on the World Timeline for the Event Editor; below that threshold (including Z Fold) it opens as a full page. Entity Dossiers use **zero internal sidebar**.
3. **Anti-slop discipline (preserved and sharpened):** Keep *"lists to read, not a dashboard"*. Specifically forbid:
   - 4-column SaaS KPI status strips;
   - glowing gradient callout banners;
   - rounded boxes wrapped around individual list rows;
   - redundant status sidebars summarizing events already visible on screen;
   - robotic `Key: Value` labels (`Holding:`, `Affiliation:`) or `always` / `until X` / `from X` flat-table spam.
4. **Reduced motion:** Every scroll-driven reveal, hairline draw, and inline fractal zoom respects `prefers-reduced-motion: reduce` (instant visibility, zero parallax/slide).

---

## 2. World Timeline & Unified Event Editor (`worldcrafter-1tm3`; Etude filter added in `worldcrafter-jpmc`)

- **Era-Grouped Fractal Spine:**
  - Events group strictly by **Era** (from `EraConfig`, plus an explicit `"Unplaced"` section at top/bottom for undated events—never grouping spine headers by Etude because an event can link to multiple Etudes).
  - Events with child events (`parentEventId`) display a quiet disclosure toggle and child count (`3 nested`); expanding reveals child events indented cleanly along a vertical `1px` hairline rail (fractal Era → War/Arc → Day → Beat).
  - **View switch:** **Spine** (default on all screens, touch-friendly on Z Fold) and **Table** (wide screens only, hidden on narrow/Fold widths to guarantee zero horizontal scroll) showing tabular date, event label, parent/era, participants, and transitions at a glance.
  - **Direct manipulation:** Inline click-to-date (Era + Year or relative constraint) without leaving the list; drag-to-order rewrites only the affected adjacent `before` constraints.
  - **Etude filter (`worldcrafter-jpmc`):** Quiet filter bar in the Timeline header narrows the Era-grouped spine to events linked to a chosen Etude.
- **Unified Event Editor (built once):**
  - Renders in `.side-panel` beside the Timeline on wide screens, and as a full page on Z Fold or direct route navigation.
  - Inline-editable fields: Title, Summary, When (Era + Year, precision, or relative constraint), Parent Event (fractal nesting picker), Participants, Causality (causes/effects), Accounts (`Version` records), and Linked Scenes.
  - **`"What changes here"` section (replaces `"Touched by"`):** Computed view of every state transition anchored to this event—existing Membership/Knowledge/Drive turns in `worldcrafter-1tm3`, expanding to Relationship/EntityState/Etude/Count transitions in `worldcrafter-jpmc`—rendered with verb-first predicates.
  - **Gap noise removed:** Backstory events without linked scenes are no longer flagged as `event_unreferenced` errors.

---

## 3. Co-Author Sidebar Relief (`worldcrafter-kv1y`)

- **Foot-Anchored Composer Always:** Opening the Co-author lands directly in the active page's most recent conversation (or a ready fresh thread targeting the active page) so the message box is **permanently anchored at the bottom**—eliminating the empty void and top-to-bottom composer jump. The conversation list stays one click away behind the existing header toggle (preserving the Unfinished / this page / all conversations grouping).
- **Quiet Inline Model Selector:** Displays the active model name right inside the composer bar at `376px+` width for fast switching without opening `"What is sent"`. On narrow/Fold widths it folds cleanly into the composer's action menu so the `Following` / `Pinned` / `Whole World` subject chip never truncates.
- **Honest `"What is sent"` Slip:** Adds a collapsible **Tool schemas** row alongside `System prompt`, `Model`, and `From your world`, reporting exact character counts for each part so prompt/tool diet stays verifiable in the UI.
- **Craft preset:** The 4,111-char `craft.md` essay moves out of the default system prompt into an optional `"Story Sketch / Brainstorm"` prompt preset selectable in model/co-author settings.

---

## 4. Scroll-Driven Entity Dossier (`worldcrafter-31xw` v1 → `worldcrafter-jpmc` v2) & `Cast` Retirement

- **Zero Internal Sidebar:** The entire `.page-sheet` width belongs to the entity—generous prose measure centered cleanly on 4K, full readable width on Z Fold (even at `~499px` with the Co-author open).
- **Slim Sticky Horizon Bar:**
  - Pins cleanly under the tab strip as the writer scrolls.
  - Left: Entity name (compact) + live active **Era & date coordinate** in `--time` tabular monospace.
  - Center/Right: Clickable **Era jump strip** (horizontal scroll if many eras on Fold) that scrolls smoothly to each Era chapter.
  - Bottom edge: `2px` continuous scroll-progress hairline in `--time`.
- **Masthead & Timeless Core:**
  - Full-width header with Literata title, kind icon/label, timeless 1-line summary (editable inline), aliases, and `⋯` anchored to the title row (never drifting into a neighbour column).
  - Canonical body immediately below: renders the Plate document when `documentId` exists, or renders `notes` directly in the main column when no document exists (eliminating empty center columns on imported/AI-created entities). In `worldcrafter-jpmc`, first edit lazily converts `notes` to a deterministic Plate document.
- **Animate-on-Scroll Era Chapters & Inline Fractal Zoom:**
  - Below the core overview, the entity's history unfolds chronologically by **Era** (with a `"Timeless / Unplaced"` section for undated baseline items).
  - Each Era opens with a clean architectural hairline, Era header, and active chapter context, fading/drawing smoothly as it enters the viewport (`prefers-reduced-motion` respected).
  - Events appear once here—never duplicated as relationships. Composite events (`parentEventId` children) expand **inline** via an animated fractal zoom disclosure (Era → Day → Hour/Beat) revealing child beats and their transitions in place.
- **Verb-First Predicates (`worldcrafter-jpmc`):**
  - Transitions and active state read naturally instead of `Key: Value` rows:
    - `obtained <Item>` / `lost <Item>` (inverse `heldBy`, tinted `--gain` / `--danger`)
    - `joined <Org>` / `left <Org>` (`Membership`)
    - `relocated to <Place>` (`EntityState` `location`)
    - `worsened` / `recovered` / `<status>` (`EntityState` `status`)
    - `learned <Secret>` (`Knowledge`)
    - `pursuing <Drive>` (`Drive`)
    - `bonded (<kind>) with <Entity>` (`Relationship`)
    - `entered <Etude>` / `resolved <Etude>` (`Etude` in `--arc`)
  - No `"always"` badges, no competing `until X` / `from X` rows in the same block.
- **Supporting Sections (Clean, Below or Folded):**
  - Active Drives, Linked Manuscript Scenes (`In the manuscript` with `+` link), Mentions, and Citations sit cleanly in the single vertical flow with `1px` hairlines—never jammed into a narrow side column.
- **`Cast` Retirement & Folder Indexes (`worldcrafter-31xw`):**
  - Remove `Cast` from the World lenses in the sidebar and route table (redirecting legacy `Cast` tabs cleanly to People or World).
  - Upgrade Wiki Folder pages (`People`, `Organizations`, `Places`, etc.) into scannable Obsidian & Bone indexes showing kind icon, summary, active drive/affiliation cue, and scene count.
  - Surface orphan and colliding drives cleanly on the People/World overview (and inside the **Etudes** lens once `worldcrafter-jpmc` lands).

---

## 5. Etudes View (`worldcrafter-jpmc`)

- Replaces `Cast`'s former slot in the World lenses (`Timeline`, `Etudes`, `Contradictions`).
- Filterable by scope (`All`, `World`, `Story`) and derived state (`Active`, `Dormant`, `Ended`).
- Each Etude row/page shows its title, scope badge, story-time span (`since` → `until`) or linked scene span, derived status (`--arc` for active), linked events, linked scenes, involved entities, linked drives (plus an explicit section for orphan/colliding drives), and open questions.

---

## 6. Worldlines Vocabulary Copy (`worldcrafter-bdt3`)

- UI labels and docs rename:
  - `Versions` (branches of the world) → **Worldlines**
  - `Main` (default worldline) → **Prime**
  - Keep **Named moments** everywhere (never introduce `"Snapshots"`).
  - Preserve `"Version"` exclusively for conflicting accounts of an event (`story.versions`) and prose alternatives (`Version 2 of 3`).
- Internal IDs (`main`, `WorldVersion`, `check:versions`), IndexedDB names (`worldcrafter-*`), and localStorage/lock keys (`worldcrafter:*`) stay untouched.
