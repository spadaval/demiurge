---
schema: atelier.item
schema_version: 3
id: worldcrafter-p7x1
title: Let each tab update Demiurge without closing the others
status: building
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

- [ ] A complete shell takes over immediately after installation. New navigations use it, old tabs can fetch their own hashed assets across multiple updates, and obsolete shells are reclaimed safely. An incomplete install leaves the working offline copy intact. No API, credential or unrelated cache is served or deleted.
- [ ] Check for updates on launch and on return to the app, including when connectivity returns. An older open workspace offers a quiet, accessible way to reload just this tab. First install and an up-to-date page show no false prompt. No forced refresh.
- [ ] The update action respects pending work. Flush saves and prevent a destructive reload on failure, active generation or unfinished drafts. Preserve the current URL. Registration and update failures do not block offline work.
- [ ] Cover upgrade, offline asset handling, cache cleanup, notice and reload behavior with regression tests. Document how updates work. Run bun run check.

## Scope

Keep existing hosting, offline startup and world storage. Cover migration from the previous cache format. Pages already running the old JavaScript cannot display a new button until refreshed.
