# World rules

A rule is a law of one world, written as a TypeScript function that lists where the story breaks it: nobody is in two places at once, magic always costs something, the siege can't start before the bridge falls. The writer or the co-author writes it (`StoryRule`, record `rule/<id>`), and only this world has it. The checks that every world gets are `storyContradictions`, which rules leave as they were: it answers at once, and its callers never wait for a rule.

## What a rule is given and gives

`(world: RuleWorld) => RuleFinding[]`, one function and nothing before it. It is synchronous. `RuleWorld` is in `app/src/story/rule-world.ts`, and `app/src/story/rule-help.ts` tells the co-author the same in words.

- **`world` is a copy.** `ruleWorldSnapshot` works out what holds at every event and scene on the page, because the time engine isn't in the worker, and sends it as JSON. In the worker `ruleWorldOf` only looks things up. It is given as the text of that function, so the function may use nothing from outside itself.
- **Doubts stay doubts.** A value is `holds`, `absent` or `uncertain`, with the candidates and the reasons, as in the rest of the app. A test compares every state with what `worldStateAt` and `sceneWorldContext` say.
- **Beats count.** `world.story` is the active story with what each scene's beats link among the scene's own links. It has no Trash and no rules.
- **The snapshot names each value once.** The states at 500 events are mostly the same few. Written out, a book of 200 scenes came to 19.8 MB. With each value kept once, it is 1.3 MB. It is worked out in slices of about 10 ms, so the page goes on answering.

A finding is `{ message, refs }`. A rule can return at most 500, and anything else than a list of findings is an error of the rule.

## What keeps a rule in

Its code can come from the model, from another device or from a file somebody sent. So it runs only in the sandbox that the co-author's scripts have ([Scripts](story-agent.md#scripts)), with nothing to call.

- `app/src/story/rules.ts` runs no code and reads none. It takes a `RuleSandbox`, and has none of its own. `app/src/agent/rule-sandbox.ts` is the browser's.
- Outside a browser there is none, so rules aren't run there. The CLI's `contradictions` and a co-author without a sandbox name the rules that are on as "not executed outside browser sandbox". `script-in-place.ts` keeps nothing in, and is for tests on rules they wrote themselves. The co-author's `rules` is apart from its `scripts` for that reason.
- A rule can take hold of the port its worker answers through, and send what it likes. That gains it nothing: whatever arrives is read as data, and only plain text and refs are kept of it. The first message that isn't an answer ends the run, since one that never stops sending would keep the page busy.
- What it returns is never run, shown as HTML or stored.
- A rule's code has at most 50,000 characters, also in a file or a record from another device, which no command went over. What the types' worker sends back is held to the same length, or it isn't run.
- `sourceMappingURL` and `sourceURL` comments are unmarked before the code runs, since the browser's tools would fetch the first.

`bun run check:script` tries each of these in Chrome.

## A rule that fails

A failure is about the rule and not the story: `RuleRunError` names the rule, the kind and, where it is known, the line. A rule with an error has no findings, and must never be shown as passing.

| Kind | When |
|---|---|
| `syntax` | The code can't be read, or isn't one function. |
| `runtime` | It threw. |
| `timeout` | Reading and running it took longer than 2 seconds. |
| `invalid_return` | It returned something else than findings. |
| `not_run` | It never started: the run's 5 seconds were used up, there was nowhere to run it, or what strips the types couldn't be loaded. |

Four rules run at a time, so one that never ends doesn't hold up the others.

## Keeping the last run

`WorldRulesService` holds the last run in memory, by a digest of the story and of the rules that are on. The same story isn't run twice, and nothing about a run is stored. `run` is for the world as it is. `test` runs given rules, on or off, and leaves the last run alone: it is for trying one rule, and for a story that may never be saved.

One run is under way at a time. A `run` of another story, or of other rules, stops it: its workers end, and whoever asked for it is told that each of its rules is `not_run`, which nobody may take for a pass. A story that is back at the last run's stops it too, and has its answer already.

## When rules run

`app/src/app/rule-checks.ts` decides, over the service. They run:

- as World rules or Continuity opens, unless the last run was of the same story and rules;
- one second after the story or a rule was last saved, while one of those pages is open. Several saves in a row are one run, and the timer goes with the page;
- when the writer presses Run (that rule alone, on or off) or Run again (all that are on), or the co-author checks the world.

They never run on a key, because what is typed isn't stored before its field is left, and never by themselves with neither page open.

What each rule was found to do is kept there with the code it ran as. The pages and the sidebar's count take a result only while the rule is written the same, so a rule that was changed isn't shown as passing. `bun run check:rules` times typing in a rule while the rules run on a book of 200 scenes.

## Types

`sucrase` takes the types out (`app/src/story/rule-types.ts`). It is in a worker of its own (46 kB compressed), started when a rule is run and never before. That worker is there because code can be written to take hours to read: 40 nested `<T>(a = ` do. In a worker, reading ends with the rule's 2 seconds. It is no sandbox, and needs none, since reading code runs none of it. Nothing checks the types: a wrong name shows as a `runtime` error or as a rule that finds nothing.

## Starting from one

`app/src/story/rule-templates.ts` has three: one place at a time, an object is where its holder is, and a fixed event has what it needs. The last reads what an event needs from its tags, as `needs:bridge-falls`. Adding one makes an ordinary rule. They say something only where the story is certain.

## Known limits

- What the rules found isn't stored, so after a reload the sidebar counts it once World rules or Continuity was opened.
- A check the co-author makes of an older story can be stopped by the page's run of a newer one. It is told so.
- A rule can still use a processor for its 2 seconds, and memory with it.
- An ID written in a rule's code is only text. It isn't changed when that record is folded into another, and nothing says so but the rule finding less.
