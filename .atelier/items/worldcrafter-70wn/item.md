---
schema: atelier.item
schema_version: 3
id: worldcrafter-70wn
title: Protect pending edits and generation when switching versions
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aad337868-1751-4b86-8282-300e2404479d%3Adelegate-task%3Ae4d0d738-143c-4337-85b4-27dd2df018dc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:21:21.339Z
---

## Goal

A version switch reloads the workspace. At 9564156, preventSwitch in app/src/app/history-control.tsx checks active streams, unsent messages and page drafts, but misses an edited next request, saving bible or topic edits and request assembly. The departure guard in services.ts covers those cases. The modal and post-flush version comparison protect committed changes but cannot see an unsaved request.

## Done when

- [ ] Hold each operation open in app tests and check that Versions refuses checkout before and after flushing. Include removal and restore, pending discussion requests and generation before streaming starts.
- [ ] After completion or explicit discard, allow checkout with the existing version check. Keep automatic checkpoints and readers covered.
- [ ] Give the review service a shared way to block both Versions and world departure. Exercise it with a held review operation before and during flush. worldcrafter-t0jq supplies the live registration and integration tests.
- [ ] Use the shared in-flight checks in automatic checkpoint eligibility before and after asynchronous reads. Hold generation assembly, bible, discussion, Trash and simulated proposal writes open. Verify one timer resumes after work settles. An idle saved proposal alone must not stop checkpoints.
- [ ] Run `bun run check` in app.

## Scope

Share the relevant checks across temporary departure and version switching. Keep checkout tickets and history formats unchanged.
