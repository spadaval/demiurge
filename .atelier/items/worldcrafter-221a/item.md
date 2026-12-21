---
schema: atelier.item
schema_version: 3
id: worldcrafter-221a
title: 'Retry an unanswered discussion turn without duplicating the message'
status: in_review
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

### First review follow-up

The first review found that a deletion could strand the question that requested it. The guard now checks for hidden material and follows article redirects. Deleting an incidental fact or drive does not block the next call. When a tool removes the subject itself or moves writing to Trash, the turn finishes with the edit and its trace. Any remaining calls in that response are recorded as skipped. A notice explains why there is no further model reply. This keeps the conversation from sending the removed material back to the provider.

Before saving a first or later question, Talk checks the subject, passage, chosen packet and prior history. A stale quote still has a note on the scene, but cannot be sent. The composer retains a refused message. A committed question consumes the submitted request edits even when its run fails to start. Retry leaves edits for the next question alone. Sending while an unstarted question awaits retry reports unanswered.

A separate trial found that an unlinked character's notes survived in a saved tool answer. In memory and IndexedDB, both show and render resent those notes after removal during a run, on retry and in a later turn. All 12 cases now refuse the request. The runner checks the current session including tool answers recorded since the turn began. Focused lookups follow links. Whole-story searches and edit reports conservatively track active owners. An older tool transcript without sources cannot be resent with material in Trash.

Isolated Chromium trials used simulated responses at 320, 860 and 1,400 pixels. In 18 interrupted first and later turns, each question had one answer after recovery and no request ran on reload. In 12 repeat-activation trials, two retry clicks issued one request and kept the next identical message ready to send. Sending it intentionally then stored a second pair. A separate 24-case memory and IndexedDB trial produced one pair per case. Losing a response before its local commit required a second provider call in four cases.

Across those widths, 18 imported subject and context cases and nine tool-history cases checked removed, restored and unrelated material. A removal followed by a list call in one response saved the removal, showed the skipped call before and after reload, and retained the refused follow-up in the composer. No physical phone, live provider, live sync or deployed service worker was tested.

The final app check with NODE_OPTIONS=--max-old-space-size=4096 passed TypeScript, Biome on 400 files and all 3,025 tests across 140 files. The focused retry and topic suites passed 95 tests. React act warnings remain in other app fixtures.

### Second review follow-up

Both follow-ups reproduced on memory and IndexedDB. A World contradiction named a member and group with no other links to the discussion. Removing either let the saved names travel in a later request. The packet now uses the same findings to render the report and track both actors. An unrelated membership with no displayed contradiction does not block sending.

A passage tool could unlink the scene document and strand an unanswered question. Talk now checks the full subject against the proposed edit inside the transaction. Losing the passage ends the turn with the saved edit and skips later calls. An ordinary scene discussion can continue when the same document is detached. The tests cover an initial send, retry and offline reopen.

A Chromium trial showed an error before the rejected question reappeared. Holding the topic list read reproduced a second problem on both first and later sends. Restoring the question overwrote anything typed in the meantime. The app now keeps Send and Retry locked while checking the save and returns the refused question above the new words for the writer to review. A successful first question stays sent even if the topic list fails to refresh.

In isolated Chromium at 320, 860 and 1,400 pixels, six retries with the member or group in Trash issued zero requests. All six restored cases issued one intercepted request each with both names. At each width, detaching a passage on retry left one question and one local outcome after reload. The second tool did not run. A follow-up kept both the refused text and the text typed during the held read. These checks used synthetic worlds and simulated providers.

The 24 interruption trials on both adapters and the earlier Chromium recovery and visibility cases passed again. Six Chromium trials across the three widths also confirmed that retry used the saved context while the next question kept its separate edits. With `NODE_OPTIONS=--max-old-space-size=4096`, `bun run check` passed TypeScript, Biome on 400 files and 3,040 tests across 140 files. React act warnings remain in the suite.

### Responses

- 1-5j0l.1: fixed in e693ba8644a6b5d84bafcbc98176da5683273b5a
- 1-5j0l.2: fixed in e693ba8644a6b5d84bafcbc98176da5683273b5a
- 1-5j0l.3: fixed in e693ba8644a6b5d84bafcbc98176da5683273b5a
