---
schema: atelier.review
schema_version: 3
round: 2
commit: 2dad20ee86b6755f8013c6bd5b7149de11c44708
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A33968572-953e-4219-be89-e027c1641303
model: null
verdict: null
created_at: 2026-12-20T14:52:30.781Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Parked saved-article state hijacks subsequent creation requests and deadlocks if that article is removed
Recommendation: fix now
Was: 1-sw9j.1
Response: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: Navigating away during Open saved article reports a false unavailable-article error
Recommendation: fix now
Was: 1-sw9j.2
Response: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
