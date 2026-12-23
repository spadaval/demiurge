# A complete readable manuscript

World home’s Download manuscript uses `writing.download` to prepare and hand
one readable Markdown file to the browser. It works offline for writers and
readers. It sends no requests and creates no editor, index or durable format.
The [saved writing selector](saved-writing.md) supplies ownership, privacy and
telling order. The [shared projection](manuscript-projection.md) supplies the
active body, private-note cuts and rich Markdown. Existing single-document
Markdown and JSON exports keep their behavior.

The writer path captures the identities and immutable trees of existing
sessions before awaiting work. It checks the version and reads one coherent
saved selection. Only sessions already belonging to permitted manuscript
bodies may flush, through their ordinary save path; export never writes a
captured tree. A failed or still-dirty save refuses delivery while preserving
the editor. It then rereads and compares every scene’s identity, order, title,
parent assignments, linked document and active content, plus container labels
and parents. Expected content comes from the captured editor tree or initial
saved body. This also requires normalized interrupted generation to have
actually saved as ready. Failed confirmation is a refusal, even after the
save succeeded. A fresh explicit attempt can confirm it later.

Title drafts need a separate check because they live outside prose sessions.
App services capture per-document scene-title revisions, per-record
book/chapter title revisions and sidebar plan-title revisions before the first
await. Sidebar drafts belong to the world session, keyed by record kind and
ID. Scene headings carry both their scene ID for sidebar edits and linked
document ID for page edits; these identities need not match. The formatter
supplies the exact contributing heading owners alongside the file. Preparation checks
those drafts after selection and again immediately before handoff, including
fields first created during the final read or version check. An unfinished,
pending or failed title save refuses the whole file with instructions to
reopen its page if closed, finish or retry saving, or discard the edit, and
make a fresh explicit attempt. For a sidebar edit, reopen Manuscript if hidden,
press Enter to save the name or Escape to put it back, and wait for a submitted save to settle or retry
its failure. Download never commits a title field.

Drafts survive tab changes and closure in their existing owner stores.
Sidebar rename text, pending saves and errors survive form unmounts. A delayed
save updates that owner even while no form is mounted; reopening recovers a
refused title for retry. Sidebar and page drafts remain independent, so saving
or cancelling one cannot discard or authorize the other.
Revision checks also invalidate an edit discarded during preparation. A
scene rename already in flight remains pending even if its draft is discarded;
discard cannot cancel a queued storage write. Once it settles, a new attempt
uses its saved result. Queued renames keep the latest input and can retry a
failure. Empty or note-only scenes, plans, unused containers and flattened
parents contribute no heading owners. Wiki and loose-draft names, synopsis,
notes and other non-title fields do not enter the title guard. Readers ignore
local drafts and keep their saved-only, zero-write path. Untouched sidebar
plans and placement-only edits do not invent a title draft. New plans without
a saved ID and noncontributing headings remain outside this checkpoint. An
edit followed by cancellation during preparation still changes its scoped
revision and requires a fresh attempt.

Session replacement, opening or closing a relevant editor, changed editor
content, a story commit, version mismatch, workspace suspension/disposal or
page cancellation invalidates the attempt. The final check and synchronous
browser handoff have no intervening await. No delayed completion can download
after leaving. Repeated activations share no work: the service rejects another
attempt while the first owns preparation, and the UI leaves its focused button
mounted and ignores repeated input. A reader flushes nothing and uses one
coherent saved snapshot, with version and lifetime checks. An unrelated
missing article does not block a complete manuscript.

`manuscriptMarkdown` formats only the selected scenes. Book and chapter IDs
control contiguous runs, so identically named groups repeat correctly. A
scene directly after a book chapter returns to level 2; unassigned prose
returns to level 1. Inconsistent or missing parent metadata flattens that
scene at level 1 in the same telling position and adds an external notice.
Plans and bodies with no visible Markdown add no headings. Unused containers
are reported separately. Real horizontal rules survive even with zero words.
No written prose means no file. Any unreadable, disputed or unfinished scene
refuses the entire file and names only the active scene and its reading-order
position. The file has no world title or synthetic separators.

The current world name is read at browser handoff, normalized and stripped of
path separators, control characters and platform-reserved filename characters.
The stem is limited to 60 Unicode code points (at most 240 UTF-8 bytes), with
Windows device names prefixed and an untitled fallback. The extension is `.md`.
The download uses `text/markdown;charset=utf-8`, removes its temporary anchor
and revokes the object URL after handoff, including browser failure. Success
means handed to the browser, not proof that the user saved it to disk.

Permanent tests compare entire hand-written Markdown files across memory and
fake IndexedDB, including repeated split groups, independent chapters,
unassigned prose, direct book scenes, special titles, nested body headings,
quotes, marks, links, private note cuts and unmatched brackets. They exercise
failed reads/saves, interrupted recovery and failed confirmation, reader
refresh, reopened sessions, alternative switches, owner/order/label/version
changes, edits during an in-flight save and the final version check, cancellation,
retry and browser resource cleanup. Mounted tests put the download beside the page and use real app
services, title stores and memory/fake-IndexedDB adapters to exercise dirty,
failed, held, queued and closed-tab titles, failed scene blur saves, drafts
begun during the last version check, discard during preparation, fresh whole-file
retry and saved-only readers. Their fault gates await real transaction completion;
no browser trial scripts are involved. Sidebar regressions cover all three
heading kinds, distinct scene/document IDs, pending and failed saves through
unmount, late edits and cancellations, independent page drafts, placement-only
forms and omitted/new headings. Restoring a world file, with its history or without, retains
the exact private source and reproduce the complete readable manuscript.

DOM tests check the native focusable button, preparation and error feedback,
repeated activation, changed world names and unmount cancellation. Wrapping
and 44px targets reuse the existing World home rules. The mission lead owns
independent Chromium keyboard, touch, and 320/860/1400px trials.
These local tests do not establish physical phone, Safari, live sync, deployed
worker behavior or actual browser disk-save completion. Concurrent writes from
outside the application still follow the existing storage and world-lock
contracts; download introduces no new cross-tab transaction or lock.
