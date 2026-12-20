# Optional metadata without setup forms

Writers and agents use the same typed commands. Nothing here is required to
start writing. World display names stay in the device registry, outside the
bible and its history.

- `setWorldMetadata` and `setBookMetadata` edit `summary`, `genre`, `style`,
  `tense`, `pov` and `eraNotes`. These are authored defaults and notes, not
  inferred restrictions on prose. The world premise, book synopsis and author
  notes remain separate fields.
- `setFolderMetadata` edits `description` and `defaultKind`. A folder's default
  suggests the new article kind in the Wiki, including its nested folders.
  Existing articles keep their kind, and the writer can choose another kind.
- `setArticleMetadata` edits `summary`, `aliases`, `tags` and `status` on an
  actor, object or entity. `setSceneMetadata` edits scene `tags` and `status`.
  Status is free text, with no imposed workflow.

Omitting a field keeps it; `null` clears it. Empty strings and arrays are kept.
The CLI offers the same commands in kebab case, with `--era-notes` and
`--default-kind`. Its lists are comma-separated; `none` clears a field.
`render --section craft` reads world and book summaries and craft defaults;
`show` reads article and scene metadata, and the agent's `wiki` reads folder
metadata. JSON backups preserve every field.

An article's `aliases` are authored alternate names. `Story.aliases` remains
record-ID redirects for merged articles. Neither establishes two identities
for one character; worldcrafter-54d6 remains undecided. Context combines
explicit names with legacy aliases and the existing conservative extraction
from notes, facts and prose. `Alias:`, `Aliases:`, the old `Aliase:`, `AKA:`,
`A.K.A.:` and `Also known as:` continue to match. Summaries and notes appear
separately on context cards. Bookkeeping compares, proposes and applies the
summary for all three article kinds while retaining author notes.

## Authored time is not sync time

`createdAt` and `updatedAt` are optional finite, nonnegative epoch milliseconds
inside the bible and its books, chapters, scenes, folders and articles. The
physical story-record write timestamp remains outside that payload.

The pure command function takes an optional explicit third argument, `now`.
Calling it without time is for fixtures and seed construction. Storage command
entry points choose one time per operation and pass it through every command,
including compound plan edits, new scenes with documents, starting planned
prose and new article documents. The CLI and agent use that same path.
New authored records get both timestamps; material edits update `updatedAt`.
Unknown historic creation times remain absent. New CLI bibles record creation
at `init`; pristine app starter records stay unstamped.

Reads, legacy migration, starter preparation, direct persistence and unchanged
commands never invent authored times. A second storage save writes no records;
an unchanged CLI save leaves the file's write time alone. A first legacy CLI
save can still persist the v2 container migration. Reordering a scene, book or
chapter stamps the moved record when the operation materially changes the
story, including when its local fields alone cannot represent telling order.
