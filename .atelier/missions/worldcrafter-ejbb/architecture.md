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

### 4. A World Import Runs Alone (added by the lead, 2026-12-06)
- Import JSON never runs inside the live app. Settings' "Import JSON…" opens an import mode: the page reloads with `?import`, which `app/src/app/main.tsx` handles before it creates any service, the way it handles `?demo`.
- That page takes the writer lock, opens storage, and shows only the file picker and the result. It runs `importWorld` against the storage adapter, whose "holds nothing the writer made" rule and write are one transaction. On success it loads the app normally on the imported world. If the tab cannot be the writer, it imports nothing and says another tab has the world open.
- No workspace, bible, document session, story queue or agent exists in that page, so nothing else can write while the import does. The storage connection needs no lock or seal for it, and gets none.
- Why: `worldcrafter-ah3e` first imported inside the running app. Three review rounds each found another writer that could save over the imported world (a check apart from its write, a story command that had read the empty world, a retry after a reconnect), and a seal on the connection still let a command already running write afterwards. Stopping every writer one by one does not end; starting with none does.
- Export stays in Settings in the live app. It reads, and it saves open documents first.

## Hotspot Files
- `app/src/workspace/tabs.ts`, `app/src/app/tab-routes.ts`, `app/src/app/shell.tsx`, `app/src/app/router.tsx` — owned sequentially by `of0g`, then extended by `vv7s`, `rmce`, `fhxl`.
- `app/src/app/styles.css` — updated cleanly per item; `c3b8` verifies final desktop (`≥1440px`, `1280px`) and narrow (`860px`) rendering in a real browser.

## Walking Skeleton
`worldcrafter-of0g` proves the split-pane architecture end-to-end first: splitting any two existing sheets (e.g., a scene + a World view or Talk sheet) side-by-side, focusing between panes, closing a pane cleanly, persisting across reload, and collapsing to one pane at `≤860px`.
