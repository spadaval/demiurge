---
schema: atelier.review
schema_version: 3
round: 2
commit: fcdc5493c6733ccf2776bc4c4194c7acbefb47b9
reviewers:
- thread:delegated-task:command%3Amcp%3Afc475c91-a0ad-4189-8f40-d58a38a82c1c%3Adelegate-task%3A7895ff56-424f-41c6-ab43-a980de2b9c36
model: null
verdict: null
created_at: 2026-12-21T10:04:58.536Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Critical: `History accompanying sends` gets permanently stuck on `"Reading saved history…"` after follow-up replies
Recommendation: fix now
Was: 1-ub4p.1
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: Scratchpad discussions run `beforeContext()` (`workspace.flushAll()` and dirty-writing checks) on open, every draft keystroke, and Send
Recommendation: fix now
Was: 1-ub4p.2
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 3: Important: `History accompanying sends` stays stuck on `"Reading saved history…"` when no Agent model is configured
Recommendation: fix now
Was: 1-ub4p.3
Response: fixed in a928e56a5e138eceda5137da71e15e3f4504335b
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
