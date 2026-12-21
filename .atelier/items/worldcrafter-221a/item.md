---
schema: atelier.item
schema_version: 3
id: worldcrafter-221a
title: 'Retry an unanswered discussion turn without duplicating the message'
status: changes_requested
mission: worldcrafter-ygt7
labels: [ bug, talk ]
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8135c83e-51c6-4448-a212-0757a5690463%3Adelegate-task%3Ac26c951f-c0b4-48d1-b22d-72ff89fd98c2
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T08:48:00.597232278Z
---

## Goal

Stop a talk message being stored twice. If the writer's message is stored and the send then fails before the turn starts (a storage error, for example), the message stays in the topic with no answer, and sending again adds a second copy. `worldcrafter-ywt3` made this rarer and did not remove it (its Report).

Tie a retry to the saved turn, including the first send before its topic opens. Preserve intentional repeated messages.

## Done when

- [x] Interrupt after saving a message but before starting a run, during the run and before attaching its finished answer. Retry after reopen with one stored question and at most one attached answer. Exercise first and later turns and rapid activation.
- [x] Preserve the chosen context and prompt on retry. Test cancellation and intentional identical later questions. Do not infer identity from body text or promise exactly-once delivery to a remote provider.
- [x] Run `bun run check` in app.

## Scope

Talk commands and records, agent coordination, app retry controls and tests. Keep legacy topics readable.


## Report

A question now commits with a pending turn that names its durable message ID,
reserved run number, chosen packet and edited context, prompt, and session model
and sampler overrides. Try again starts a missing run, resumes a saved run, or
attaches its finished answer locally without a configured provider. Attachment
and clearing the pending turn commit together. Later identical questions get
different message IDs. No text matching decides identity, and no request runs
on load.

All Talk instances on an adapter share topic run exclusion and write queues.
The app prevents rapid repeated activation from restoring already stored text,
keeps newer typing, and exposes Try again for saved questions after interruption
or Stop. A provider that answers after Stop cannot attach that late answer.
Ordinary discussion tools and their approval behavior remain as before.

Before each provider or tool call, recovery rereads the topic and active subject,
checks the complete saved pending capability, and checks structured context
sources across saved run packets and the pending turn. This catches removed
subjects, linked actors, scenes in World context and changed passage anchors,
including before paused tools. Unrelated field edits and disconnected Trash
remain valid. Refusals retain the question and explain restoration or starting
a fresh discussion. PRODUCT.md, DESIGN.md and the Talk contract describe these
behaviors. Title, first-message composer and route work remain with 598n.

Verification includes 32 before/after commit cases on memory and reopened fake
IndexedDB, across first and later sends and question, run, response and answer
attachment commits. Additional tests cover original edited requests after later
session changes, offline answer attachment, two Talk instances, cancellation,
late provider completion, intentional repeats, removed subjects and context,
stale passage anchors, paused tools, restoration and unrelated edits. A React
app test opens a saved unanswered question in a fresh app session and retries
it into one question/answer pair. Existing Talk and runner tests remain in use.

`NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed in app: type
checking and Biome passed, and all 3,004 tests across 140 files passed with
232,656 assertions. The suite emits React act warnings in app fixtures; no
warning suppression was added. `git diff --check` and `atelier check` passed.

Limits: provenance follows the structured link graph conservatively, so removal
of an indirectly connected source can require restoration. Older packets have no
such provenance; after Trash changes, a changed older packet is refused with
recovery instructions. Earlier topics and session records remain readable.
These are local storage guarantees, not exactly-once delivery to a provider.
No live provider, Chromium, physical-device, live sync, build or deployment trial was
run. The lead owns independent review, Chromium trials and merge. No review,
merge or push was performed by this implementation task.
