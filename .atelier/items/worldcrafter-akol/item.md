---
schema: atelier.item
schema_version: 3
id: worldcrafter-akol
title: Show an article's mentions and citations on its page, and drop its Links panel
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T00:29:00.978Z
---

## Goal

An article's Links panel mostly repeated its page: its scenes were in both places. What only the panel had (articles the text mentions, citations, and linking a scene) was hard to find. Sumeet agreed on 2026-12-24 (`worldcrafter-7o4n`) to drop the panel and show those on the article.

## Ready for review

- [x] An article has no Links tool. Its bar has History, and Write while that holds unfinished work.
- [x] In the manuscript has a "+" that links a scene in a chosen role, and a row's menu unlinks it. Both can be undone. The section is there for a writer even with no scenes yet.
- [x] Beside the text, after Notes, are the articles its text mentions, apart from itself, and its citations. A reader sees Citations only when there are some.
- [x] Selecting words in an article shows Rewrite and Cite. Cite opens the form beside the text, in view, with the caret in its first field.
- [x] An unsaved citation is kept while the page is away, counts as unfinished work, and Resume leads back to it.
- [x] A scene's Links panel is as it was. Cite puts the caret in the form's first field there too, also when the form was left open in the closed panel (the shot `links-cite-again` checks it).
- [x] `bun run check` passes, and the article and links shots pass at 3840x2160 and at 768x852 with a finger.

## Scope

An article's page and bar. A scene's Links panel becomes Details in a later item.

## Report

An article's page now holds everything it is linked to, and its bar no longer has a Links button.

Citations are their own part (`app/src/app/citations.tsx`), drawn in the frame of the place that shows them, so a scene's panel and an article's page share the same list and form. `sources.tsx` keeps only what a scene or a loose draft needs, and lost most of its lines.

Articles never had the toolbar under selected words, so citing from one meant opening the panel first and then selecting. They have it now, with Rewrite and Cite.

The column beside an article is at most 480px wide. On a full 4K window it was 990px, which put a row's "+" and menu far from its words.

### Responses

- 1-utgy.1: fixed in bd0a38819b1db6d4e411e28d203a007d633b764a
