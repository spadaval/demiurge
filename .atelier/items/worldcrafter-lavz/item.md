---
schema: atelier.item
schema_version: 3
id: worldcrafter-lavz
title: Explore and recover a World through portable Git history, drafts and proposals
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- fa9d64b4-d98b-4ef1-b6ed-7f343b1b5f44
ready: null
trivial: null
caused_by: null
created_at: 2026-12-16T17:45:06.712Z
---

## Goal

A writer can explore alternatives to a World, inspect a proposal and recover earlier work. Ordinary Git can read the same committed history without Demiurge or a server.

## Ready for review

- [ ] Record automatic and named checkpoints of the existing working store as Git objects, with stable record paths, atomic head updates and no keys or UI state.
- [ ] Fork, switch, compare and recover drafts in the web app. Track a proposal across revisions and adopt changes without losing intervening work.
- [ ] Move history out of browser storage and back. Verify native Git interoperability, offline use, error handling and the existing suite.

## Scope

The local revision layer, workspace controls and portable Git workflow. Preserve the default IndexedDB world and JSON transfers. No hosted sync, automatic merge or remote credentials.
