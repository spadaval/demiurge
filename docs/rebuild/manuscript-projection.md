# The same visible words for Find, counts and manuscript Markdown

`projectManuscript(value, sceneHeadingDepth = 1)` in
`app/src/manuscript/projection.ts` produces a plain projection with a source
map, a readable Markdown body, a word total and generation completeness.
Use it for scene, article and loose draft body matches and snippets. Only
scenes belong in manuscript totals and downloads. The caller selects the
world, validates ownership and supplies its active canonical content tree;
`readSavedWriting` supplies saved trees. Workspace overlays and download
preparation belong to their own items.

## Which writing survives

The tree contains the active passage alternative. This function reads no
annotations, requests, old versions, snapshots or model output records.
Ready AI segments contribute their visible blocks, including output the
writer stopped or cancelled. Placeholders contribute nothing. Every
`generating` segment contributes nothing, even when some complete words
have arrived. Its ID appears in `incompleteSegmentIds` and `complete` is
false, including when that segment is empty. A caller must not present that
total as complete or download that manuscript. Invalid content returns an
`invalid_content` error rather than zero words.

Projection never opens an editor, recovers generation, saves or changes the
input. A writable editor can recover interrupted generation to ready, but
the download path must wait for its save and a confirmed fresh read. A
normalized live editor alone does not establish saved recovery.

Closed `[[writer notes]]` disappear before either plain text or Markdown is
written. The existing `writerNoteCuts` rules apply within each block across
marked leaves and links. For example:

- `He stopped. [[check the date]] Rain fell.` becomes
  `He stopped. Rain fell.` and counts four words.
- `He stopped. [[check the date` stays literal and counts five words.
- A block containing only `[[check the date]]` contributes no body or words.
- `a [[note]] b` becomes `a b`; `a[[note]]b` becomes `ab`, as in the existing
  note projection. Cuts do not add a separator where the writer typed none.

Surviving link labels retain their marks and destinations. A link with no
non-whitespace label left loses its destination. Its surviving whitespace
becomes ordinary text so adjacent words do not join. The cuts never examine
destinations for note syntax. An unmatched bracket remains ordinary writing.
These are reversible display rules; no stored words are deleted.

## Counting and matching

`countWords(text)` counts `isWordLike` segments from
`Intl.Segmenter("und", { granularity: "word" })` on the plain text. It counts
visible link labels once and never counts link destinations, list markers,
heading hashes, emphasis delimiters, IDs or generation metadata. A real
horizontal rule survives in Markdown as `---` while contributing zero words.

In the tested Bun runtime, `can’t re-enter 3.14 café` counts five words,
`你好世界` counts two, and punctuation or emoji alone count zero. Accented
and decomposed writing retain their exact spelling. Dictionary segmentation
can vary by runtime and language; the count is a writing aid rather than a
portable linguistic definition.

If Segmenter is missing or throws during construction, segmentation or
iteration, counting restarts with a Unicode letter/number fallback. It keeps
combining marks, internal straight/curly apostrophes and numeric decimal
separators in a run, splits hyphens and ignores punctuation-only text. That
path returns `approximate: true`; callers must label its totals approximate.
For example, the fallback counts the entire `你好世界` run as one. There is
no eager Segmenter construction that could prevent startup.

Match and excerpt `plain.text` itself. Its map uses UTF-16 offsets into the
original blocks, including cuts across leaves and links. Block separators
have no source position. Omitted and empty blocks have no span. Do not reuse
an index from a normalized search string without mapping it back to the exact
text shown; normalization and case conversion can change string length.

## Formatting and existing exports

The manuscript uses the readable serializer's escaping, lists, quotes,
marks, code and links. The new `exportReadableMarkdownBody` entry point
shifts actual authored h1 through h3 by scene heading depth 1, 2 or 3, capped
at level 6. It never rewrites escaped heading-like prose or horizontal
rules. Container and scene headings, omission notices, download eligibility
and file delivery belong to the download item. Zero words alone does not
mean there is no Markdown body: a divider is still writing to preserve.

`exportReadableMarkdown` remains the standalone document serializer with
its original heading levels, literal notes and generation behavior.
`projectPlain`, `projectProse`, `projectAddressable`, model/query word counts,
Plate data and exact world-file backups keep their existing rules. Tests
pin their outputs separately from the manuscript view.

## Verification boundary

Unit tests cover the ten-word plan fixture, shifted headings, links crossing
either note edge, all 2,460 baseline link placements (945 dropped links,
including 57 whitespace-only remnants), both counting paths, absent and
throwing Segmenter before import and during use, Unicode source offsets,
and seeded valid trees without mutation. Session tests switch active
alternatives and stop real editor generation without model calls. These
checks do not establish workspace freshness, ownership revalidation, UI
behavior, download delivery or browser dictionary equivalence.
