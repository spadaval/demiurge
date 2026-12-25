---
schema: atelier.item
schema_version: 3
id: worldcrafter-kywx
title: Put the version model's design page and a glossary of history, versions and sync in docs/
status: in_review
mission: worldcrafter-mtnr
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:0b466872-98ac-4783-9614-10ec34802f20
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:11:02.234Z
---

## Goal

Mission worldcrafter-mtnr's plan points at `docs/shaping/version-model.md` for the reasons behind its decisions, and the page isn't on `master`. The plan's branch couldn't carry it, since only an item brings files outside `.atelier/` to `master`. This item brings the page, the glossary it uses and the line of `AGENTS.md` that names both.

## Ready for review

- [x] `docs/shaping/version-model.md` says how versions work today, what is wrong, the design that mission worldcrafter-mtnr builds, and why. It agrees with the mission's `decisions.md` and `architecture.md` as merged.
- [x] `docs/glossary.md` defines the words for history, versions and sync as the app is built today, and each definition agrees with the code it names.
- [x] `AGENTS.md` says what `docs/glossary.md` and `docs/shaping/` hold.
- [x] Every link inside the two pages resolves. No code changes.

## Scope

## Report

The three files are as both reviewers of the mission's plan read them in round 1, with the changes that answered their findings (commit ab68482b on the plan's branch, since merged without these files).

A script checked that every link in the two pages points at a file or heading that exists. No tests, type check or build were run, because nothing under `app/` changes.

The page's statements about the code were checked against it by an agent that didn't write it, before the plan's review, and again by the plan's two reviewers. A scratch script outside the repository tried the merge construction; its results are in the page under "What has been tried".
