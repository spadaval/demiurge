# Optional metadata without setup forms

Writers and agents use the same typed commands. Nothing here is required to
start writing. World display names stay in the device registry, outside the
bible and its history.

- `setWorldMetadata` and `setBookMetadata` edit `summary`, `genre`, `style`,
  `tense`, `pov` and `eraNotes`. These defaults apply to worlds and books.
  Chapters keep their own synopsis and notes. World premise, book synopsis
  and author notes remain separate fields.
- `setFolderMetadata` edits `description` and `defaultKind`. A folder's default
  suggests the new article kind in the Wiki, including its nested folders.
  Existing articles keep their kind, and the writer can choose another kind.
- `setArticleMetadata` edits `summary`, `aliases`, `tags` and `status` on an
  actor, object or entity. `setSceneMetadata` edits scene `tags` and `status`.
  Status is free text, with no imposed workflow.

Omit a field to keep it. Use `null` to clear it. Empty strings and arrays are kept.
The CLI offers the same commands in kebab case, with `--era-notes` and
`--default-kind`. Lists use commas. Use `none` to clear a field.
`render --section craft` reads world and book summaries and craft defaults.
Use `show` for article and scene metadata and the agent’s `wiki` for folder
metadata. JSON backups preserve every field.

An article's `aliases` are authored alternate names. `Story.aliases` remains
record-ID redirects for merged articles. Neither establishes two identities
for one character. The question in worldcrafter-54d6 remains undecided. Context combines
explicit names with legacy aliases and the existing conservative extraction
from notes, facts and prose. `Alias:`, `Aliases:`, the old `Aliase:`, `AKA:`,
`A.K.A.:` and `Also known as:` continue to match. Summaries and notes appear
separately on context cards. Bookkeeping compares, proposes and applies the
summary for all three article kinds while retaining author notes.

Editor mentions and Sources suggestions match authored names alongside legacy
aliases. Sources also checks the existing alias lines in notes and facts.
Matching a name creates no annotation or identity redirect.

## Keeping unrelated offline edits independent

The optional `worldMetadata` record holds the world summary, craft fields and
authored times. The existing `story` record still holds version and premise.
Older writers drop extra fields from `story` when opening a world. Giving
world metadata its own record makes those writers refuse to edit the bible
until updated. Back up a world before moving it between versions.

The world's `updatedAt` tracks edits to its own summary and craft fields.
Editing the premise or an article leaves that timestamp alone. Sync resolves
conflicts per record, so a timestamp-only write could otherwise replace an
offline edit from a second device. Two edits of the same record still use
the existing sync conflict rules.

## Authored and storage timestamps

`createdAt` and `updatedAt` are optional finite, nonnegative epoch milliseconds
inside the bible and its books, chapters, scenes, folders and articles. The
physical story-record write timestamp remains outside that payload.

The pure command function takes an optional explicit third argument, `now`.
Calling it without time is for fixtures and seed construction. Storage command
entry points choose one time per operation and pass it through every command,
including compound plan edits, new scenes with documents, starting planned
prose and new article documents. The CLI and agent use that same path.
New authored records get both timestamps. Material edits update `updatedAt`.
Unknown historic creation times remain absent. New CLI bibles record creation
at `init`. Pristine app starter records stay unstamped.

Reads, legacy migration, starter preparation, direct persistence and unchanged
commands never invent authored times. A second storage save writes no records.
An unchanged CLI save leaves the file's write time alone. A first legacy CLI
save can still persist the v2 container migration.
When only telling order changes, sync writes `sceneOrder` and leaves article,
scene and container times alone. Editing membership or moving an empty
container changes the affected records and stamps those edits.
