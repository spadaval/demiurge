---
schema: atelier.review
schema_version: 3
round: 2
commit: ec086ec276a19f23c5eca35ec8559226141ef6e4
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-syza-r2
model: null
verdict: conditional
created_at: 2026-12-26T04:34:02.491Z
---

## Summary

Both round 1 blockers are fixed. Two related cases still need the changes below before merge. Both fixes can use the existing edit path.

I read the diff from master to ec086ec2 against the brief and design §2, traced b0bada50 through Bible.edit, runMutation, executeStoryPlan and withRemovals, and checked the existing Fold date screenshot. All 237 tests in nine focused suites passed, including the editor, Timeline, inspector, Bible, store, tools, trash, event changes and gaps. I reproduced the two new findings with temporary Bun tests using the editor fixture.

The full check was waiting behind other jobs on the machine, so I cancelled my queued run. I did not repeat the build or screenshot run. The private terms command skipped its scan because the denylist is absent.

## Finding 1: Important: Saving a role can restore a removed participant

Recommendation: fix now
Was: 1-xluu.1
Response: fixed in b0bada5056446f6d7c2731668ece5be6f723c221
Now: fixed

The removal and the planned save now reach the writer queue in order. The plan checks the participant in the active story. The tests cover both a queued and a completed removal and keep the refused draft available.

## Finding 2: Important: Removing one teller can erase a second teller added while the menu is open

Recommendation: fix now
Was: 1-xluu.2
Response: fixed in b0bada5056446f6d7c2731668ece5be6f723c221
Now: fixed

The teller plan checks which event owns the account and edits the current list. The open-menu removal, queued addition and moved or missing account cases pass.

## Finding 3: Important: A draft or removal from the old event can overwrite or delete a moved account

Recommendation: fix now

I typed “Water spilled.” into an account of The flood and left the field focused. Another updateVersion moved it to The war and set its text to “Soldiers arrived.” When the row disappeared, RecordText saved on unmount. The war now said “Water spilled.” and the editor reported a save to The flood. In a second test I queued the move immediately before clicking Remove account in the open menu. The saved story had no account left.

In app/src/app/event-editor.tsx around lines 916 and 930, share the teller plan's check for a current account belonging to this event with the text save and removeVersion. Refuse both on a missing or moved account. Keep the refused text available to copy under the original event. Cover unmount after the move and removal queued behind the move, asserting that the new event keeps its account and text.

## Finding 4: Important: The date confirmation can report a year the editor did not save

Recommendation: fix now

I repeated the new precision test in app/src/app/event-editor.app.test.tsx and inspected the last edit. Changing only precision to spring while a move from 312 AT to 400 AT was queued saved spring in 400 AT. The message said “The flood” is now dated 312 AT.

In app/src/app/timeline-when.tsx around line 199 the success message uses the date read before the plan ran. Use a confirmation that does not quote the pre-queue date, such as “Saved the date of ‘The flood’.” Extend the precision test to check the confirmation as well as the saved position.
