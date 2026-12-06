# Architecture: IDE-for-Fiction Workspace Overhaul (`worldcrafter-ejbb`)

## Core Seams & Data Contracts

### 1. Split-Pane Tab-Group State (`app/src/workspace/tabs.ts` & `app/src/app/router.tsx`)
- Evolve `workspace.tabs` from a single `{ open: string[], active: string | null }` into a pane-group state:
  - `{ panes: PaneGroup[]; activePaneId: string }` where each `PaneGroup` holds `{ id: string; open: TabId[]; active: TabId | null }`.
  - Persists per-world in the existing key-value store (`localStorage` in browser, memory in tests), migrating old single-group tab state cleanly on load.
- URL reflects the **active pane's** active sheet (so deep links, Back/Forward, and reload keep working), while split panes render their own active sheet directly from `PaneGroup` state inside `Shell`.
- **Single-writer safety:** If the same document is opened in two panes, both bind to the same `DocumentSession` (or prevent duplicate session leases via `workspace.session(id)`).

### 2. Out-of-Flow Inline Generation Affordance (`app/src/app/gloss.tsx` / `app/src/app/generation-ui.tsx`)
- Uses Slate/Plate selection (`useEditorSelector` on active block ID) + `DOM` block rect measurement (reusing the same `ResizeObserver`/scroll measurement pattern `gloss.tsx` already uses for gloss notes) to position a `position: absolute` floating bar anchored to the active block's trailing edge.
- Strictly out-of-flow: **never** inserts a Slate element or changes block padding/margins, preserving `app/scripts/measure-layers.ts` 0 px prose reflow.
- Fire-first `Generate next` calls a direct send path in `app/src/app/generation.ts` (assembling the current bible-backed request and streaming immediately), while `Prompt` calls `generation.openRequest(documentId)` to open the Request slip for editing before send.

### 3. Stacked Sidebar & Settings (`app/src/app/rail.tsx`, `app/src/app/model-settings.tsx`)
- `Rail` renders two collapsible `<section>` blocks (`Story` and `World`) without the `role="tablist"` 3-way view switch.
- `World` section reads `WikiFolder` + unified entities from Mission `worldcrafter-ux8o`'s store (assumption: `worldcrafter-ux8o` merges before `worldcrafter-vv7s` starts; verified by checking `app/src/story/story.ts` for `WikiFolder`).
- `/settings` route (`app/src/app/router.tsx`) mounts the unified Settings page (keeping `/model` redirecting to `/settings` so existing links/tests stay valid).

## Hotspot Files
- `app/src/workspace/tabs.ts`, `app/src/app/tab-routes.ts`, `app/src/app/shell.tsx`, `app/src/app/router.tsx` — owned sequentially by `of0g`, then extended by `vv7s`, `rmce`, `fhxl`.
- `app/src/app/styles.css` — updated cleanly per item; `c3b8` verifies final desktop (`≥1440px`, `1280px`) and narrow (`860px`) rendering in a real browser.

## Walking Skeleton
`worldcrafter-of0g` proves the split-pane architecture end-to-end first: splitting any two existing sheets (e.g., a scene + a World view or Talk sheet) side-by-side, focusing between panes, closing a pane cleanly, persisting across reload, and collapsing to one pane at `≤860px`.
