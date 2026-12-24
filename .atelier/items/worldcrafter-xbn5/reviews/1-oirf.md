---
schema: atelier.review
schema_version: 3
round: 1
commit: f16db94a06c673485d8370478e1a0099cc234d4b
reviewers:
- thread:delegated-task:command%3Amcp%3A01c4f535-5783-4a5a-af80-e15f6feb3e48%3Adelegate-task%3A7843733a-f29a-4ad6-b51b-c5bb9cf2c3cd
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-24T17:17:28.734Z
---

## Summary

- **Complexity:** medium. The type scale reaches every page, and three shared parts change: the History menu, the last row of a list, and where Escape is handled for a request.
- **Value:** high. Sumeet asked for actions where one expects them, and the words replace icons people had to guess at.
- **Risk of merging it:** low. Nothing stored changes, failures show, and a revert undoes it.

The value is worth the rest. No `Shrink:` or `Reject:` finding. Two findings are to fix now, and both are small.

Read the whole of `master...f16db94a06c6` (36 files) and changed no product source. On a fresh `bun run build`:

- `bun run check` passes: 5,668 tests, 0 failures.
- All 148 shots pass at 1440x900, 860x900 and 390x844 (390 with touch). I looked at the changed pages among them: scene, History and its menu, chapter, book, folder, the planning pages, Scratchpad, Discussions, Settings and both halves of the sidebar. Nothing is cut off or covered.
- At 320x640 with touch, 20 shots fail here and 22 on a separate build of `master`. All 20 fail there too; `check-scene` and `links-tool` fail only on `master`. The Report's figures hold. I did not look into its guess at the cause.
- `check:history` (320, 860, 1400), `check:story-trees`, `check:undo`, `check:regenerate`, `check:versions`, `check:first-prose`, `check:settings` and `check:sync` pass.
- Escape closes a discussion's next-turn request from the focus it opens with (the new test covers it). It no longer does so in History: finding 2.

Not checked: Safari, a physical phone, a screen reader, or a live model's turn.

## Finding 1: Critical: On a narrow page the Scratchpad's History button is an unlabelled icon

Recommendation: fix now

The Done when line "History is one labelled button in a document and in the Scratchpad" does not hold in the Scratchpad below 720px. At 390px its head reads: a clock icon, "Process", "Discuss" (shot `scratchpad-written`, `--size 390x844 --touch`). The one button this change set out to name is the only one there without a name.

`HistoryMenu` always wraps its word in `.document-tool-name` (`app/src/app/history-links.tsx:56`). `document.css:1393` hides that class in any pane up to 719px wide, which is meant for the bar at a document's foot. The Scratchpad's own rule for narrow panes does the opposite for its other buttons: it keeps the words and drops the icons (`.scratchpad-tool > .button > svg` in `scratchpad-process.css`).

In a document's bar at that width every tool is an icon, as on `master`, so that part is consistent. One thing was lost there: `MenuButton` sets no `title` when it has words, so in a narrow pane on a desktop the History icon has no tooltip, while Check scene and Links beside it do, and History did on `master`.

The shots pass because nothing checks for this. An assertion that the Scratchpad's History word is visible at 390px would.

## Finding 2: Important: Escape no longer closes an agent turn's request in History

Recommendation: fix now

The case: in a document's or paragraph's History, press Request on text the story agent wrote, click or tab into the panel that opens, and press Escape. On `master` the panel closes and focus returns to the Request button. Now nothing happens.

The change moved `closeOnEscape` from `AgentTurnSlip` and `NextTurnSlip` to `SlipHost` in `topics.tsx`. `BehindRequest` (`app/src/app/document-history-page.tsx:300`) also shows an `AgentTurnSlip` with an `onClose`, and has no `SlipHost` around it. I rendered `AgentTurnSlip` with an `onClose` from both versions and sent Escape from its close button: `master` called `onClose` once, this branch not at all. No test covers it, so the suite stays green.

Handling Escape on History's own wrapper (`.history-request`), or keeping it on the slip as well as on the host, would restore it. If both handle it, one press must not close twice.

## Finding 3: Useful: `check:history` no longer times opening a text from a click

Recommendation: defer

At 1400px the page now chooses the newest change itself, so in the 5,000-change scene the trial's click on the first row (`app/scripts/history-trial.ts`, `const newest`) lands on a row that is already chosen and does nothing. Just before the click I found one row selected and no paragraphs drawn; 1.5 seconds later, still with no click, all 200 were there. The time it reports (216 ms in my run) is what is left of the automatic load, not a click's.

It would still catch a text that is slow to load, so nothing is hidden today. Click the second row, or time from the change of address until the text is drawn. `docs/rebuild/history.md` quotes this figure.

## Finding 4: Useful: The Report leaves out three visible changes

Recommendation: defer
Dropped by 905adc02-8d96-421b-845f-771f42259f38: The Report of worldcrafter-xbn5 now names all three changes (646729a2).

Timeline, Cast, Open questions and Contradictions went from 960px to 640px wide, a beat's text is a step brighter, and the arrow that opens a role in Settings moved from the right of its row to the left. All three look right in the shots, and `DESIGN.md` covers the first. The Report and the Done when lines name none of them, so Sumeet would meet them unannounced. A sentence in the Report is enough.
