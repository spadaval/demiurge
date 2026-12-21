---
schema: atelier.item
schema_version: 3
id: worldcrafter-bp3y
title: Check what the viewpoint character and the reader know at a scene
status: in_review
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aae95b015-c348-4d08-90ef-bad3f3303457%3Adelegate-task%3A715a0494-b183-40c4-8f4b-0826b6a47406
- thread:delegated-task:command%3Amcp%3A4177f3f3-45d2-4246-bdcb-851c31d58397%3Adelegate-task%3Ac0c1a1b4-1355-4d66-85fb-01b268fa72fe
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:59:47.526Z
---

## Goal

From a scene, open At this point to see what happened, what the viewpoint character believes, what the reader knows and what changes here. Keep free-text beat intentions visibly separate from recorded tellings.

## Ready for review

Review the three-pane navigation fix in 77e6ed9a. Try the middle
mirror’s link with World home or the same scene record focused in the
third pane. Check Back and Forward in the middle pane and verify that
Ctrl/Meta-click still follows the usual open-beside behavior.

- [x] Open the check from the scene record in the inspector, including a planned scene with no DocumentSession. Verify it creates no document and remains reachable from a written scene and in a read-only workspace.

- [x] Test an out-of-order revelation, a competing account, a belief beginning or ending at an event, withholding versus telling and a differently worded beat note. Check the same fact untracked, explicitly known and believed, even when viewpointGap returns undefined for all three. Cover no viewpoint, unplaced events and missing prose.
- [x] Check a planned and written scene, including a move, Trash and restoration. Watch ordering and disclosures update without changing the story, annotations or model input. Verify readers, split panes, keyboard and phone widths. Update PRODUCT.md and DESIGN.md.
- [x] On written scenes, make that same check reachable from the writing in readers and split panes. Read saved beat annotations without mounting an editable controller. Verify no new toolbar button, annotation writes or model calls, including on missing data or read failure.
- [x] Run `bun run check` in app.

## Scope

A compact on-demand scene check using active records and existing beat notes. Keep beat notes separate from typed disclosures. No prose inference, automatic tellings, second timeline or changes to existing knowledge semantics.

## Report

### Round 4. Returning to the right pane

Finding 3-9gdk.1 reproduced in all six Chromium trials at 1,920 pixels.
With World home in focus in a third pane, Back opened World home in the
middle pane. With the same scene record in focus, activating the middle
mirror’s link left it showing prose. Mouse, Enter and touch all failed.

The mirror waits until activation to focus its pane so the link survives
pointerdown. If another page owns the URL, the click now finishes that
focus change and flushes the router’s history replacement before the link
pushes the scene. The ordinary two-pane path and modified clicks are
unchanged. Both new mounted tests failed on the prior code. The six
Chromium cases now open the record, return to the prose and reopen the
record in the middle pane, with the third pane intact. Stored records were
unchanged and no model call was made.

TypeScript, Biome and all 3,923 tests across 155 files passed. The suite
still emits the React act warnings tracked by worldcrafter-d93c. The 42
scene checks, seven earlier history cases, three event-end checks and
three world-isolation checks passed again in local Chromium. The largest
synthetic example showed 409 rows in 194 ms on this run. Timing varies
with the machine. These checks use simulated touch and local data. They
do not cover physical devices, Safari, live providers, deployed workers or
cross-device sync.

### Round 3. Returning to prose and checking unfinished events

The round 2 scene link opened the intended pane but replaced the browser entry
for the prose. Back skipped the document at 320, 860 and 1,400 pixels. I took
over to fix this before merge and to address the remaining timing case from
review 2-vkuq. The change is in 716e2c69.

Ordinary activation now focuses the originating pane and lets the router
follow the link. The shell still handles Ctrl/Meta-click. Four mounted
checks reproduced the lost history entry on the prior code. They now
check both Back and Forward from writer, reader and mirror links.

Finding 2-vkuq.3 also reproduced. A wreck before opening established that
the storm containing it had begun. It left the end of the storm unknown.
Both the event list and the viewpoint check now compare event completion
with the opening instant. A test covers the unknown end, a half-open clock
interval excluding the opening instant and a storm containing the
opening event. No shared chronology or learning rules changed in round 3.

The full check passed TypeScript, Biome and 3,921 tests across 155 files.
Existing React act warnings appeared in other suites. All 42 local Chromium
trials passed, including keyboard activation, reader access, saved note
recovery, scene moves and Trash restoration at 320, 860 and 1,400 pixels.
Seven additional Back and Forward trials passed, covering mouse and
keyboard, live and mirror panes, a reader and an unfocused document beside
World home. The storm cases passed at all three widths. Two worlds sharing
scene and fact IDs kept distinct knowledge and beat notes through reload.
A synthetic world with 200 extra scenes showed all 409 rows in 204 ms here,
compared with 5,806 ms before the shared chronology work in round 2.
These local runs do not verify physical phones, Safari, deployed workers,
live providers or cross-device sync.

### Round 2

At this point now preserves mirror navigation and checks opening knowledge
against recorded chronology. Round 2 took over the existing branch after
review 1-no0x requested changes. Both blocking findings, deferred finding .3,
and the lead's additional equal-label, colon-ID and scale findings reproduced.
All were addressed. No deferred record was settled.

A scene record still offers the on-demand check for planned scenes, written
scenes and readers. Writing links to that same record outside the four-tool
row. Saved beat intentions remain separate free text, read without a mutable
annotation controller. Opening creates no document or model request.

Changes in this round:

- Mirror reference links survive pointerdown and keyboard focus. Ordinary
  activation uses the initiating pane; Ctrl/Meta-click uses the existing
  open-beside command. Pane focus transfers on navigation. Clicking mirror
  prose still transfers the single live editor and retains four tools.
- The opening is a depicted event whose start is provably no later than
  every other depicted start. This searches the depicted events rather than
  taking the display sort's first event. Nested `during` constraints work
  without clock positions, including reversed depict order.
- Shared learning rules now expose their typed participation and disclosure
  sources before assigning display ranks. The check proves that participation,
  a version's event, or every event of a disclosure scene finished strictly
  before opening. Unplaced scenes, simultaneous events and overlapping
  intervals cannot establish a prior holding. Manuscript order still decides
  prior reader disclosures. Only sources relevant to the reference can make
  its fallback uncertain; unrelated unplaced events cannot erase a holding.
- Explicit knowledge remains distinct from inferred holdings and competing
  accounts. A `since` event must finish before opening; a holding ending at
  opening still holds immediately before that event. Uncertain group
  membership cannot establish participation. Partial or unordered membership
  evidence remains uncertain. Shared viewpointGap, viewpointTurns and
  sceneSpan retain their existing rank and manuscript semantics.
- Structural reference and change keys preserve colon-containing IDs in both
  model deduplication and React lists. The repeated version account still
  collapses to one change. Display reference syntax and persisted data stay
  unchanged.
- One compiled chronology and one event display order serve the whole check.
  Changes use the shared turns implementation with that order. Work lives
  inside this check; no global cache or second persisted timeline was added.
  Component memoization avoids recomputation on unrelated local renders.
  PRODUCT.md and DESIGN.md describe the navigation and timing rules.

Validation:

- All 57 focused model, app and existing viewpoint tests passed as part of
  the full suite. Regressions exercise
  participation, objects and versions before/at/after opening; inactive
  accounts; unplaced disclosures in both manuscript orders; equal instants
  under renamed labels; overlapping and multi-event scenes; scoped
  uncertainty; nested constraints and explicit holdings; uncertain membership;
  persisted colon IDs; and changes after switching or mutating source worlds.
- Mounted tests send pointerdown, focus, mouseup and click to the same mirror
  node, as well as keyboard focus and Enter's activation click. They check
  ordinary, Ctrl and Meta destinations, editor ownership and ordinary mirror
  prose activation. Storage dumps and model-call spies remain unchanged.
  Rendered colon-ID changes survive a story reread and still collapse the
  duplicate account.
- All four unchanged disposable Bun probes passed. The 200-additional-scene
  check retained all 409 rows and measured 23 ms here, versus 2,095 ms before
  this round. These are local Bun measurements, not browser performance
  claims. The deterministic 200-scene regression requires exactly one
  chronology compilation and one event sort and verifies evidence counts.
- `bun run check` passed TypeScript, Biome and all 3,920 tests across 155
  files, with zero failures. It used the requested temporary-directory and
  4 GiB Node heap settings.
- Checked the staged eleven-file scope. `git diff --cached --check`,
  `atelier check` and `atelier check --staged` passed; the repository has no
  component descriptors.

Limits and independent review targets:

The mounted tests use happy-dom. It does not synthesize the native Enter
click, so the test explicitly sends that click after checking focus survived.
The lead owns real Tab/Enter, pointer sequences, ordinary and Ctrl/Meta-click,
320/860/desktop widths, two-world browser trials and Chromium performance
reruns. No browser success or resolution of the reported Chromium hang is
claimed from Bun timings. Group membership is deliberately conservative when
its interval cannot be proved across a source. Challenge those boundaries,
non-strict constraints and shared-query parity during independent review.

### Responses

- 1-no0x.1: fixed in a7f58c88d7dafd894998043a7e54f73c725e94ce
- 1-no0x.2: fixed in a7f58c88d7dafd894998043a7e54f73c725e94ce
