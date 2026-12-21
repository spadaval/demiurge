---
schema: atelier.item
schema_version: 3
id: worldcrafter-hydv
title: Let writers start discussions when the browser cannot segment graphemes
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T16:07:21.008Z
---

## Goal

Writers on browsers without Intl.Segmenter can open Discussions and ask their first question. At f1908767, call firstMessageTitle("Why is Mara here?") from app/src/talk/scope.ts after deleting Intl.Segmenter in an isolated Bun process. It throws before returning a title. Both the subject draft and Send use this helper. The separate word comparison change protects workspace startup but leaves this older dependency in place.

## Ready for review

- [ ] Open a draft, send one question, rename it and reload with Intl.Segmenter unavailable. Check that exactly one topic and one writer message were stored and the complete question survived.
- [ ] Preserve current titles when grapheme segmentation works. Exercise combining accents and emoji around the length limit with and without support. Avoid silently splitting a visible character or dropping the question.
- [ ] Run `bun run check` in app.

## Scope

Discussion title generation and tests. Keep stored topic identities, history, tool policy and the word comparison controls unchanged.
