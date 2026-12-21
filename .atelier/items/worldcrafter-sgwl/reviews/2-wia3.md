---
schema: atelier.review
schema_version: 3
round: 2
commit: 0988210747df762a95a67090a8ae4fb7b9065596
reviewers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A205aafdd-8c3f-40f1-9de4-d20de5c24d1c
model: null
verdict: null
created_at: 2026-12-21T23:39:22.818Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: FindText's direct fast path splits multi-unit graphemes and shifts offsets when İ cancels a lowercase NFC contraction
Recommendation: fix now
Was: 1-lz4q.1
Response: fixed in 6bffc5d676de8fda3c9aeb983260f21c3be06c57
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
