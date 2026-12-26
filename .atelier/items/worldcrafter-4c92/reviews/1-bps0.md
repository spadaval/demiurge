---
schema: atelier.review
schema_version: 3
round: 1
commit: 9c6ed8536c0f588faed2ca6975f31d05b94ecfb4
reviewers:
- thread:delegated-task:command%3Amcp%3Ad4097e13-00f7-48a0-a68a-e8d92d50969a%3Adelegate-task%3Areview-worldcrafter-4c92-r1
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-26T01:00:00.506Z
---

## Summary

The fixture, the budget guard and the recorded numbers hold up. The `atomic`
case does not yet measure what `worldcrafter-kv1y` will use it for.

**Size of the change**

- **Complexity:** medium. The scripts are self-contained, but the shared
  spend ledger and the scorers are new moving parts.
- **Value:** high. `worldcrafter-kv1y` cuts the prompt and `write` schema
  against this eval.
- **Risk of merging it:** medium. No app code changes, but a wrong score
  would quietly steer the prompt work that follows.

**What I checked**

- Read the whole diff and compared each Done when line with the code.
- `bun run check:fast` ran the test groups without a failure in the output I
  kept. `bun run types`, `bun run lint` and the two new test files (8 tests)
  passed when run again alone. None had an API key set.
- `--measure-only` printed 9,731 + 12,833 = 22,564 characters, as recorded.
- The raw report in `/tmp/coauthor-baseline-4c92.json` matches the pass
  counts, means and spreads in the item and in `docs/rebuild/coauthor-eval.md`.
  The ledger holds 458 charges totalling $0.28945.
- Ran the `atomic` case through the real runner with canned `write` calls that
  differ only in how refs are written (Finding 1).
- Ran `check-private-terms.ts` in a scratch repository (Findings 2 and 3).

**What I could not check**

- I made no live model calls, since I had no key.
- No denylist exists on this machine, so nothing mechanical confirms that the
  fixture is free of private names. It reads as original, and that is only my
  reading.

## Finding 1: Important: The atomic case fails correct saves, and the 0/5 baseline cannot be explained

Recommendation: fix now

This is the case for "atomic multi-record creation with forward `kind:id`
refs". `worldcrafter-kv1y` must cut the schema "without losing atomic
multi-record `write` reliability", and it compares pass rates with this eval.

**Correct saves fail.** `forwardRefs` in `app/scripts/coauthor-cases.ts`
inspects the raw arguments and wants `actor:tosk`, `actor:bench` and
`event:tally` spelled in full. `write` accepts a bare ID in those fields by
design (`idOf` in `app/src/story/write-schema.ts`). I sent one `write` with a
single ref shortened each time:

| Shortened ref | `write` | Saved state | Score |
|---|---|---|---|
| none | ok | correct | pass |
| `group: "bench"` | ok | correct | **fail** |
| `since: "tally"` | ok | correct | **fail** |
| actor `ref: "tosk"` | ok | correct | **fail** |
| event `ref: "tally"` | ok | correct | **fail** |
| drive's `actor` and `origins` | ok | correct | pass |

The message does ask for full refs, so spelling can be scored. It should not
be reported as a failure to create the records, and the drive's refs are not
held to the same rule.

**The recorded failures are ambiguous.** Nine of the ten live `atomic` trials
failed. In eight of those (four per model) the model made exactly one `write`
and it succeeded. Either the saved records were wrong or only the spelling
was. The report keeps each call's name and `ok`, with no arguments and no
reason, so nobody can tell which. I have not shown that spelling caused them.

**The primary model's score is at the floor.** At 0/5, a schema change that
breaks atomic writes for that model would not move the number.

To fix it:

1. Record why a trial failed, separating wrong state, more than one `write`
   and ref spelling. Keep the arguments or error text of its `write` calls.
   The fixture is public, so this exposes nothing.
2. Pass the case on one successful `write` that saves the right records,
   whichever accepted spelling it uses. Resolve bare IDs before testing for a
   forward ref. If spelling matters, report it as its own number. Add a test
   with a bare ID.
3. Rerun `atomic` at N = 5 on both models and correct the item and
   `docs/rebuild/coauthor-eval.md`. The recorded `atomic` trials cost about
   $0.02 in total. If the primary still scores 0/5, write down the cause so
   `worldcrafter-kv1y` knows the case cannot show a regression there.

## Finding 2: Useful: The private terms check misses some file names and all commit messages

Recommendation: defer

In a scratch repository with `zorblé` and `quux` on the denylist, these passed
with exit 0:

- A staged file named `zorblé.txt`. Git prints the path quoted and escaped, so
  the term never matches. Passing `-c core.quotePath=false` fixes accents.
- An empty staged file named `quux.md`. Git prints no `+++` line for it, and
  that is the only place the name is read.
- `--range` over a commit whose message says `quux`. The Done when line only
  asks for diffs, but the message is published with the commit.

File contents are matched correctly, accents included, by reading the code.

## Finding 3: Useful: A mistyped `--denylist` path counts as a clean skip

Recommendation: defer

`--denylist ../nope` prints "skipped (denylist absent)" and exits 0. Skipping
is right for the default path. When someone names a file, a missing one should
be an error, or a typo turns the check off.
