---
schema: atelier.review
schema_version: 3
round: 3
commit: ca51670bc078ebf460da4f255ee84f80214ae4c6
reviewers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3A758699c1-87fa-40b1-9f0f-c73cd211266e
model: null
verdict: null
created_at: 2026-12-21T20:45:28.886Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: `documentSaved` awaits `currentVersion` before invalidating an in-flight read, letting a stale read or `closeTab` publish an older body
Recommendation: fix now
Was: 2-vw03.3
Response: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: `Retry saves` stays permanently visible on World home after a failed retry recovers in the background
Recommendation: fix now
Was: 2-vw03.4
Response: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
