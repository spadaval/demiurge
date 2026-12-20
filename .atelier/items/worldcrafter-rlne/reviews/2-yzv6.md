---
schema: atelier.review
schema_version: 3
round: 2
commit: 39a894f0bd0da65740efa129b57f5f81d4632e9e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A07648d20-e65a-483d-97c6-e83e0ad658e6
model: null
verdict: null
created_at: 2026-12-20T07:26:42.711Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: `moveChapter` stores a foreign scene ID as `beforeSceneId` at the end of a book or inside an empty book
Recommendation: fix now
Was: 1-5gie.1
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: `storyFromRecords` fails to load partial-sync v2 stories when scenes with `bookId`/`chapterId` arrive before `story` and container records
Recommendation: fix now
Was: 1-5gie.2
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 3: Important: `removeScene` leaves stale `beforeSceneId` anchors on empty containers, moving them to the end of the story or book
Recommendation: fix now
Was: 1-5gie.3
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
