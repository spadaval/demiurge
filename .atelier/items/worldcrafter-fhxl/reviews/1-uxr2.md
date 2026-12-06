---
schema: atelier.review
schema_version: 3
round: 1
commit: 47e8ceb4a612e8edd85398796cad6b1cc6afda0f
reviewers:
- thread:delegated-task:command%3Amcp%3Aa460664c-8082-4f73-8f4f-9e92ae1e8e8e%3Adelegate-task%3A94cb651c-a648-4180-9fbc-9ae8423f00b3
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T18:22:58.818729641Z
---

## Summary

Complexity: medium. The change spans the generation service, Plate positioning, popover focus, CSS and browser measurements.

Value: high. These controls deliver the mission's generation-at-the-caret workflow and remove masthead clutter.

Risk of merging: high. A pending generation can outlive its document session and silently lose the returned text, as reproduced below.

I checked the changed source and tests against the Done when lines and DESIGN.md. `cd app && bun run check` passed: 1,839 tests, no failures, with TypeScript and Biome clean. `bun run build` passed. `bun scripts/measure-layers.ts` passed all 14 steps in each of its two wide layouts, with 0 px prose movement and a slowest toggle of 17.4 ms. The direct-fire, editable Prompt slip, scene-specific Subtext and popover keyboard paths have passing application tests.

I also ran independent headless Chrome geometry checks at 900 px and 390 px, and a service-level reproduction that held the bible read during request assembly, stopped generation, closed the tab, and then released the read. Those exposed the two problems below. I did not check a real model endpoint, a physical touch device or a screen reader. The supplied measurement script does not cover a pane below 960 px; its wide-layout evidence holds, but does not establish narrow-layout behavior.

The scope and value are proportionate to the Outcome; neither a smaller substitute nor a scope reduction is warranted.

## Finding 1: Important: Closing a tab during assembly sends a late request and loses its output
Recommendation: fix now

`app/src/app/generation.ts:414` records a pending fire only in `firing`, while `stop` at line 534 cancels the generator and waits only for `running`. During `assemble`, neither the generator's active state nor `running` represents the pending operation. After the await at line 418, the captured session and generator are used to send without checking whether Stop cancelled the fire or the session was disposed.

The normal tab-close path in `app/src/app/shell.tsx:627` calls `generation.stop` before closing and saving the document. I reproduced the race with the actual workspace and generation services: hold `storage.storyRecords.list` with a promise, start `generateNext`, wait until the held read starts, call `generation.stop`, close the tab, then release the read. Before release, the session is gone and no fetch has happened. Afterwards, one fetch occurs, the disposed editor contains a ready AI segment with "Late output.", and the stored document still contains only its original paragraph. The notice incorrectly announces that the AI text is ready. Closing a tab after pressing Generate can therefore spend a request and discard its response.

Make the pending assembly part of the fire's cancellation lifetime so `stop` invalidates it before returning, and ensure it cannot send into a closed or replaced session. Add a regression test with a held assembly that stops and closes before release, asserting no late fetch or editor mutation; also cover Stop while the document stays open. Guard the operation itself, rather than only hiding the bar or checking the active stream.

## Finding 2: Important: The Layers popover hides every row label in narrow panes
Recommendation: fix now

`app/src/app/styles.css:768` fixes the 220 px popover to the button's right edge. Below 960 px, the existing container rule at line 3412 puts the controls on a full-width row starting at the pane's left edge. The button is then too far left for a right-aligned popover, and no narrow-pane positioning override exists.

In the built demo at both 900 px and 390 px window widths, the Layers button starts at x=16 and ends at x=112.61. Opening it puts the popover's left edge at x=-107.39. The five toggle labels start at x=-94.39 and all end left of x=0, so Speakers, Time, Subtext, World and Notes are completely invisible. This affects the ordinary single-column layout, not just an unusual viewport or an oversized speaker name. The old visible strip did not have this failure.

Keep the popover inside its pane or viewport when the button moves to the left, for example by aligning its left edge with the button in the below-960 px layout. Add a narrow-pane browser geometry assertion that the popover and its labels remain visible, while retaining 0 px prose movement. The current two wide measurements cannot catch this regression.
