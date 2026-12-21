---
schema: atelier.review
schema_version: 3
round: 3
commit: eda1c5c09c75442570fcd3892b26251e89b518a8
reviewers:
- thread:delegated-task:command%3Amcp%3Acd336d14-389d-491d-a2b6-ec5edc8c2b7e%3Adelegate-task%3A124686e7-a27a-4462-a66b-c147c6c85326
model: null
verdict: null
created_at: 2026-12-21T21:42:14.014Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: InputSelectionPlugin rewinds Slate selection when the DOM node map is dirty
Recommendation: fix now
Was: 2-zghw.3
Response: fixed in 87982e586f05c4206f87dbd41328bcbc7899fe04
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
