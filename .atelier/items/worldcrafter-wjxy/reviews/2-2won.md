---
schema: atelier.review
schema_version: 3
round: 2
commit: 9370ac03750bfa35970c85fdc0a433caf7f43275
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A8d542857-b516-40f8-ba72-7b5c08f6bb9b
model: null
verdict: null
created_at: 2026-12-20T05:40:24.540Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Pinning `?world=` in `window.location.search` corrupts hash-route search parameters and persists broken tabs
Recommendation: fix now
Was: 1-6c6y.1
Response: fixed in c67d8f5878c760aee8bf28302892622fbb9f5a62
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
