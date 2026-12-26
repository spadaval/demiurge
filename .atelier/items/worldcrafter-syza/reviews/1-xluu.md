---
schema: atelier.review
schema_version: 3
round: 1
commit: faf40eb988c2836a9a6aa33f92d7ff47cef41f0a
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-syza-r1
model: null
verdict: changes
created_at: 2026-12-26T04:23:00.250Z
---

## Summary

Two edits can silently undo another writer's work. Review the fixes together because both depend on what the story contains when a queued write runs.

- **Complexity: high.** Two layouts share drafts and editing commands across several records, with a new projection of changes at an event.
- **Value: high.** The mission needs writers to edit an event and read its consequences beside the Timeline and on the Fold.
- **Risk of merging: high.** A role save can restore a removed participant and a teller edit can erase another teller.

I compared master...faf40eb988c2 with the brief and design §2, inspected the 4K panel and Fold date form in /tmp/shots-syza, and reran the event editor, Timeline, event changes and gap tests. All 81 passed. I reproduced the first three findings with temporary Bun tests using the submitted editor fixture. I measured the fourth with generated events. The private terms check skipped its scan because the denylist is absent. I did not repeat the full suite, build or screenshot run.

## Finding 1: Important: Saving a role can restore a removed participant

Recommendation: fix now

I focused Sena's role in The flood, typed “takes the tower”, started a removeParticipant edit through services.bible.edit and blurred the role before awaiting the removal. After both writes settled, the saved story contained Sena with the new role. The submitted test waits for removal to reach the page before the field goes away, so it misses this order.

In app/src/app/inspector-edits.tsx around line 369, RecordText checks bible.state before queuing the write. The setParticipant command can create the row again. Check that the participant still exists in the current active story inside the serialized write, and keep the draft available to copy if that check fails. Cover the queued removal as well as the completed removal.

## Finding 2: Important: Removing one teller can erase a second teller added while the menu is open

Recommendation: fix now

I opened the menu on an account told by Sena, added Oren via updateVersion and refreshed the Bible. The row showed both names. Choosing “No longer told by Sena” in the still-open menu saved an empty list. Oren should have stayed.

At app/src/app/event-editor.tsx lines 860–870 and 928–932, both actions replace the whole list using the render's copy of by. Pass the single teller and operation into a plan that reads the current version inside the writer queue, as Scenes does for depicts. Preserve the other tellers and refuse a missing or moved account. Test the open-menu case and an addition queued behind a teller change.

## Finding 3: Useful: Closing a nested event can leave keyboard focus on the document body

Recommendation: defer

With The war collapsed, I opened it in the panel, followed The long day under Inside it and pressed Escape. Focus landed on the body. The selector in app/src/app/planning-timeline.tsx lines 278–284 cannot find a row inside a closed branch. Use the Timeline's existing unfold and focus behavior or return to the visible opener when the target is hidden.

## Finding 4: Useful: Opening one event repeatedly sorts the whole timeline

Recommendation: defer

In a Bun probe with 500 undated events, parentChoices, insideOf and both causeChoices together took 114 ms. eventChanges took another 149 ms for six counts with no value at this event. These are model timings before rendering. Each call to eventsInStoryOrder compares every pair, including once per count via countSeries. Share the ordered list per story, avoid building both cause lists just to check availability and skip unrelated counts before computing their series.
