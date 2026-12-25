# Return to unfinished document work

Write, a scene's beats and Check scene (`bookkeeping` in the code) belong to the current world, checked-out version
and document, not the mounted toolbar. `createDocumentWork` lives in `AppServices`; each tool
owns a separate typed slot. The registry stores data and operation counts. A
request or mutation holds the workspace's existing session. Idle directions,
previews and errors release that hold, so closing every view disposes the editor
and reopening loads one session without sending again. The shell shows
one page, so a document has one live editor. First-article editor adoption is unchanged.

A scene's beats have three slots, all shown in the margin: `beat` for what is
being typed, `drafting` for the model's draft of one beat, which is Write's own
state and checks (`writing-work.ts`), and `beat-suggestions`. A finished draft goes
into the text at once; it stays in its slot only when it could not be placed.

A slot declares pending work and active operations independently. World home lists
pending slots with the current owner title and opens their tool directly, using
the World Article route for owned articles. The collapsed toolbar marks pending
work. Explicit discard resets only that slot, and refuses during its operations.
Bookkeeping (Check scene, in the app) uses its own `bookkeeping` slot for the original review and immutable
approvals, suggestion states, progress, Stop and errors. It keeps Auto consent,
usage count, last-run time and last-reviewed fingerprint in the same slot. Discard
clears only that tool’s result, preserving the automatic allowance and cooldown.
Applying or dismissing every suggestion releases pending guards while retaining
the completed result until discard or reload.

Selection is captured only while Write is visible. The retained quote is
the displayed and sent excerpt; selection alone does not create pending work.
Clear excerpt and explicit discard suppress the current selection, so they cannot
recreate work or leave an unsent quote on screen. Collapsed tools neither capture
new selections nor overwrite a retained target. A captured selection includes its
canonical source fingerprint and removal revision. A changed source, range order,
anchor or active alternative requires clearing and selecting again; its direction
survives. During annotation loading, retain the selected prose and range without
stamping empty anchors or alternatives. Complete the capture only when the loaded
apparatus is ready and that source is unchanged; an intervening edit requires
Clear excerpt and deliberate reselection. Send stays disabled during loading.
Reopening reuses that capture rather than adopting the current block by
ID. Send checks it before preparing and checks the request's target and ownership
after assembly, followed by a synchronous source check at dispatch. Draft beat
omits the unrelated excerpt from both the UI and packet. Unanchored beats have no
rewrite target, but still capture the selected beat and its complete anchored-block
list for insertion validation. If a selected beat disappears, keep its unavailable
choice visible until the writer chooses another beat or Free direction. Refuse
Send without clearing the direction, previews or other tool work.

The shared departure, Worldlines and browser-unload checks inspect these slots even
when no toolbar is mounted. Failed document/annotation saves keep an operation guard and
session hold until the ordinary session retry saves the pending writes. A removal
hold also prevents starting another operation on its document.

Each writing draft keeps a clone of the canonical original document, its selected
range or anchored beat, owner identity generations, target blocks and order,
assignments, active branch identities, the original assembled request and response.
A beat's original text is kept even when its displayed excerpt is empty. Insert
and Keep recheck the current source. Keep checks again at the final apparatus
mutation, after its asynchronous setup. Fingerprints include all versions of
relevant branches. Only the synchronous callback for our own mutation advances
the expected apparatus, before notifications and saving. A pre-mutation refusal
never changes the captured target. A later concurrent version or prose edit cannot
be adopted when the save returns; retry only flushes our existing effect.
A stale result stays copyable and discardable.

Insert reserves one segment ID per request. Repeated activation during or after
the write only flushes the same session. The provenance annotation uses that same
segment identity and is saved atomically with the document. A failed save, an
ordinary retry and an uncertain acknowledgement cannot allocate a second effect.
Keep likewise records an attempted apparatus mutation and retries its existing
sidecars rather than creating another alternative. A refusal before mutation does
not consume the action.

Trash refuses affected operations at request time before `loadStory` joins the
writer queue, then checks the complete graph again before the removal commits.
It does not block unrelated document work. Idle work permits removal when the
existing summary, title, plan, generation and save guards allow it. A failed removal leaves
its target valid. A successful removal hides the payload and invalidates its old
target permanently. World home offers only restore guidance and discard while
it is in Trash. Restoration makes the draft available for copy or discard and a
fresh request; it cannot authorize the old target. Each removal advances a slot
revision retained by its drafts and selection. Clearing the invalidation notice
never resets that revision or authorizes an old draft. An idle empty slot is not
invalidated. Per-draft discard clears a stale capture and its refusal, preserves
the direction, and permits a fresh request without a second discard. New requests
can coexist with old copyable drafts. Bible-only refreshes cannot infer missing
prose from a stale document list during scene or first-article creation. Confirmed
document-list refreshes still detect real orphans. Missing sources retain a
discardable recovery entry. No new unsent-work persistence or backup copies are
introduced. Reload recovers saved documents and requests, not unsent tool work.

## Evidence and limits

`app/src/app/writing-work.test.tsx` exercises real generation, document sessions,
workspace leases and storage with simulated streaming responses. Memory and
fake IndexedDB cases cover unchanged reopening for scenes, articles and loose
writing; concurrent and sequential Insert; failed document/provenance writes,
session retries and lost acknowledgements; alternative-save retry; same-ID edits,
missing blocks, range splits and moves, changed beats, alternative activation and
ownership; anchored sources with empty excerpts; failed removal, successful
removal, restoration and orphan discard. The earlier synthetic pending-review
fixture remains as a registry test; actual Bookkeeping reviews now exercise the
independent slots too.

Rendered shell cases cover World home recovery, leaving and coming back for each
source kind, one live editor, retained directions/actions/drafts, held responses,
partial streaming, errors, Stop, and recovery guidance without revealing removed
work. Guard cases cover world/version departure, and browser unload. Reader requests cannot send or mutate storage; equal
document IDs in different worlds use separate registries.

Round 2 adds 19 regressions for selected-text discard with and without Clear
excerpt; passive and retained selections while collapsed; inline and block-range
edits before sending and after remount; visible stale quote refusal and disabled
preview use; edits during a held real request-store save in assembly; unrelated
second-paragraph excerpts with anchored and unanchored beats; creation refresh
ordering; empty-slot Trash restoration; per-draft discard followed by fresh
requests while old drafts remain unusable; pre-mutation mixed-beat and delayed
setup refusals; reordered unchanged block ranges; and fresh requests beside
retained invalid drafts.
Outgoing fetch packets are intercepted and asserted, not inferred from draft
metadata. Existing shell cases now assert owner titles and actual Article routes.

Round 3 adds 24 regressions across both adapters. They cover missing selected beats
with and without remaining beats, preserved directions/drafts/independent reviews,
unchanged and edited selections during held annotation reads, Clear and Discard
during loading, concurrent creation and extension of inactive alternatives,
changes after our own Keep mutation, new anchors on previously unanchored beats
before use and during assembly, and a valid failed-Keep retry followed by Insert.
The new cases fail 22 times against the prior runtime, with two valid-retry controls
passing. The unchanged 71 prior tests plus these cases pass 95 tests.

The required `bun run check` in `app` passes typecheck, Biome and 3,737 tests
across 150 files, using the task's requested
`TMPDIR` and `NODE_OPTIONS=--max-old-space-size=4096`. `atelier check` validates the
records and descriptors, and `git diff --check` reports no whitespace errors.

These are local automated trials. The parent mission owns Chromium integration
trials at 320, 860 and 1400 pixels and independent review. This item does not verify
live providers, physical phones, Safari, deployed workers or cross-device sync.

## Retained Bookkeeping

`bookkeeping-work.ts` owns collection and Apply independently of React. Both run
inside a document-work operation that holds the existing workspace session.
Only an operation captures the session; an idle slot contains data and releases
its editor after its last tab closes. Reopening uses the current session and
checks the original fingerprint, branches, ownership and fields at the existing
guarded approval boundary, including reconnect retries. A new review cannot
authorize callbacks from the superseded review. Apply status survives a held
commit acknowledgement and a hidden toolbar without repeating the write.

The tool reads authoritative passage state itself. Loading, failed and unreadable
branch annotations disable Review and Apply, including re-review recovery buttons.
A loading branch list never counts as an empty list. Collection checks readiness
before capturing its source and again in the held session. Apply checks it at the
guarded write boundary and on reconnect. Loading has a wait message; failed or
unreadable branches direct the writer to the notice above the beats.
Neither is called a prose edit. The same review remains usable if the same
alternatives become ready; changed alternatives still require another review.

Apply and Dismiss accept only the exact current suggestion in pending or error
state. Dismissed and applied states are terminal. Old rendered buttons cannot
act on a superseding review that reuses a suggestion ID, including Clear review.
A genuine save error still permits receipt-aware retry. Request-time Trash
checks also include a matching first article document in `articleDrafts.links`
before its owner link appears in the bible; unrelated owners remain removable.

`AppProviders` advances a document-work page lifetime on pagehide or service
departure, even with no mounted Bookkeeping component. It aborts old collection
callbacks and permanently refuses that lifetime’s approvals. Persisted pageshow
allows deliberate fresh review. The notice distinguishes changed source, removal
and page restoration. A remount alone does not advance the page lifetime.

Auto remains off until selected. New prose edits schedule it only in a mounted
tool; unmount and pagehide cancel pending idle timers. A running request survives
tool unmount, and its session subscription cancels an automatic run if prose
changes offscreen. Return, enabling Auto and discard never send on their own.
The default three-run cap and 60-second interval belong to the document slot,
not the toolbar, so tab trips and discard cannot replenish them.

Regression tests in `app/src/app/bookkeeping.test.tsx` cover memory and fake
IndexedDB scene/article recovery after last-tab closure and editor replacement,
held collection and Stop, held Apply acknowledgements, request-time Trash
refusal through writer and direct command paths, unrelated removal, idle removal
and restoration, failed-removal rollback, superseded callbacks, independent
Write discard, Home routing and collapsed markers, page restoration
without a false prose-change claim, Auto limits across remount and discard,
world isolation and read-only refusal. The 99 Bookkeeping tests include the
original 21 cases, 32 recovery cases and 46 revision cases. The revision cases
cover loading, failed and unreadable replacement-session annotations, unchanged
and equal-text changed alternatives, direct collection and Apply refusal,
same-tick Dismiss/Apply, terminal states, old rendered buttons during publication,
pending first article links on both Trash paths, and guarded preparation/reconnect
rechecks with valid retries. The existing approval, Write and Trash
suites retain their original checks.

These are local simulated tests. The lead owns Chromium integration trials and
independent review. No live model, phone, Safari, worker deployment or
cross-device sync was exercised. No unsent work is made durable.
