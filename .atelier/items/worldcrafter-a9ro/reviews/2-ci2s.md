---
schema: atelier.review
schema_version: 3
round: 2
commit: c1e394dc9f99332e82f642662069af382c9ebe1d
reviewers:
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3Af1071ea8-fd21-44d4-9125-33293905c7b5
model: null
verdict: null
created_at: 2026-12-23T06:09:58.796Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Critical: Returning from Settings to a prose editor drops the Slate caret so subsequent typing is lost
Recommendation: fix now
Was: 1-bf7b.1
Response: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: An invalid value in one role field blocks saving valid edits to sibling fields and hides the error while editing them
Recommendation: fix now
Was: 1-bf7b.2
Response: fixed in 8eb145579a761cfc03af680ea27d08b6f3a795ec
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
