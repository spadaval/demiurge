# Settled Shaping Brief: Demiurge Workspace Usability & Information Architecture

- **Date:** 2026-12-06
- **Problem brief:** `/tmp/shape-demiurge-ux-brief.md`
- **Decision map:** `/tmp/shape-demiurge-ux-map.html` (`/tmp/shape-demiurge-ux-map.json`)
- **Fulcrum board:** `demiurge-ux` (`http://127.0.0.1:7531/board/demiurge-ux`; unused during this pass due to driver `gapmap` MCP SSE connection error)
- **Advisors:** Claude Fable 5.2 (`claude-fable-5-2`, effort `high`), GPT 6.2 Astra (`gpt-6.2-astra`, effort `high`)

## Chosen Direction

1. **Migrate and redesign together (Fork 1 — combined):**
   - Wire the Manuscript rail and apparatus layers off the legacy October `outline`/`layerSource` and onto the unified story store as part of the workspace redesign, so the new shell is built and evaluated on real worlds rather than `?demo`.
2. **IDE-style vertically stacked sidebar + Wikipedia-style Talk backstage (Fork 2):**
   - Replace the mutually exclusive 3-way `Manuscript / World / Topics` rail tab switch with a **vertically stacked, collapsible sidebar** (IDE file-tree metaphor) showing **Manuscript** and **World** simultaneously.
   - Treat **Topics** as Wikipedia-style **backstage Talk pages**: every scene and world/bible page carries a clear `Talk` backstage action (with open count) that opens or splits its Talk page right beside the page. Whole-world discussion (*Village Pump*) and a cross-story open-topics index remain quietly reachable without posing as a peer content type in a 3-way tab switch.
3. **Inline fire-first `Generate next` at the cursor/active block (Fork 3 — 3A + 3A.1b):**
   - Remove `Generate next` and the legacy `Context · 0 cards` button from the top-right masthead.
   - Show an **out-of-flow inline action** anchored to the active block/caret in Plate (strictly `position: absolute` so prose never reflows).
   - Clicking `Generate next` (or `⌘↵`) **fires immediately** (revisitable later if annoying), with a companion **`Prompt`** action right beside it to inspect/edit the assembled request slip before sending.
4. **Generic IDE split-pane system, retiring the One Page Rule (Fork 4):**
   - Retire `DESIGN.md`'s One Page Rule. Long-form fiction is relational and human+agent collaboration benefits from seeing multiple things at once on widescreen monitors.
   - Instead of special-casing a "bible drawer" or "chat panel," build a **generic IDE-style split-pane system** where any sheet (scene, world/bible page, or Talk page) can open side-by-side. Document panes reclaim their gloss column width when no layers/slip are active, and narrow/phone viewports fall back cleanly to single-pane tabs.
5. **Reversible defaults (D1–D5, all accepted):**
   - **D1:** Hide `"Nothing in the world inbox"` in the rail footer when count is 0; only surface an attention indicator when items actually exist.
   - **D2:** Remove the legacy `0 cards` counter and stop duplicating `Generate next` with `Context`.
   - **D3:** Collapse apparatus layer toggles behind a single labeled, keyboard-accessible `Layers ▾` control (preserving pressed states, scene-specific Subtext, and Paint-Only 0 px reflow; do not default a layer on when it has no data source).
   - **D4:** Give **Settings** a single dedicated, clearly named home (housing `/model` today and ready for export/import, sync, and storage) without swallowing the Request/Agent slip's per-session vs. profile-default prompt controls.
   - **D5:** Upgrade the cold-start Home page to show the concrete next step for the current world state (set up a model, start a scene, or open World/Talk) instead of a dead-end sentence.

## Explicit No-Gos

- **No mutually exclusive 3-way `Manuscript / World / Topics` rail switcher.** Putting Manuscript, World, and Topics in one tab control conflates writing, world reference, and backstage discussion and prevents seeing manuscript + world together. *Stops holding if:* mobile/narrow viewports require single-column section tabs (where stacking vertically would cost too much scroll).
- **No global, unanchored chat panel.** Even with generic split panes, Talk pages stay scoped to a world, scene, passage, or record so agent context remains deterministic and inspectable. *Stops holding if:* dogfooding proves writers repeatedly need a scratchpad chat with zero scope that isn't served by World Talk (Village Pump).
- **No special-cased "companion drawer" for Bible or Talk.** Special-casing duplicates layout code and blocks other relational pairings (e.g., two scenes side-by-side, or Timeline beside Reader-Order). *Stops holding if:* generic split panes prove disproportionately complex to ship in a first pass and a simpler two-pane split is needed as a stepping stone.
- **No layout-reflowing inline generation controls or layers.** Keeping 0 px prose reflow (Paint-Only Rule) is a core craft win; inline cursor controls must remain strictly out-of-flow. *Stops holding if:* a future Plate/Slate block-level widget intentionally opens an explicit inline composer block on user command.
- **No ambient zero-count status copy in persistent chrome** (such as `"Nothing in the world inbox"` or `"Context · 0 cards"`). Zero states belong inside the surface when deliberately opened, not permanently printed in the workspace frame. *Stops holding if:* a status indicator tracks a hard failure or safety warning (e.g., storage unavailable, read-only tab).

## Next Step / Handoff

**Pause execution of the UX overhaul until the World data-model question is settled:** Sumeet raised a foundational question at the waist — how wiki-style world articles (characters, organizations, places, cultures, magic systems, hierarchies) relate to the typed relational story bible (`app/src/story/`). Settling that ontology (via a focused shaping pass) before implementing the new World sidebar & inspector prevents building the IDE tree on the wrong data model.
