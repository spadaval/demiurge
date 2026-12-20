---
schema: atelier.review
schema_version: 3
round: 4
commit: 1bab20417859c54fe9311326204932d0967146bb
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A8a3c6570-ab1f-410b-9b46-ac545ce93b78
model: null
verdict: null
created_at: 2026-12-20T10:24:40.353Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Selecting a world from `WorldRecovery` or `WorldSwitcher` disconnects a live v6 writer and upgrades its database to v7
Recommendation: fix now
Was: 3-6ofv.1
Response: fixed in 2f9c220e9227841c8d8b8c77936ae25ae2440158
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
