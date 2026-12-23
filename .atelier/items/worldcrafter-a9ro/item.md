---
schema: atelier.item
schema_version: 3
id: worldcrafter-a9ro
title: Open Settings over the page, and apply changes as they are made
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:34:55.247Z
---

## Goal

A writer can change a model in the middle of a page and carry on where they were. Settings was a tab, so opening it replaced the page, and a picked model did nothing until a separate Save. Sumeet wants models set only in Settings, and wants it good enough that no quick-settings panel is needed elsewhere.

## Ready for review

- [x] Settings opens as a dialog over the page, from the sidebar, any link to `/settings` (with or without `?section=`), and `Ctrl+,` or `⌘,`. A Ctrl or Command click on a link in a pane opens it too.
- [x] Escape, the close button, a press on the backdrop and Back all close it. The page underneath keeps its scroll position, focus and unsent text. Escape closes a model picker or the provider dialog first.
- [x] Opening `/settings` directly works, and closing it then lands on the active tab.
- [x] Picking a model for a role applies at once. Sampling, instructions, prompt format and step limit save as they are typed. An unusable value is not saved, says so, leaves the last usable one in force and holds up no other field.
- [x] Adding or editing a provider still waits for Save, because half an address or key is of no use.
- [x] A Settings tab saved by an older build is dropped, and the other tabs open as they were.
- [x] The stored shape of providers, roles and Talk defaults is unchanged.
- [x] `DESIGN.md` and `README.md` describe it. Type check, lint, tests and build pass.

## Scope

In: how Settings opens and closes, and how a role's values save. Out: new sampler fields, which are the next item, and the story tree page's own model controls, which the item after it removes. What each provider or role holds does not change.

## Report

Changing a model from a half-written page now takes `Ctrl+,`, two presses and Escape, and the page is as it was left.

- **One place for state.** The dialog is open exactly while the address is `/settings`, so links, Back and reload need no code of their own. The pane code that kept a Settings tab in step with the address is gone.
- **Section changes replace the address.** Back therefore closes Settings, whatever was looked at in it.
- **Agent prompt before a provider.** The role now stores its own name before the first save, because without it a prompt typed before any provider existed was lost once one was added.
- **Checked in Chrome** at 1500 and 390 pixels: half-typed text, a scroll position and focus on a story tree survived opening and closing, and Escape closed one layer at a time.
- **Changed after review.** Settings now gives a prose editor its caret back, which the browser alone loses, and the menu button gets the focus when the narrow screen's drawer has closed. `bun run check:settings` tries both in Chrome in about 7 seconds. Each field saves on its own, so a bad temperature no longer holds up the context window. A failed save opens its row to say so.
- **Two tests got a 30 second limit.** "Native input after established…" in `find-dialog.app.test.tsx` and "native Slate typing…" in `input-selection.test.ts` start child processes and hit the default 5 seconds with the machine at a load of about 15. The first failed in two of two full runs and passes alone, and its process takes as long on `master`. Their assertions are unchanged.

### Responses

- 1-bf7b.1: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
- 1-bf7b.2: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
- 2-ci2s.2: fixed in 538e2173e48ab679bbeadb5d7f0e343a807bac2b
