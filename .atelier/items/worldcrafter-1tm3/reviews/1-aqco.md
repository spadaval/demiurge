---
schema: atelier.review
schema_version: 3
round: 1
commit: 8e659dc5ede1a8ba3e001e88cbbf1ab2338f5739
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-1tm3-r1
model: null
verdict: conditional
created_at: 2026-12-26T01:44:32.399Z
---

## Summary

- Complexity is high. A new record and a new event link cross storage, chronology, sync, Undo and both editing interfaces.
- Value is high. The timeline, dossier and event editor all need the same interpretation of dates and nesting.
- Risk of merging is high. A wrong date or containment edge can silently change the order that later story checks use.

I reviewed `master...8e659dc5ede1` against the item and the mission's registration checklist. The value warrants the scope. The cycle rule preserves the stored edges, and the single eras field already merges as one value.

I ran 455 tests in 10 files covering eras, hierarchy, nesting, write, script records, co-author tools, stored sync, history and Undo. All passed, including both merge orders and concurrent removal. I also tried the cases below directly in Bun. I inspected the cross-build trial and relied on the implementer's run against `405ec020` and build report. I did not repeat the full suite. The private terms command skipped because the denylist is absent.

## Finding 1: Important: Listing CE first makes the co-author reject 44 BCE

Recommendation: fix now

In `app/src/story/eras.ts` lines 139–166, `eraIn` accepts the first matching suffix. I gave `WRITE.parse` and `planWrite` a forward CE (Common Era) followed by a backward BCE (Before Common Era), both at epoch 0. The event date `44 BCE` failed at `events[0].when.start` because the parser took off CE and tried to read “44 B”. The full name failed on “44 Before”. Reversing the array gave the expected position [-44, -43). The app displays “44 BCE” in both cases.

Prefer the longest matching normalized label or name across all eras. Keep the existing digit boundary and test both orders with the label and full name, including a co-author write.

## Finding 2: Important: The world can say it is now 0 BCE while refusing that date

Recommendation: fix now

In `app/src/story/eras.ts` lines 87–88, `eraProblem` only checks that `present` is finite. I set a backward era's `present` through `write` to 0, -1 and 1.5. All three were accepted and printed by `describeEra` as current years that `parseEraWhen` rejects. A writer asking to date an event this year would have to contradict the world's own description.

Validate new settings against the same counting rules as dates. Require a positive integer for backward counts and a nonnegative finite value for forward counts. Test the invalid values and the valid boundaries of 1 backward and 0 forward. Keep the storage reader tolerant.

## Finding 3: Useful: The suggested epoch offset still displays year zero

Recommendation: defer

The advice in `app/src/story/eras.ts` lines 12–13 says a forward epoch one year lower gives a calendar without year zero. Using the test fixture's BF at 1200 and FA at 1199, I parsed “1 BF”. Both `writeEraWhen` and `describeEraWhen` returned “0 FA” because `eraAt` prefers the forward era. The numeric span is preserved. Correct the advice to explain this overlap before using it in calendar setup help.
