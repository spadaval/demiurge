---
schema: atelier.item
schema_version: 3
id: worldcrafter-jhik
title: Make the writing workspace navigable with clear project sections, tabs, drag and drop and actionable warnings
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- fa9d64b4-d98b-4ef1-b6ed-7f343b1b5f44
ready: null
trivial: null
caused_by: null
created_at: 2026-12-16T05:54:43.330Z
---

## Goal

A writer can distinguish manuscript and Wiki content from planning and review tools. The workspace makes the current page, available actions and storage risks clear at a glance.

## Done when

- [x] Group project navigation by purpose and put creation at the point of use. Give tabs, icons, selection, empty pages and warnings a clear hierarchy.
- [x] Support direct manipulation of tabs, scenes and Wiki entries while keeping keyboard controls and respecting read-only worlds.
- [x] Give Settings a coherent layout. Verify desktop, narrow and split views, the production build, and the automated checks.

## Scope

Redesign the existing editor shell, project navigation, home, story views and settings. Preserve routes, stored content and editing workflows.

## Report

Manuscript and World Wiki now contain the writing itself. Story planning and Continuity group the tools for arranging and checking it. Overview helps writers start or resume work. Each empty report explains what belongs there and offers a first action. Settings has a section index, and the storage warning links to backups.

Tabs can move within and between panes. Dragging a scene changes its position within its current chapter, while dragging its tab leaves the manuscript alone. Wiki articles and folders can move to another folder or to the root. Keyboard alternatives remain available. Narrow screens combine panes temporarily and preserve their saved layout.

The production build and Cloudflare dry run succeeded. Type checking, lint and all 2,116 tests passed. In Chromium I checked desktop, split panes and a 390px viewport, created planning records, moved tabs, scenes and Wiki items, checked order after reload, followed the backup action and reloaded offline. Touch dragging depends on browser support for native drag and drop.

Back and Forward now restore the Settings section named in the URL. Returning to that pane from another pane keeps the same controls under the pointer. Keyboard focus follows a tab moved across panes. I verified those interactions in Chromium, including a first-click backup download. Tests also cover transferring unsaved prose and an unsent discussion draft.

The review caught a drop across two chapters with the same title. The sidebar now checks the full span between the scenes, and a regression test verifies the stored order both after a refused drop and after a valid move. I also fixed the deferred backup shortcut. Ctrl-click and Cmd-click keep the World File destination when opening Settings beside the manuscript. Both shortcuts have tests, and Ctrl-click opened World File and exported the backup in Chromium.

### Responses

- 1-qxbo.1: fixed in 74b524cc117204ec818c013c307dfccff6ff8c3c
