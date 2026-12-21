---
schema: atelier.item
schema_version: 3
id: worldcrafter-bp3y
title: Check what the viewpoint character and the reader know at a scene
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aae95b015-c348-4d08-90ef-bad3f3303457%3Adelegate-task%3A715a0494-b183-40c4-8f4b-0826b6a47406
- thread:delegated-task:command%3Amcp%3A4177f3f3-45d2-4246-bdcb-851c31d58397%3Adelegate-task%3Ac0c1a1b4-1355-4d66-85fb-01b268fa72fe
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:59:47.526Z
---

## Goal

From a scene, open At this point to see what happened, what the viewpoint character believes, what the reader knows and what changes here. Keep free-text beat intentions visibly separate from recorded tellings.

## Ready for review

Author-side implementation and automated checks are complete. The mission
lead owns browser integration, keyboard and width trials, as assigned.

- [x] Open the check from the scene record in the inspector, including a planned scene with no DocumentSession. Verify it creates no document and remains reachable from a written scene and in a read-only workspace.

- [x] Test an out-of-order revelation, a competing account, a belief beginning or ending at an event, withholding versus telling and a differently worded beat note. Check the same fact untracked, explicitly known and believed, even when viewpointGap returns undefined for all three. Cover no viewpoint, unplaced events and missing prose.
- [x] Check a planned and written scene, including a move, Trash and restoration. Watch ordering and disclosures update without changing the story, annotations or model input. Verify readers, split panes, keyboard and phone widths. Update PRODUCT.md and DESIGN.md.
- [x] On written scenes, make that same check reachable from the writing in readers and split panes. Read saved beat annotations without mounting an editable controller. Verify no new toolbar button, annotation writes or model calls, including on missing data or read failure.
- [x] Run `bun run check` in app.

## Scope

A compact on-demand scene check using active records and existing beat notes. Keep beat notes separate from typed disclosures. No prose inference, automatic tellings, second timeline or changes to existing knowledge semantics.

## Report

A scene now has one optional At this point check on its inspector record.
It works for planned scenes with no document session, written scenes and
read-only workspaces. The writing head and its split-pane mirror link to
that same scene record using the existing reference navigation, including
Ctrl-click to open beside it. Expand At this point on the record. The four
writing tools retain their buttons and behavior.

The check separates earlier events, viewpoint state before the opening
event, prior reader disclosures, prior withheld material, and what the scene
depicts, tells, withholds and changes. Each reference carries its name and ID.
It reads activeStory and the existing tellingOrder, toldBefore, sceneSpan,
viewpointGap and viewpointTurns queries. Explicit knowledge records and their
versions distinguish Known, Believed and Untracked knowledge even when
viewpointGap is undefined in all three cases. Knowledge-record references
point to the separately checked subject. Competing accounts remain accounts.
Changes are deduplicated and shown in story order.

Chronology comparisons guard opening and learning-boundary labels. A stable
Timeline display order cannot by itself prove a time relationship. Unordered
or contradictory boundaries and missing viewpoint remain explicit. Relative
constraints can establish an order without clock positions. Fallback holdings
from existing viewpoint rules are labelled as participation or disclosure,
not explicit knowledge. They remain uncertain if the event ordering cannot
be established. No knowledge semantics, automatic tellings or model inputs
were changed. worldcrafter-lfyv remains open.

Saved beat Summary, Purpose, learns and holdsBack text appears in a separate
Beat intentions (free text) disclosure. The check directly reads the saved
annotation and validates it with parseBeatsRecord. It never creates a passage
controller, writes annotations, infers references from prose or beat wording,
creates a document, or calls a model. Unsaved notes are excluded. Missing
notes, failed reads and unreadable notes have different explanations. Missing
or unreadable prose keeps the typed evidence available. A failed Bible read
withholds the old check until retry succeeds. Closing the check releases its
saved notes; opening or explicitly retrying reads them again.

Validation:

- The 21 focused model and app tests pass. They cover the three undefined-gap
  cases on the same fact, a competing account, a disclosed knowledge record,
  no viewpoint, unplaced and constraint-only timing, planned/written scenes,
  readers and split panes, native disclosures, saved free-text notes,
  missing/unreadable prose and annotations, failed reads and retry.
- In the flashback regression, moving the later confession after the flashback
  changes prior reader disclosures. Mara still believes the fog account at
  opening; its belief ends and her lamp knowledge starts at the depicted
  discovery. The model check itself leaves the source Story byte-for-byte
  unchanged.
- Live app checks follow disclosure moves, Trash and restoration. Removed
  records disappear from the check; restored evidence returns. Pure model
  checks also remove and restore Mara and verify her dependent fact is hidden.
- Planned-scene checks and written-scene navigation compare complete storage
  dumps before and after opening. No documents, annotations, story records,
  requests or snapshots change. A supplied model fetch spy records zero calls,
  including missing data and failed reads. Planned scenes load no sessions.
- PRODUCT.md and DESIGN.md document the entry points, timing, saved-note
  limits, missing-data behavior, wrapping and 44px responsive disclosure and
  link targets.
- `bun run check` in app passed TypeScript, Biome and all 3,905 tests across
  155 files, with zero failures. It used the requested
  `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
  `NODE_OPTIONS=--max-old-space-size=4096`.
- Checked the staged diff and its ten-file scope. `git diff --cached --check`
  passed, and Atelier validates every record with no component descriptors.

Limits: UI tests use happy-dom and local memory storage, with simulated read
failures. Browser keyboard trials, 320/860/desktop layout, two-world browser
trials and visual/discoverability judgment belong to the mission lead and are
not claimed here. Safari, physical devices, live providers, deployed workers
and cross-device sync remain unverified. The prose link opens the scene
record; opening its check is an explicit second action. No server, watch,
build, deployment, external service, bypass, delegation, independent review,
merge or push was run.

Next reviewer: run atelier review worldcrafter-bp3y using agent-factory. Read
mission worldcrafter-b62u and decisions.md section 4, then challenge the scene
check against its opening-versus-during boundary, the three undefined-gap
states, reader order after moves and Trash restoration, inactive subjects,
and missing or failed reads. Check the read-only annotation load and all
writing/reader/mirror entry points. Confirm that opening the check cannot
write, create a session on a plan, call a model, or change the four-tool row.
The mission lead arranges this review and the browser integration trials.
