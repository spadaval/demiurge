---
schema: atelier.item
schema_version: 3
id: worldcrafter-ciw4
title: Let the storage warning be put away, and keep it in Settings
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T00:28:59.521Z
---

## Goal

The notice "Storage isn't guaranteed" stood at the foot of every page for as long as the browser hadn't promised to keep the data, with nothing to press but "Back up world". Sumeet agreed on 2026-12-24 (`worldcrafter-7o4n`) that it can be dismissed, as long as Settings goes on saying it.

## Ready for review

- [x] The notice has a Dismiss button. Once pressed, the notice stays away after a reload and in every world of this browser.
- [x] Settings, Worlds says under the open world that the browser may remove it, whether or not the notice was dismissed. It doesn't say so for a world that syncs, or once the browser grants persistent storage.
- [x] The two actions stay together at the end of the notice's line at 390, 768 and 3840px.
- [x] `bun run check` passes, and the new shots `storage-notice` and `storage-notice-dismissed` pass at 3840x2160 and at 768x852 with a finger.

## Scope

The notice and one line in Settings. When the notice applies hasn't changed.

## Report

The storage warning can now be put away for good. What it said is under the open world in Settings, Worlds, so dismissing it doesn't hide the risk.

One Dismiss covers the whole browser, because what puts a world at risk is the browser and not the world. The choice is in localStorage as `worldcrafter:storage-notice`. If storing it fails, the notice comes back at the next visit.

`scripts/shots.ts` had no picture of this notice, because the demo keeps nothing. It has two now.
