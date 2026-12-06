---
schema: atelier.item
schema_version: 3
id: worldcrafter-c3b8
title: Verify real-world cold start, split panes, Wiki/Manuscript jumps, and inline Generate in browser (widescreen and 860px)
status: open
mission: worldcrafter-ejbb
labels:
- ui
- verification
priority: medium
blocked_by:
- worldcrafter-vv7s
- worldcrafter-rmce
- worldcrafter-fhxl
- worldcrafter-ah3e
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.797276159Z
---

## Goal

Run an end-to-end real-browser walkthrough of the built app (on a fresh real world, NOT `?demo`) at widescreen (`≥1440px`), laptop (`1280px`), and narrow (`860px`) viewports: verify cold start, creating a scene and a Wiki article in starter folders, splitting a Scene beside a Wiki article and beside its `Talk` backstage, jumping from a Wiki fact backlink to the Manuscript, toggling `Layers ▾` with 0 px reflow, and triggering inline `Generate next` + `Prompt`. Capture screenshots and fix any layout or interaction defects found.

## Done when

- [ ] Real-world (non-demo) cold start, folder/article creation, split panes, Talk backstage, bidirectional Wiki ↔ Manuscript jumps, collapsible `Layers ▾`, and inline `Generate next` + `Prompt` are verified in Chromium at `≥1440px`, `1280px`, and `860px`.
- [ ] `cd app && bun run measure:layers` reports 0 px prose reflow and `cd app && bun run check` passes.
- [ ] Any visual or responsive issues found are fixed and screenshots are recorded in the Report for Sumeet's sign-off.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Fix layout defects in this item. File anything that needs a behaviour change as a new item, so the verification can finish (plan review `1-ldep.6`).
- Check one defect `worldcrafter-of0g` reported: in a narrow split pane, "Split right" wraps onto its own row.
- Moving a tab between panes is `worldcrafter-5eu0`, outside this mission; do not verify it here.

## Scope

In: real-browser verification, targeted CSS/UI polish fixes, and verification report. Out: new features outside Mission `worldcrafter-ejbb`.
