---
schema: atelier.item
schema_version: 3
id: worldcrafter-uiqt
title: Explain which writing and world details reached the model
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa0608bed-e308-4bfc-9cef-9014d6774b97%3Adelegate-task%3A28ac2c29-2691-4ad8-bb7e-f4b2be6a57d7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:59:46.945Z
---

## Goal

Let a writer diagnose an unexpected result from the request itself. Today a link to a scene looks like a manual pin, and Write & revise exposes a raw request body.

## Ready for review

- [ ] In Prompt and every Write & revise preset, inspect a saved breakdown without sending again. Explain automatic links, manual pins, the actual matched name or alias and overlaps. Distinguish omitted cards, excluded sections, tight budgets, a shortened prose window and missing data. Include the full task and beat direction even when the writer instruction is null. Show which material actually went out.
- [ ] Compare captured chat and completion payloads, order and budget choices with unchanged inputs before and after the change. Test mixed reasons, aliases, old requests with ambiguous pins, malformed additions, a fresh scene, the legacy path, JSON and Git round trips and prior readers. Do not reinterpret a past request using today's world.
- [ ] Keep Prompt editing, retargeting, section controls and revision history. Label an earlier breakdown when text was edited. Write & revise offers a read-only explanation without a second Send. Check both surfaces by keyboard and at narrow widths. Update PRODUCT.md and DESIGN.md.
- [ ] After a failed send or empty response, keep the assembled request available for inspection. Distinguish a failure before sending from a received response. Do not claim delivery or produce another request just to explain an attempt.
- [ ] Run `bun run check` in app.

## Scope

The context builder, request storage, shared viewer and writing tools. Keep all model inputs and the existing distinction between manual section choices and card selection. No new data sources or policy changes.
