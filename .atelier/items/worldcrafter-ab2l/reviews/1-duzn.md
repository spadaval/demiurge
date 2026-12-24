---
schema: atelier.review
schema_version: 3
round: 1
commit: 2332236d58f24c9a9c09fa88353d1933972d6665
reviewers:
- thread:delegated-task:command%3Amcp%3A8101d211-2ed5-4d56-acab-03afb09839b0%3Adelegate-task%3A8695a06c-54ab-42e8-a323-09049b168b7e
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-24T00:36:12.746Z
---

## Summary

The feature itself works. One Done when line does not hold: a want that has ended still reaches the model whenever its owner is in the scene. A second is true only of requests without a task. Both need fixing before merge.

- **Complexity:** medium. It adds a new page part with its own state, a new source of text for every request, and a rule for when a want has ended.
- **Value:** high. Going on from the last scene, with its text in the request, is the outcome itself.
- **Risk of merging it:** medium. Wrong context makes worse text without saying so, but no stored writing is at risk and a revert undoes it.

The size fits the value, so there is nothing to shrink or reject.

What I checked:

- I read the whole source diff, and followed the paths it calls in `scene-creation.ts`, `generation.ts`, `generator.ts`, `trash.ts` and `agent/context.ts`.
- `bun run check:fast` (types, Biome and all tests) and `bun run build` pass.
- All seven Chrome checks pass, and `bun run shots` passes with 127 pages at 1440x900 and at 390x844. My first runs of `check:history`, `check:versions` and both sets of shots failed because `/tmp` ran out of quota (`EDQUOT`). They passed with `TMPDIR` on another disk.
- In the built demo at 1440 and 390 pixels wide, I opened the last scene, pressed Suggest, then pressed an idea. Five ideas came, the scene was added in the same chapter and written, and its title wrapped in full.
- With temporary tests, since removed, I tried a double press, Undo during the writing, leaving while the scene was being added, a request built by master's `builder.ts` against this one, and the bible packet for a scene after a want was met. A double press adds one scene, and Undo takes it back.

What I could not check: the prompts with a real model, and any browser but Chrome. The title now relies on `field-sizing: content` with `overflow: hidden`, so a browser without `field-sizing` would cut a long title off.

## Finding 1: Critical: a want that was met still reaches the model when its owner is in the scene

Recommendation: fix now

The Done when line "The model is no longer told that a character wants something they have already met, given up or replaced by that scene" does not hold.

`drivesAt` filters only the World cards in `app/src/context/gather.ts`. The same request also carries the bible packet from `gatherBibleContext`. Its "People in it" section goes through `showQuery`, and the `actor` case in `app/src/story/queries.ts:198` lists every drive the actor has, with its want and no word that it ended.

Reproduced: Lew wants "Learn what happened to his father", satisfied at event `told`, which scene one depicts. Scene two has Lew in it. `drivesAt(story, 1)` returns nothing, but the packet for scene two says:

    ## People in it
    actor:lew
    name: Lew
    ...
    drives: drive:truth ("Learn what happened to his father")

This happens in any scene whose people are filled in, which is the normal case for a planned one. The packet is also claimed before the cards when the budget is tight. The scenes this feature adds have no people yet, so it does not show there. The next step gives them people, and then it will.

The writing request's packet needs the same rule as the cards. The story agent reads the same query and may want the whole list, so the filter probably belongs to the writing packet and not to `showQuery` itself. A test should look at the whole assembled request, because one that looks only at the cards passes today.

## Finding 2: Important: requests with a task changed even where there are no earlier scenes

Recommendation: fix now

The Done when line says "A request with no earlier scenes is byte for byte what it was". That is true of a plain continuation: all 30 captured inputs gave the same request as master's builder. It is not true once the request has a task. `buildContext` now also looks for names in `input.task` (`app/src/context/builder.ts:495`), and puts those cards ahead of the ones named in the text.

Reproduced: I gave the 30 captured inputs the text "The rain fell.", no earlier scenes, and the task "Rewrite this passage: Saltcombe burns." 13 of them differ from master, each with a new Saltcombe card.

This reaches Write & revise, drafting from a beat and Suggest beats, which all send a task through `tryText`. Suggest beats puts the scene's paragraphs in its task, so everyone named there now comes first. On a tight budget those cards can push out the ones nearest the cursor. The Report does not mention any of this.

The new behaviour may well be better, since a passage being revised should bring its people. Either limit it to the opening and ideas tasks, or keep it, correct the claim, say in the Report which features it changes, and add a test that pins what did stay the same.

## Finding 3: Useful: a scene added while the writer clicks elsewhere is never written, and nothing says so

Recommendation: defer

`createScene` treats any click, focus or typing outside the pressed control as leaving, and then returns success without opening the scene. `write` in `app/src/app/what-next.ts` goes on to `generateNext`, which returns silently because the document has no session. The corner still says "Added “Mara lies”."

Reproduced with a `pointerdown` on the page while the scene was being added: the scene is in the manuscript, no request was sent, and no notice explains it. The window is short, and Generate next writes the scene later, so nothing is lost. `write` could check that the document opened and, if not, say that the scene was added but not written.

## Finding 4: Useful: no screenshot shows the end of a scene

Recommendation: defer

The Report gives 127 shots as evidence for this page, but `app/scripts/shots.ts` gained no shot of "What happens next", its ideas or a title that wraps. The script changed only how it finds covered controls. A later change to `.what-next` or `.title-field` could break the layout with every shot passing. The demo model already answers with ideas, so a shot of the last scene after Suggest, and one of the scene it adds, would cover it.
