---
schema: atelier.review
schema_version: 3
round: 2
commit: b20729a0986d990a271cc27fa2fe5d591badbd99
reviewers:
- thread:delegated-task:command%3Amcp%3Ac2542955-2a0f-47da-a2d0-232baaefbb47%3Adelegate-task%3Afd225ad1-724b-4e22-a3e0-3a6eb9a1ed10
model: claude-opus-5-6
verdict: approve
created_at: 2026-12-25T01:02:25.739Z
---

## Summary

All three findings of round 1 are fixed, and nothing found since should hold the merge. One gap is left for later: text written from Write can still be regenerated for the old plan, once the writer has said it fits a changed beat.

**What I checked, at b20729a0**

- I read the source, test and document changes, with the drafting, matching, writing and generator code they rest on.
- `bun run check` passes (5,733 tests), and so do `bun run build`, `check:regenerate` and `check:undo`.
- The shots `scene`, `scene-ai-caret`, `beat`, `beat-again`, `beat-long`, `beat-matched` and `beat-told` pass at 3840x2160, at 768x852 with `--touch`, and at 1440x900. I looked at `beat-again` and `beat-long`.
- In a copy of the app I took the fix for finding 3 out. `beat-long` then failed with "beats run into each other", so the new check does catch that bug.
- I ran temporary tests, not committed, on the app's own test page. Regenerate pressed while the text is being changed to match a new sentence ends with the new draft, whichever answer comes first. A Regenerate that fails leaves the text and its warning. A note is kept when a scene has a single beat and nothing else.

**Done when**

The lines hold, except for the case in finding 4 under the second line.

The models were stubs, so I did not judge what a real model writes for the new request.

## Finding 1: Critical: Regenerate drops the instruction behind Write's text, though the beat has not changed
Recommendation: fix now
Was: 1-mj5g.1
Response: fixed in 770d0867617df8c37c7a07282c4eccf2514354be
Now: fixed

The stored request is replaced only when it names this beat in other words, or the text is known not to fit. The new tests cover Write's direction on an unchanged beat, the same text after a change, and text that was changed to match.

## Finding 2: Important: Regenerate says "The text was changed to match" after any earlier match in the scene
Recommendation: fix now
Was: 1-mj5g.2
Response: fixed in 54eddcbb3973425d1e12c857816985a722013d11
Now: fixed

The caller now says whether the text was matched, and Regenerate says it was not. Both cases of round 1 have a test.

## Finding 3: Important: Beats with only their menu are measured 28px too short, so the next beat can print over them
Recommendation: fix now
Was: 1-mj5g.3
Response: fixed in aafd6bb5708125cd823fd0ef8481af294053f7ec
Now: fixed

A card with only its menu has nothing subtracted, and `beat-long` fails without that.

## Finding 4: Useful: Write's text is regenerated for the old plan after "It's fine"
Recommendation: defer

A request from Write does not name its beat with the words `asksForAnother` looks for (`app/src/app/beat-drafting.ts:87`), so only a known misfit makes Regenerate ask anew. "It's fine" records that the text fits the beat as it is now, which removes that sign.

Reproduced: rewrite all the text of "It ends" from Write with "Make it rhyme", change the beat to "It ends at dawn" with the match failing, press "It's fine", then Regenerate. The old Write request goes out again without the new sentence. `regenerateText` then records the result as written for "It ends at dawn", so no warning shows. From the code, the same should follow when the beat was updated from its text, or when the model found that the text still fits.

It needs Write's text to be all of a beat's text, and a later change to that beat. The old text is one press of ‹ away, and "Ask for another draft…" writes for the current plan, so it need not hold the merge. Recording what the beat said when Write's text went in would settle it.
