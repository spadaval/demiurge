---
schema: atelier.review
schema_version: 3
round: 2
commit: 92ac90c70f89c900c98218770f5296efad435c9f
reviewers:
- thread:delegated-task:command%3Amcp%3A0195a74a-b1cb-4d52-8553-2b9002cbb3fc%3Adelegate-task%3A0dbdac1e-9516-4952-9e67-a9efbd673321
model: null
verdict: null
created_at: 2026-12-25T04:52:21.722Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Stopping a turn after a no-tool-call answer while an added message is waiting causes `load`/`resume` to drop the added message and mark the turn answered
Recommendation: fix now
Was: 1-ity8.1
Response: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: `sentJoined` matches joined messages by text across the whole conversation, so repeating an added message's wording can drop it on reload or state rebuild
Recommendation: fix now
Was: 1-ity8.2
Response: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
