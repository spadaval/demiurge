---
schema: atelier.item
schema_version: 3
id: worldcrafter-598n
title: 'Start a discussion with the first message and rename it after sending'
status: changes_requested
mission: worldcrafter-ygt7
labels:
- talk
- ui
priority: medium
blocked_by:
- worldcrafter-221a
- worldcrafter-70wn
implementers:
- thread:delegated-task:command%3Amcp%3A8067ad24-24d6-46c2-859b-e8045ad0d0a8%3Adelegate-task%3Ad8471a35-485d-4508-b6a0-0cebb1ddbd47
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: worldcrafter-rmce
created_at: 2026-12-06T20:44:20.476138143Z
---

## Goal

A topic opened with "New topic" (or Talk on a scene with no topic yet) is a draft held in memory until its first message (`talk.drafts` in `app/src/app/talk.ts`), but its tab is saved with the other tabs. After a reload the draft is gone and the tab stays, labelled "New topic", and opening it shows "This topic doesn't exist (any more)." (`TopicPage` in `app/src/app/topics.tsx`). Each unsent draft left behind adds another dead "New topic" tab. `worldcrafter-c3b8` saw two of them pile up in a real world.

Open a focused composer on the subject. Derive a short title from the first nonblank message, then allow inline rename after send. An unsent draft must not leave a dead topic link.

## Done when

- [x] Test first input, first send, whitespace and Unicode, rename while waiting and after a reply, save failures and reload. Preserve the topic ID, previous links, edited session prompts and historical requests.
- [x] Keep unsent typing across tab switches. Guard reload and departure while dirty. Keep the composer on a valid subject until the first durable message. Exercise older restored missing drafts without confusing them with stored topics or failed reads.
- [x] Check split panes, reader mode, keyboard and phone widths. Update PRODUCT.md and DESIGN.md.
- [x] Host a passage draft in memory on its scene discussion sheet. Test a second selection while typing, stale anchors, open beside and reload. Reuse the worldcrafter-70wn guard. Never put an unsent passage ID or text into a saved link.
- [x] Run `bun run check` in app.

## Scope

App Talk, topic sheets, composer, tabs and first-turn title handling. No persistence of unsent text by default.


## Report

A new question now lives on its subject's saved Talk route until the first
message commits. The composer starts focused, typing keeps the subject tab,
and changing or closing tabs retains the input for the current world session.
No unsent topic ID, passage anchor, quote or message enters saved tab state.
Reload returns to that subject with empty input. Browser close and reload use
the shared world/version departure guard, including unsent messages, edited
requests, generation and unfinished inline renames.

The first durable question supplies a normalized title of at most 72 Unicode
grapheme clusters. Its topic can be renamed inline while the first response is
held, and after an answer. The sender opens a kept topic tab while keeping the
subject tab. Leaving the sheet or focusing another pane during a held first
save does not pull the writer back. Renames share their draft across panes and
cannot be overwritten by the running turn's older view. IDs, saved links,
historical requests, and ordinary discussion tool policy stay intact.

A passage composer stays on its scene's Talk sheet. Choosing another passage
while text or request edits are unfinished keeps the first anchor and input
and explains Send or Discard discussion draft before selecting again. An
untouched composer can adopt a different selection. Stored-topic reads,
missing earlier draft links and failed reads have separate states and recovery
controls. Read-only subject pages never create composers.

A failed first message save can leave an empty session. Its unused generated
topic section is refreshed for the new question while authored instructions,
model and sampler overrides stay intact. An entirely authored prompt remains
authored. Existing sessions with runs and their recorded requests are not
rewritten. Generated topic context remains excluded from profile defaults.
A failed request refresh now retains authored request edits and refuses the
send, instead of replacing those edits with defaults. Consumed request edits
and next-turn edits remain separate, and a refused question is restored above
text typed while its failed save is checked.

Tests cover first input and send, whitespace, Unicode grapheme boundaries,
Ctrl+Enter, first-response and later renames, retained IDs and historical
requests, safe subject tabs through reload, browser unload and departure,
missing links and failed reads, passage replacement and explicit discard,
reader mode, open beside and a held first save across panes. Memory and
reopened IndexedDB test failed first-save context refresh with authored
instructions and session overrides. The existing 221a interruption, recovery,
context-removal and next-turn-edit tests remain in use. CSS checks cover the
shared sheet measure, visible title focus and 44px actions through 860px and
on coarse pointers. PRODUCT.md and DESIGN.md describe the resulting behavior.

Validation: `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed
TypeScript, Biome on 400 files and all 3,052 tests across 140 files, with
232,960 assertions. TypeScript and Biome passed again on the final files.
The focused final UI/style/Home run passed 79 tests; the anchored and retry
suites also pass in the full check. Existing React act warnings remain in
other app fixtures, tracked separately by worldcrafter-d93c. No warning was
suppressed. `git diff --check` and `atelier check` passed.

Limits: happy-dom and stylesheet assertions do not establish rendered layout
at 320, 860 or 1400 pixels or native browser warning behavior. The parent lead
owns isolated Chromium trials and independent review. No live provider,
physical phone, sync, build, deployment, dev server, watch, delegation, review,
merge or push was run. Unsent text is intentionally held only in memory.

### First review follow-up

The scene's Talk action now opens its subject without choosing a new scope.
The receiving sheet checks the active story and topic list before it creates
a composer. Returning to the scene keeps even an untouched passage. A changed
passage refuses Send with no topic or request. Reloading with the same tab
store recovers the scene route without the draft ID, words or anchor. Moving
the scene to Trash hides the quote and leaves the question available to copy
or discard. Restoration and retry after a failed story read bring it back.

Resolve and Archive now keep the editor available while the topic has an
unfinished title, message or request edit. Discarding a failed rename on
close could have lost the writer's work. A separate trial delayed the read
after saving “Night crossing”. Typing “ II” had appended it to the original
question. The committed title now reaches the sheet and list before the
field releases its draft. A delayed topic, list or reply read cannot undo
the edit. New topic refocuses a current question. Context and New topic
measured 18px high on touch screens and now measure at least 44px.

Isolated Chromium trials at 320, 860 and 1,400px covered held replies, an
older read overtaken by a rename, a refused first write, native reload
warnings, passage selection and return, recovery after removal, and failed
versus missing topic reads. The second rename saved “Night crossing II” at
all three widths. Cancelling reload kept the words and confirming it opened
an empty composer on the same subject. The interruption suite checked 18
cases on the revision before the final story-read retry change, plus 12
rapid retries. Tests used synthetic data and intercepted model requests.
Physical phones, Safari, live providers, deployed service workers and
cross-device sync remain unverified.

The final app check passed TypeScript, Biome and 3,060 tests across 140
files with 233,016 assertions. Existing React act warnings remain tracked
under worldcrafter-d93c. Review the delayed title reads, scene and passage
navigation, failed refresh, and blocked close with unfinished edits.

### Responses

- 1-tgzd.1: fixed in 9eb8d39148cf0e79ff40fc40adb9fa9cdb8e00be
- 1-tgzd.2: fixed in 9eb8d39148cf0e79ff40fc40adb9fa9cdb8e00be
- 2-h3wi.3: fixed in d715c95cc009c77e2bb946e52b5a5521400b8279

### Second review follow-up

A click on Resolve or Archive blurs the title field first. Chromium at
320px reproduced the race when the title write committed but its completion
was held. The topic stayed open and a warning still asked the writer to
finish the saved title.

Closing now waits for the title save on that topic. A failed save keeps
its specific error. After success, the app checks again for newer title,
message or request edits before closing. The departure guard covers the
wait, status change and refresh. A successful edit clears its warning
without dismissing a different request error.

Tests hold the write across blur and click for both actions, reject a blank
title and a storage write, and edit the title again during the wait. In
12 isolated Chromium cases at 320, 860 and 1,400px, the first click closed
the topic with the new title, including after a refused blank title. No
warning remained. Reload kept the title, status and topic URL with one
simulated provider call in total.

The final app check passed TypeScript, Biome and 3,063 tests across 140
files with 233,042 assertions. The 24 other Chromium checks, 18 interruption
cases and 12 rapid retries also passed on this revision. The same local
testing limits apply. Review the save and close ordering, retained edits
and stale warning recovery.
