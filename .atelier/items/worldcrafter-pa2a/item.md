---
schema: atelier.item
schema_version: 3
id: worldcrafter-pa2a
title: Choose a model inline without covering the Settings page
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:55aaa6717fc206edae417b86d5f859fc4b246eb93683cf37a8b15979e322e94e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T02:13:53.189Z
---

## Goal

Let writers choose a model beside its role and keep the rest of Settings available.

## Ready for review

- [x] Each role opens its provider and model picker inline. No modal, backdrop or focus trap covers Settings.
- [x] Search, keyboard navigation, dismissal, Off and draft handling still work. Add and edit provider remain modal.
- [x] Verify desktop, narrow and split layouts, add regression coverage and run the app checks.

## Scope

Keep model assignments and storage unchanged.

## Report

The selected role now expands a searchable panel in the page. Choosing a model, closing the panel or pressing Escape returns focus to the trigger. An outside click closes the panel after the pointer lands so the next row stays clickable. Provider setup and editing still use the existing dialog.

The panel uses the available row width to switch between the provider rail and a horizontal strip. I verified the layout in an isolated Chrome fixture at 320 to 1,090 pixels wide, including a 355 pixel high viewport. With 15 models the original grid clipped results. After bounding the result track I scrolled to the last model at pane widths of 320, 480 and 900 pixels. I also checked search, arrow keys, Enter, Escape, click dismissal, switching directly between roles, opening the provider dialog, discard and reload. Regression tests cover the inline placement, focus, dismissal and provider dialog.

I verified Tab reaches the next role, the close button returns focus, and Off survives reload. From `app/`, `bun run check` passed TypeScript, Biome and 2,170 tests across 113 files.
