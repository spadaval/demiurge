# A complete readable manuscript

World home’s Download manuscript uses `writing.download` to prepare and hand
one readable Markdown file to the browser. It works offline for writers and
readers. It sends no requests and creates no editor, index or durable format.
The [saved writing selector](saved-writing.md) supplies ownership, privacy and
telling order. The [shared projection](manuscript-projection.md) supplies the
active body, private-note cuts and rich Markdown. Existing single-document
Markdown, JSON and Git exports keep their behavior.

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
refresh, split sessions, alternative switches, owner/order/label/version
changes, edits during an in-flight save and the final version check, cancellation,
retry and browser resource cleanup. JSON restore and Git bundle restore retain
the exact private source and reproduce the complete readable manuscript.

DOM tests check the native focusable button, preparation and error feedback,
repeated activation, changed world names and unmount cancellation. Wrapping
and 44px targets reuse the existing World home rules. The mission lead owns
independent Chromium keyboard, touch, 320/860/1400px and split-pane trials.
These local tests do not establish physical phone, Safari, live sync, deployed
worker behavior or actual browser disk-save completion. Concurrent writes from
outside the application still follow the existing storage and world-lock
contracts; download introduces no new cross-tab transaction or lock.
