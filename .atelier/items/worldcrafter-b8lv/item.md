---
schema: atelier.item
schema_version: 3
id: worldcrafter-b8lv
title: Open Find from the keyboard or phone and return to the right pane
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-sgwl
implementers:
- thread:delegated-task:command%3Amcp%3A354ebab4-9066-4e80-b4e2-ee427693359d%3Adelegate-task%3Af156b648-b51e-42ac-b3f9-3cb3ce11824f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:51.760Z
---

## Goal

Open Find from prose or elsewhere by keyboard and from a narrow phone without a keyboard. Open the intended result, or cancel and resume writing with the same selection.

## Ready for review

- [ ] Give writers and readers one workspace Find dialog. Command+K, Control+K and a labelled control visible with the drawer closed open it. Preserve explicit links, other shortcuts, existing dialogs, composition and preview tabs. Test with the drawer open too.
- [ ] Support keyboard selection, activation, touch, pagination and Escape. Keep the active result visible. On cancel restore the invoking control or the original editor range, including its direction, without changing the text. Test established selections and rapid focus followed by selection and shortcut separately. Check the next keystroke. Keep controls reachable at 320, 860 and 1,400 pixels with 44px touch targets on narrow screens and coarse pointers.
- [ ] Use the [Find service](../../../docs/rebuild/find.md) for ranked results, locations and highlights. Cover every target kind, plans, repeated names, legacy aliases and escaped IDs. Distinguish blank input, no matches, incomplete results, pending checks, failed saves and failed reads. Offer Refresh and distinguish the saved reader view. Never render hidden text, raw source ranges or snippets as HTML. Keep searches out of URLs, storage and external calls.
- [ ] Follow workspace navigation for preview, pinned tabs, Back, Forward and opening beside when space permits. Recheck the result before opening. Handle edits, moves, Trash, closed or replaced dialogs, changed queries, failed or delayed reads and repeated activation during that check without opening a stale page or stealing focus. Exercise split panes, a merged layout, readers and switching worlds.
- [ ] Update PRODUCT.md and DESIGN.md with the entry points, result coverage, privacy limits, keyboard and focus behavior. Add mounted regression tests and run `bun run check` in `app`. Record test evidence, integration checks still needed and owner judgments about relevance and density.

## Scope

Use the search service and existing tab, route and pane rules. Cover Escape, IME, keyboard traversal, touch targets, returning from results, readers, no matches, unreadable data, split panes, Back and stale results. Check the fast initial focus case from decisions.md separately from an established selection. Preserve other shortcuts, explicit links and existing dialogs. Update product and design notes.
