---
schema: atelier.review
schema_version: 3
round: 1
commit: 2b4bf2f7fe57f55197e27e2c9f1f77b38d3b3d61
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-kv1y-r1
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-26T02:55:17.015Z
---

## Summary

The change does what its Goal says. One new control can erase a writer's
custom prompt, and that needs a small fix before the merge.

- **Complexity:** medium. It adds a compact encoding of the `write` schema, a
  landing rule for the sidebar and a model picker over existing request edits.
- **Value:** high. Every co-author request loses 11,129 characters, and the
  sidebar opens where the writer works.
- **Risk of merging it:** medium. A worse prompt or landing would reach the
  writer, but it would show and can be reverted.

What I checked:

- **Sizes.** `eval-coauthor.ts --measure-only` gives 1,941 + 9,969 = 11,910
  characters, as reported.
- **Eval.** I did not repeat the paid runs. I recounted the raw rows in
  `/tmp/coauthor-*.json`: the baseline is 42/50 and 40/50, the final run 50/50
  and 50/50. The branch changes neither the eval script nor its scoring cases,
  so the gain does not come from easier grading. An incomplete baseline run
  for the primary model (18 rows, 14 passed) is also there. The Report leaves
  it out, and it does not change the result.
- **Compact schema.** I printed the hints for every kind and compared them
  with the full schemas. No field or description is lost.
- **Sidebar and picker.** I read `land()`, the late subject lookup, the list
  toggle, discarding and `ComposerModel`. Choosing a model does not pin the
  subject, because `heldSubject` counts only context edits.
- **Checks.** The type check, lint, all test groups `check:fast` printed, and
  `check:co-author` pass. The submitted Fold folder held only co-author, home
  and scene pictures, so I took the full set from the built app: 175 shots at
  3840x2160 and 175 at 875x915 with touch, all passing. I looked at a sample of
  the co-author pictures, including two with the keyboard open or the Fold on
  its side.
- **Not checked.** The private-terms check skips itself here because its list
  is absent. No local `llama.cpp` server was tried; `worldcrafter-kgxn` has it.

## Finding 1: Important: Choosing a prompt preset erases the writer's custom system prompt for good

Recommendation: fix now

In Settings, Co-author, the new Prompt preset select calls
`instruct(preset.prompt)` (`app/src/app/model-settings.tsx`), which saves over
the stored system prompt at once. A writer with a prompt of their own who
tries Story Sketch / Brainstorm loses that prompt. "Custom" is a disabled
option, so they can't go back, and there is no Undo.

I reproduced it by extending the preset test in `settings.app.test.tsx`: after
typing "Keep this custom prompt." and choosing Story Sketch, the stored prompt
no longer contains it, the options are `Custom (disabled) | Co-author | Story
Sketch / Brainstorm`, and the page has no Undo or Restore button.

`DESIGN.md` prefers Undo to a question. Either offer Undo after a preset
replaces a custom prompt, or keep the custom text and make Custom selectable to
bring it back. Add a test that a custom prompt can be recovered after choosing a
preset.
