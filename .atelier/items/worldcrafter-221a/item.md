---
schema: atelier.item
schema_version: 3
id: worldcrafter-221a
title: 'Retry an unanswered discussion turn without duplicating the message'
status: building
mission: worldcrafter-ygt7
labels: [ bug, talk ]
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8135c83e-51c6-4448-a212-0757a5690463%3Adelegate-task%3Ac26c951f-c0b4-48d1-b22d-72ff89fd98c2
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T08:48:00.597232278Z
---

## Goal

Stop a talk message being stored twice. If the writer's message is stored and the send then fails before the turn starts (a storage error, for example), the message stays in the topic with no answer, and sending again adds a second copy. `worldcrafter-ywt3` made this rarer and did not remove it (its Report).

Tie a retry to the saved turn, including the first send before its topic opens. Preserve intentional repeated messages.

## Done when

- [ ] Interrupt after saving a message but before starting a run, during the run and before attaching its finished answer. Retry after reopen with one stored question and at most one attached answer. Exercise first and later turns and rapid activation.
- [ ] Preserve the chosen context and prompt on retry. Test cancellation and intentional identical later questions. Do not infer identity from body text or promise exactly-once delivery to a remote provider.
- [ ] Run `bun run check` in app.

## Scope

Talk commands and records, agent coordination, app retry controls and tests. Keep legacy topics readable.
