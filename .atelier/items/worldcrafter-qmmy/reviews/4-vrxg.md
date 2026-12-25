---
schema: atelier.review
schema_version: 3
round: 4
commit: 93e86cbf89fb437c5f35b13017b58e910ad7f406
reviewers:
- thread:delegated-task:command%3Amcp%3A67f9d735-7c94-44fc-b773-71c641bf1c91%3Adelegate-task%3A46641489-358a-4eb3-be25-c6a6137881e2
model: null
verdict: null
created_at: 2026-12-25T11:15:14.406Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: listAgain only runs when redoing a merge (isUndoing), so restoring past a merge, dismissing the duplicate listed text, and undoing the restore (or restoring forward to after the merge) silently loses in-place prose
Recommendation: fix now
Was: 3-2yt8.3
Response: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: agreedParts keeps orphan versions:<branch> and version:<branch>/* when bases differ on branch:<branch>, silently deleting alternatives from a surviving passage
Recommendation: fix now
Was: 3-2yt8.4
Response: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
