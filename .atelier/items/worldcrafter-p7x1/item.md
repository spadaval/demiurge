---
schema: atelier.item
schema_version: 3
id: worldcrafter-p7x1
title: Let each tab update Demiurge without closing the others
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- f3f67e20-b592-4b22-a7be-365846ddafde
ready: null
trivial: null
caused_by: null
created_at: 2026-12-17T01:32:51.618Z
---

## Goal

A writer can leave a manuscript open through several releases, open a new tab on the latest installed release and choose when to update the original tab. Refresh works without closing other tabs. An old tab must still be able to open History offline.

## Ready for review

- [x] A complete shell takes over immediately after installation. New navigations use it, old tabs can fetch their own hashed assets across multiple updates, and obsolete shells are reclaimed safely. An incomplete install leaves the working offline copy intact. No API, credential or unrelated cache is served or deleted.
- [x] Check for updates on launch and on return to the app, including when connectivity returns. An older open workspace offers a quiet, accessible way to reload just this tab. First install and an up-to-date page show no false prompt. No forced refresh.
- [x] The update action respects pending work. Flush saves and prevent a destructive reload on failure, active generation or unfinished drafts. Preserve the current URL. Registration and update failures do not block offline work.
- [x] Cover upgrade, offline asset handling, cache cleanup, notice and reload behavior with regression tests. Document how updates work. Run bun run check.

## Scope

Keep existing hosting, offline startup and world storage. Cover migration from the previous cache format. Pages already running the old JavaScript cannot display a new button until refreshed.

## Report

New tabs and refreshes use the latest complete installation. Older tabs offer Reload this tab and Later. The update action checks for active generation, unfinished titles, Talk drafts, Write & revise previews and settings edits. It flushes the workspace and checks again before reloading the current URL. It never forces a reload.

Each build stamps its page and worker with the same digest. The worker rejects a mismatched page, keeps older assets for open tabs and defers deleting complete releases while any page cannot identify its build. A page already running the previous code can refresh normally once the update installs. It cannot display the new notice until it has loaded this change.

A Chrome integration test started with the production release captured from demiurge.spadaval.com. It applied the production build from boat and two simulated releases with distinct asset names, then interrupted a fourth install. Reconnecting discovered an update. Later dismissed it and the next release notified again. Offline, the original writer opened History and another tab updated in place. Refreshing the writer released the unused versions, leaving two caches. Refreshing the last older tab left just the current cache. An unrelated cache survived.

The production build succeeded. `bun run check` passed type checking, Biome and all 2,154 tests.

Round 1 identified local editors that hold work outside the manuscript save queue. A shared hook now registers those edits with the update action, including beat fields, alternative prose, citations, model requests, Talk turns, Wiki forms and record edits. Four component tests exercise the blocked and resolved paths for beats, alternatives, citations and model requests. The Chrome test also confirmed that the button leaves an unfinished beat in place and works after cancelling the edit.

Round 2 identified direct edits outside the document save queue. The application tracks story commands, scene creation, citation writes, and topic renames and status changes until their operations settle. A delayed inspector edit now blocks reload even after leaving the sheet. The regression checks that the chosen answer reaches storage before reload succeeds. Another test checks concurrent commands and a refusal. The production build and Chrome upgrade test passed again.

### Responses

- 1-7n7g.1: fixed in c017ba3a7afe220ec89cc604aab1a600933e15e7
- 2-pww2.2: fixed in 6e225240fd16a97c13013a4f8821d8c1fbeaed03
