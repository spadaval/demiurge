---
schema: atelier.review
schema_version: 3
round: 2
commit: 0913ba85438a41abb605daf86fa68ae0f5bd9c81
reviewers:
- thread:delegated-task:command%3Amcp%3A4745267e-1b40-4473-a481-b04e4e2dbd30%3Adelegate-task%3A43f6a335-d25d-45d3-b5c1-27b283449a63
model: null
verdict: null
created_at: 2026-12-16T18:35:57.833Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Native Git branches imported after a recovery snapshot or Main move get `base = head`, blocking adoption and misreporting "Make changes in this draft first."
Recommendation: fix now
Was: 1-q69p.1
Response: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: Background auto-checkpoint CAS collisions leave a stale error alert stuck in the sidebar rail
Recommendation: fix now
Was: 1-q69p.2
Response: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
