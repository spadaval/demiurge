---
schema: atelier.item
schema_version: 3
id: worldcrafter-khao
title: Replace the catch-all fact with records named for the job each does
status: done
mission: null
labels:
- needs-human
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T04:37:32.715Z
---

## Goal

Nobody, writer or model, can say what belongs in a `Fact`, so Process turns Scratchpad ideas into a pile of loose sentences. Sumeet, 2026-12-23: "I honestly would have no fucking idea what should count as a 'fact', and I have negative confidence that any LLM could use the system well", and "`fact` feels like a _really_ stupid format for modelling...anything really."

`Fact` (`app/src/story/story.ts`) is `{ id, text, about }`. It is defined by exclusion: whatever is not an actor, event, drive, count, membership or knowledge. What the code and the rounds show:

- The only guidance a model gets is that a fact "can sit with nothing linked to it" and that a number the plot runs on is a count (`app/src/agent/prompt.ts`). The CLI calls facts "plain statements about the world". Nothing says what a fact is for.
- The round readings (`docs/rounds/round-*/reading.md`) show facts holding world rules, secrets and recognitions, places, quantities, kinship, lines of dialogue and continuity trivia. Round 1's writer complained that trivia weighed the same as world rules.
- Each time a round showed a fact could not carry something, a new type was added beside it: `Count`, `Membership`, `Knowledge` with `since` and `until`, `WorldEntity`. The fact stayed a leftover bin.
- A fact about two people shows on both articles only if `about` names both, and nothing asks for that. The demo's "Kesh sold the secret of the seal to the king's man" names only Kesh. Even when both are named, the record does not say who is what to whom.
- A fact never changes, so where someone is, who holds an object and whether someone is alive cannot be checked or shown "at this point". Round 4's one continuity error was an object's state on a retold night.

Better guidance would not fix a type that has no definition. The proposal is to sort what facts hold by the job each does, and give each job a home whose name says what goes in it:

1. **Something the telling tracks**: a truth a scene reveals, withholds or plants, or that a character knows or believes. The one job that needs a record of its own, because other records point at it. It needs a narrower name than "fact".
2. **Lore about one thing**: goes in that article's prose or notes. Process proposes an addition to an article, not a fact.
3. **A tie between two people**: one record naming both sides and each one's role, with `since` and `until`, as `Membership` has.
4. **Trivia**: not recorded.

The sort is untested. The round bibles were not kept, so roughly 200 facts from five rounds cannot be re-sorted. The `?demo` world and the `lighthouse` fixture hold three facts between them, too few to test on. This item tests the sort on real output first, gets Sumeet's decision, and plans the build. It writes no schema code.

## Ready for review

- [ ] Process has been run on Sumeet's real Scratchpad ideas (his world file export, or the reviews he saved), and every fact it proposed is sorted into the four jobs or marked as fitting none. The table is in `docs/rebuild/` with each fact's text, its job and one line of why.
- [ ] The write-up says what share fell in each job, lists every fact that fit none, and says for each of those whether it shows a fifth job or a record that already exists (`Count`, `Membership`, `Knowledge`, an event, an article).
- [ ] The write-up answers these, each with the facts that argue for it: what job 1's record is called; whether job 3 covers ties to groups and places or only between people; whether state that changes (location, possession, alive or dead) needs a home now or can wait; what happens to existing `Fact` records and to the scene links and knowledge that point at them.
- [ ] Sumeet's decision is recorded here: build the sort as proposed, build a changed version, or keep `Fact` and stop.
- [ ] If he says build, the build is filed as items with their order: the schema and its migration, what Process and the story agent are offered and told, the Infobox, and bookkeeping's `propose_fact`. `docs/rebuild/story-model.md` says what a fact was replaced by and why.

## Scope

- In: the test, the write-up, Sumeet's decision and the follow-up items.
- Out: any change to `app/src/story/` or to what Process offers. `worldcrafter-5y4f` (building) and `worldcrafter-ipub` (queued behind it) both change Process, so the build items must be ordered after them or agreed with their owners.
- Out: bringing back typed fields and relations for each kind of entry, as the legacy `app/src/world/facts.ts` had. Decision `worldcrafter-2y4g` cut those, and two blind comparisons preferred plain notes to the typed model (decision `worldcrafter-03rp`). The aim is fewer and clearer record types, not more.
- Needs Sumeet: his Scratchpad text or world file for the first line, and the decision. The sorting itself is bulk work an agent can do and a second agent can check.

## Report

Resolved empirically by mission worldcrafter-4jvf. On 2026-12-25 Sumeet decided to keep the rich structured world graph (95% Iceberg Thesis) with single-home records rather than flattening into prose: Relationship (directional kind/inverseKind), EntityState (tagged /baseline vs /event/<id> keys for heldBy/location/status), Etude + EtudeLink, Count.about, and narrowed Fact reserved for discrete plot-tracked secrets/truths/rules (keeping Membership stored and unified in UI/write). All 12 items of worldcrafter-4jvf merged through f239861a (including docs/rebuild/story-model.md and docs/rebuild/coauthor-eval.md with N=5 assembled evals at 13,561 chars and before/after continuity audit). Note: the first checklist line asking for a published table of Sumeet's audited Scratchpad/world facts is intentionally not met as written because those facts come from Sumeet's private synced world and this repository (spadaval/demiurge) is public.
