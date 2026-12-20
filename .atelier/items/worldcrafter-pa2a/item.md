---
schema: atelier.item
schema_version: 3
id: worldcrafter-pa2a
title: Choose a model inline without covering the Settings page
status: building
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

- [ ] Each role opens its provider and model picker inline. No modal, backdrop or focus trap covers Settings.
- [ ] Search, keyboard navigation, dismissal, Off and draft handling still work. Add and edit provider remain modal.
- [ ] Verify desktop, narrow and split layouts, add regression coverage and run the app checks.

## Scope

Keep model assignments and storage unchanged.
