---
schema: atelier.review
schema_version: 3
round: 1
commit: bc4e4a881b99d2ac3e3c4202b7ccd4dd5d2700b0
reviewers:
- thread:delegated-task:command%3Amcp%3A88bec4b6-bcb1-4c29-bfa2-f3abb100a04a%3Adelegate-task%3Aceecebd9-2c85-4c71-ad57-fe419ef4255d
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:45:32.518015680Z
---

## Summary

Complexity: high. This introduces persistent pane state and changes the contracts between navigation, sheet mounting and document-session ownership.

Value: high. Generic split panes are the walking skeleton required by the mission's outcome.

Risk of merging it: high. Normal interactions can silently discard title edits and overwrite saved model settings.

I reviewed `git diff master...bc4e4a881b99d2ac3e3c4202b7ccd4dd5d2700b0`, the item, mission architecture and applicable design rules. I traced migration, persistence, pane operations, URL synchronization, session leases, rendering and the measurement harness. `cd app && bun run check` passed with 1,808 tests and no failures. `cd app && bun run build && bun run measure:layers` passed: both layouts measured 0 px movement across nine toggles, with slowest paint times of 32.5 ms and 32.9 ms.

I also exercised the built app in headless Chrome through temporary scripts outside the repository. Actual pointer dragging changed pane widths by the requested amount; an 860 px viewport merged the strips and widening restored the split and weights. Additional browser probes reproduced all five findings below. The current tests do not cover these cases. I did not test a deployed environment, other browsers or cross-browser-tab synchronization. Nothing was pushed or deployed.

The split-pane foundation is worth building. These are correctness fixes within its scope.

## Finding 1: Important: Preserve the title draft when focus transfers the document editor
Recommendation: fix now

`app/src/app/shell.tsx:405-419` switches which pane mounts `DocumentView` during `onPointerDownCapture`. The old view unmounts before the browser blurs its title input. `TitleField` keeps its draft in component state and commits only on blur or Enter (`app/src/app/pages.tsx:183-203`), so the handoff silently discards that draft.

Reproduced in Chrome at 1600 px: open the demo scene, Split right, type `Review title draft` into the right pane's Title without pressing Enter, then click the left mirror. The left pane becomes focused, but its new Title input and both tab titles still contain `The Sealed Door`. Waiting for the save delay does not recover the edit.

Keep the draft alive across the editor handoff, or commit it before the old view unmounts. Add a regression that edits the title and switches panes with pointer events before blur, then verifies the edited title survives and saves.

## Finding 2: Critical: Keep narrow document mirrors in the promised single-column layout
Recommendation: fix now

The Done when line requiring that Document/Article sheets use the single-column layout in narrow split panes does not hold for the mirror created by Split right. `.mirror-prose` is fixed to grid column 2 (`app/src/app/styles.css:184-186`), while the below-960 px container rule changes `.sheet` to one column and moves only `.sheet-head`, `.prose` and `.gloss-column` to column 1 (`app/src/app/styles.css:3263-3271`). The mirror creates an implicit second column.

Reproduced by splitting the demo scene at a 1600 px viewport. Each pane is 649.5 px wide. The live sheet has one 594.5 px content track, but the mirror's computed tracks are `0px 594.5px`: its heading occupies a zero-width first column and its prose occupies the implicit second column. Its heading and explanatory text wrap severely, pushing the prose down to about y=524 instead of the live pane's y=271.

Apply the narrow column placement to the mirror as well, and verify that the mirror's heading and prose share one nonzero-width column below 960 px.

## Finding 3: Important: Enforce the 420 px minimum for unequal pane sizes
Recommendation: fix now

The fit and split checks consider only pane count and total width (`app/src/app/shell.tsx:237-242`), while rendering uses unconstrained saved weights (`app/src/app/shell.tsx:298`) and `splitRight` halves only the source pane (`app/src/workspace/tabs.ts:269-287`). Enough total room for N panes does not mean those weights give each pane 420 px.

Two Chrome reproductions:

- At a 2560 px viewport, open the demo split and split the rightmost inbox twice. The four panes measure approximately 1128.5, 564.25, 282.125 and 282.125 px, and Split right remains enabled on the 282 px pane.
- With two panes at 2560 px, drag until the right pane reaches its valid 420 px minimum. Narrow the viewport to 1600 px. Both panes remain displayed, but the right pane is now only 241.5 px wide, despite enough total room for two valid panes.

The Report's claim that Split right is disabled when the resulting pane would be narrower than 420 px is therefore false. Use a consistent sizing calculation that enforces the minimum when splitting and displaying saved weights after a resize or reload, as well as during dragging. Cover both unequal-size cases.

## Finding 4: Important: Prevent one Settings pane from overwriting changes saved in another
Recommendation: fix now

`app/src/app/shell.tsx:516` now permits multiple simultaneous `ModelSettingsPage` instances. Each instance subscribes to the saved profile but initializes its editable form only once (`app/src/app/model-settings.tsx:22-23`). Saving writes the entire stale form back (`app/src/app/model-settings.tsx:39-52`). A successful save in one pane leaves the other pane's unchanged fields at their previous values.

Reproduced in Chrome: open Model settings and Split right. Change Name to `Renamed on right` in the right form and save. The left form still shows `Demo model`. Change only Model to `Changed-on-left` in the left form and save. Reopen that Settings tab to read the saved profile: Model is `Changed-on-left`, but Name has reverted to `Demo model`, silently undoing the first save. The right form still displays its old Name and Model values.

Make concurrently mounted forms follow the current profile without silently discarding edits. A save of one field from a stale pane must preserve changes already saved to other fields. Add coverage for two mounted Settings sheets saving different fields in succession.

## Finding 5: Important: Give each Settings sheet its own field IDs
Recommendation: fix now

Mounting `ModelSettingsPage` per pane (`app/src/app/shell.tsx:516`) duplicates its hard-coded IDs, including `model-name`, `model-base-url`, `model-api-key` and `model-id`. `Field` uses these IDs for `label[for]` and hint associations (`app/src/app/model-settings.tsx:240-246`). Browser label activation resolves to the first matching element in the document.

Reproduced in Chrome with Model settings split into two panes: clicking the right pane's Name label focuses `#model-name` in the left pane and makes the left pane active. The visible label therefore operates a different sheet, and the other field labels have the same collision.

Generate IDs unique to each mounted Settings sheet and use them consistently for labels, hints and heading associations. Verify that clicking each form's labels focuses inputs within that same form.
