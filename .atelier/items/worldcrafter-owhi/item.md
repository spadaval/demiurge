---
schema: atelier.item
schema_version: 3
id: worldcrafter-owhi
title: Open one Discussions page and keep unanswered contradictions in Continuity
status: in_review
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-598n
implementers:
- thread:delegated-task:command%3Amcp%3Aa7e27132-540d-4add-8839-eaa47dc9dad7%3Adelegate-task%3A6ed40516-85be-4cd6-9c5a-6ca1a7a680cc
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:43.332Z
---

## Goal

Make Discussions the single entry for conversations. Keep retained contradictions and their count visible in Continuity.

## Done when

- [x] Replace the separate World Talk, Open topics and mixed Inbox controls. Keep model-raised, open, archived and resolved discussions reachable. Remove village pump copy and distinguish Open questions from discussions.
- [x] Open old /talk, /topics, /topics/closed, /inbox and individual topic links and saved tabs after reload. Check Back, keyboard, phone widths, split panes, focus and mixed counts before and after resolution. Update PRODUCT.md, DESIGN.md and the Talk documentation.
- [x] Run `bun run check` in app.

## Scope

Navigation and labels over existing identities. No new model-raised topic tool or unrelated continuity changes.

## Report

Discussions now opens the World first-message composer and every conversation list from one footer entry. Open conversations retain their scope and model attribution; resolved and archived conversations appear on the same page. `/talk`, `/topics`, `/topics/closed` and `/inbox` keep their existing URLs and saved tab identities while rendering this destination. Subject and individual topic routes keep their identities. Editing and first Send retain the actual hosting tab, including the legacy aliases. Open questions is described as story decisions and candidate answers.

The footer count includes only open model-raised discussions. Continuity still computes its retained-contradiction count from the story independently. Every old Inbox destination links directly to that ledger and shows its count. Resolving a discussion removes it from the raised count without settling a contradiction. Split ledgers now have unique accessible heading IDs. Lists follow the composer in visual and DOM order, wrap long text and retain 44px link targets through 860px and on coarse pointers.

The Back failure came from moving a focused shared Slate editor into the remaining pane. Selection restoration could focus that pane and replace the requested URL. `useUrlSync` now blurs the outgoing focused contenteditable immediately before an actual URL-driven tab change. Two 1400px regressions split the same Scratchpad, visit a topic, return, type and navigate by Back or a direct route. They check focus release before the handoff, the focused pane and URL, and intact saved writing. Both fail when the blur is removed. The parent supplies separate Chromium verification of Slate's native selection restoration and hash navigation.

A split-send regression also found the background Discussions composer stealing focus after the saved topic opened. First-message autofocus now belongs only to the active pane. The 1400px regression fails without this change; 320px and 860px cases exercise the merged pane. The unused public `AppTalk.refreshNext` method and assignment were removed; internal `loadNext` remains. Ordinary tool permissions, 598n draft handling, 221a durable retry, Trash safety, chapter identities and explicit Scratchpad excerpts use their existing services and policy.

Validation: `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed TypeScript, Biome and all 3,163 tests across 143 files (zero failures). New coverage includes all four legacy destinations and saved identities through reload and Send, Back, keyboard composer focus and Ctrl+Enter, read-only access, independent mixed counts before and after resolution, split-pane labels and shared drafts at 320px, 860px and 1400px, and both navigation regressions. `git diff --check` and `atelier check` passed. The run emits React act warnings; warning cleanup is already tracked by worldcrafter-d93c.

Limits: viewport and layout assertions use happy-dom and CSS rules with simulated providers. They do not prove Chromium layout, native Slate selection restoration, physical-phone behavior, live models, cross-device sync or deployment. The parent owns Chromium trials, independent review and merge. No dev server, watch, build, live-service change, deployment, delegation, merge or push was run. PRODUCT.md, DESIGN.md and the Talk documentation describe the resulting navigation and compatibility.

### One keyboard stop for Discussions

The lead reproduced 1-hoif.1 in Chromium with one open model-raised topic. The count linked separately to the same URL, so the router announced the count as current on scene and Scratchpad pages and marked both links current on Discussions. The count now sits inside the existing link. Its accessible name includes the raised count and the whole row remains clickable. The sidebar regression failed on the two links before the fix. It now exercises clicks on the number from both subject pages and checks that only the destination becomes current.

At 320, 860 and 1,400 pixels, local Chromium found one keyboard stop at least 44 pixels high with a coarse pointer. Seven saved links from the previous app reopened with the same tab keys, discussion records and agent records. Resolving the one raised discussion left one contradiction accessible through Continuity and sent no further request. Keyboard Send kept focus in the sending pane and a second read-only tab could read all four conversations. At 1,400 pixels, Back returned to the saved discussion while the other pane retained the edited Scratchpad. These trials used local data and simulated replies. Physical keyboards on phones, Safari, live providers and cross-device sync remain unverified.

The revised branch passed TypeScript, Biome and 3,163 tests across 143 files. All 18 Chromium interruptions across first and later sends passed. In 24 memory and IndexedDB interruption cases, recovery left one saved question and one answer. Four cases retried a model call after the first response failed to commit. The app cannot guarantee single delivery to a provider.
