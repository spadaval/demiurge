# Talk Pages

Status: built (`worldcrafter-lhh3`, 2026-11-23): topics, turns through the story agent runner, and the World inbox. Anchored launch from scenes, passages and records (`worldcrafter-rxvy`, 2026-11-23) is built too; the agent slip is `worldcrafter-w4mr`, hosted on topic sheets by `worldcrafter-ywt3`; edit proposals by block ID are `worldcrafter-yx9v`.

## Idea

Chat is useful, but Demiurge isn't a chatbot. **Every message has a subject.** The document is the artifact. The talk page is where you discuss it. Conversation is always *about* something, and it's kept next to the thing it's about. A discussion starts with a subject, and a message in it can be about something else ([What a message is about](#what-a-message-is-about)).

This replaces the old global chat threads (the old app's `src/lib/state/chat.ts`, now removed), which weren't attached to anything.

## Scopes

| Scope | Surface | Used for |
|---|---|---|
| Document discussion | Subject Talk page | "Is Ardelia too young to lead the Ninefold?", rework this section, research |
| World discussion | Discussions composer | brainstorming before any document exists, cross-cutting questions |
| Passage | Scene Talk page | chosen words in one or several paragraphs |
| Chapter | Chapter Talk page | active scenes in that chapter’s telling order |
| Scratchpad excerpt | Explicit text preview | only the chosen selection or whole page, frozen in the saved topic |

## Structure

- A discussion is stored as a **topic** with a title and status: `open` / `resolved` / `archived`. The Discussions destination combines the first-message composer and all saved lists.
- Each message records its **author**: you, or a model (with model id and an assembled-request reference, so you can inspect exactly what it saw).
- Stored model-raised topics remain accessible alongside writer discussions, with their scope and attribution. The model-raising command exists; an agent tool to invoke it is not built yet.

## Context is automatic and visible

When you're on a document's talk page, the context builder includes:
- that document (`prose` projection)
- its world-fact card and relations
- cards for entities it mentions
- the current topic

Like generation requests, the assembled request can be viewed and edited.

## Output and tool policy

The co-author's edits in a discussion are made at once, and one Undo takes back all a message led to. Scratchpad Process uses the separate staged-review contract and always needs explicit acceptance. Discussion navigation does not grant access to Scratchpad text; only an explicit selection or whole-page choice supplies an excerpt.

## Data model

Discussions are their own store, the `talkRecords` collection (neither content nor annotations): one record per topic (`<topic>/topic`) and one per message (`<topic>/message/000001`). `app/src/talk/records.ts` owns the shapes:

```ts
type TopicScope =
  | { kind: "world" }
  | { kind: "scratchpad"; choice: "selection" | "whole-page"; excerpt: string } // explicit text, topic v2
  | { kind: "chapter"; chapter: string }             // a durable chapter ID, topic v2
  | { kind: "scene"; scene: string }                 // a bible scene ID
  | {
      kind: "passage"; scene: string; documentId: string;
      blockId: string;      // the block it starts in
      quote: string;        // the words; over several blocks, each block's part, joined by a blank line
      occurrence?: number;  // which occurrence of its words in its first block, from 0
      through?: string;     // the block it ends in, when it runs on
    }
  | { kind: "record"; ref: string };                 // `drive:keep-light`

type TalkAuthor =
  | { kind: "human" }
  | {
      kind: "model";
      profile: string;          // the profile's label, signed "Model · <label>"
      model: string;
      session: string | null;   // the agent session the turn ran in
      requestId: string | null; // the agent step record whose answer this is
      trace: string[];          // every step record of the run: its tool calls
    };

type Topic = {
  id: string;
  pending?: {
    messageId: string;         // the newest question, not its text
    first?: string;            // the message the run began with, when more were added since
    run: number;              // reserved agent run position
    request: { systemPrompt: string; model: string | null; sampler: Sampler | null };
    context: { packet: ContextPacket; text: string };
  };
  title: string;
  scope: TopicScope;
  status: "open" | "resolved" | "archived";
  startedBy: TalkAuthor;
  session: string | null;       // the agent session its newest turn ran in
  messages: number;
  answered: number;             // the last agent run whose answer is recorded
  createdAt: number; updatedAt: number; closedAt: number | null;
};

type TalkMessage = {
  id: string; topic: string; index: number;
  author: TalkAuthor;
  about?: TopicScope;           // what the writer's message is about, when not the topic's scope
  body: string;                 // markdown
  calls: { name: string; ok: boolean; summary: string }[];
  createdAt: number;
};
```

Chapter and explicit Scratchpad topics and live sessions are version 2. Existing scopes keep version 1, and step and message records remain version 1 in both conversations. Readers accept both topic/session versions and refuse a chapter or Scratchpad scope marked v1. Scratchpad scopes require a nonempty excerpt and an explicit selection or whole-page choice. A topic's pending packet must name that same excerpt and choice, and so must the runs of a session kept whole; JSON, historical restore and sync reject mismatches, all on the device. World JSON reads v1 through v6. Exports stay v3 for ordinary records, v4 for Scratchpad ownership, v5 for Trash, and require v6 when v2 topic/session logs are present. The Worker checks none of this: it stores the records it is sent without reading them, and each device checks what it pulls. IndexedDB v9 changes no stores: it fences earlier writers. The existing world writer lease prevents a reader from disconnecting an active v8 writer to upgrade; after the writer closes, v9 preserves its records and v8 cannot reopen it. Every syncing device needs the updated app because an earlier client cannot be trusted to interpret v2 scopes.

### What a message is about

A conversation can follow the writer from page to page. A message of the writer's that is about something other than its topic's scope says so in `about`, in the shape of a topic's scope. One without it is about its topic's scope, as every message from before is (`subjectOf`). Commands take it as `about`: `start`, `send`, `add` and `nextTurn` in `talk/talk.ts`. No page offers the choice yet: `worldcrafter-f31n` builds that.

- **Context.** A message is sent with the context of its own subject, under a line that says what it is about and what the conversation as a whole is about. A passage is quoted there too. Earlier messages keep the context they were sent with. The session's scope stays the topic's.
- **A message sent during a turn** brings the context of its subject if nothing said before it in that turn was about that.
- **The Scratchpad.** `about` holds the chosen excerpt, frozen, so every message about the Scratchpad stores and syncs its own copy.
- **Listing.** `topicsOn` in `talk/scope.ts` lists the discussions about a page: those whose topic is about it, and those with a message about it. `createSubjectReader` reads what the messages are about. For a heavy year of 12,000 messages the first read took 200 ms in Chrome on the development machine. After that it reads only the discussions that changed.
- **On another device**, a new session takes up what was said without the earlier contexts. In a discussion about several things, each of the writer's messages then starts with a line such as "(About scene:arrival)".
- **When two devices replied apart**, combining keeps both devices' messages as they are, subjects included ([sync](sync.md)).

**Builds before this go on syncing**, because the subject stands only on the message, where they let a field they don't know through. `pending` can't have it: up to `c84bbb1a` and `e8e2010b`, a build reads the scope in `pending.context.packet` and stops syncing at one it doesn't expect there. So that packet keeps the topic's scope, while its sections and `text` are the message's own. An older build that tries a stopped turn again therefore sends the right page. `scripts/sync-builds-trial.ts` runs both builds on such a discussion. An older build lists the discussion only under its topic's scope. If a turn had a message added about another page and an older build answers it, the model gets the context of the turn's first message only.

`about` can hold a kind of subject that a later build adds. This build then reads the message as one without it, and leaves the record as it is.

A topic's turns run through the story agent runner (`docs/rebuild/story-agent.md`) as one `plan` session per topic, in the agent scope its scope maps to (a passage's model sees its scene, and the passage is quoted in the topic's prompt). A session started on a topic that already has turns (one the model raised) takes them up as its conversation. The full request, tool arguments and results stay in the agent records; a message keeps a reference to them and a one-line summary of each call. A model message is recorded from the run's stored steps, and `answered` says which run it was. **A message sent during a turn** joins it (`Talk.add`): it is stored as a message at once, `pending.messageId` names it, `pending.first` keeps the one the turn began with, and the model sees it with its next results. The one answer that follows is to all of them. If the turn has just ended, the message is sent as the next one.

The question and `pending` recovery record commit together before the run starts. The pending record also snapshots the edited prompt, model override and sampler, so later session configuration cannot retarget a saved turn. Its run saves the durable `messageId`. A retry checks that identity and the reserved run position, starts the missing run with its saved packet and edited context, resumes an interrupted run, or attaches its finished answer. Answer attachment and removal of `pending` commit together. Failures before commit and lost acknowledgements after commit can both be retried without copying the question or attaching a second answer. Identical questions sent after an answer remain independent messages. These are local storage guarantees; a request whose acknowledgement was lost may have reached the provider.

Switching or restoring a World version changes topics but leaves agent sessions as they are (`docs/rebuild/history.md`). A topic brought back to before its session's last question ignores that session's later answers. Its next turn starts a new session from the topic's own messages, with the same prompt, model and sampler, and the old session stays for the version that has its turns.

A session never leaves the device that started it ([sync](sync.md)). When another device replies, or two replied while apart, the next turn starts a new session there from the topic's own messages. It has what was said, but not the tool results. If the old session isn't on the device, it also starts from the profile's own prompt, model and sampler.

No request is sent by load. Loading may reconcile a finished answer locally, including offline without a configured provider. Stop keeps a recoverable unanswered question and offers Try again. A late provider answer after Stop is discarded. An explicit retry continues that same run, including recorded tool results, rather than appending its question again. The app holds Send while a saved turn awaits retry, and keeps newer typing. All Talk instances on one adapter share the per-topic run exclusion and write queue, so a rename and rapid sends from two places cannot overwrite each other. Sync, undo and restoring a version wait in that write queue too (`talkQueue`), so a message that syncs in during a send is not overwritten.

A refused first send leaves the draft intact. A refusal after a question has committed preserves the pending turn. That turn already owns its request edits. Retrying uses those edits and leaves the next message's edits alone.

### Trash

Moving something to Trash, by the co-author or the writer, neither ends nor blocks a conversation (decision 8 of mission `worldcrafter-9t1b`, `talk/turn-context.ts`).

- **The next message says so.** Its context names what went to Trash since the last message, and what came back, at most 30 of each. Each message's packet keeps what was in Trash then (`trash`), so the next can be compared with it.
- **What is read anew never includes Trash**, in the context or through a tool. What was already said and read stays in the conversation.
- **A subject in Trash.** The message still goes, with one line in place of the subject's context that says it is in Trash and that the co-author can restore it. A deleted subject gets a line too.
- **A passage that was rewritten** gets a line saying that its words have changed, so the co-author reads the scene. A new discussion can't be started on words that have changed since they were selected.

A turn that is tried again is sent with the context it was saved with. What went to Trash meanwhile is named with the message after it, and a message that joins a running turn leaves that to the next one too. Moving something to Trash still waits for an answer that is on its way (`app/src/app/trash.ts`).

Answers from builds up to `c84bbb1a` can carry a notice that the turn ended because of a removal. It still shows on those.

A passage whose words have gone still appears at the scene's end in the Notes layer. The next message doesn't send its saved quote as the current text.

## Discussions and compatibility

The sidebar has one Discussions entry at `/talk`. It opens a World-scoped first-message composer and every open conversation grouped by scope, followed by separate Resolved and Archived lists. Model-raised rows retain attribution. The nonzero sidebar count is only open model-raised topics. The existing mixed `worldInbox` projection remains available to non-UI consumers; it no longer supplies the footer count.

Old `/topics`, `/topics/closed` and `/inbox` routes and saved tab keys render that same destination while preserving their original identities. Editing promotes the actual hosting tab. First Send keeps it beside the durable topic; reloading an unsent draft restores that address with an empty composer. Existing subject and individual topic routes, scopes and IDs remain unchanged.

Discussions links directly to Continuity's retained contradictions and shows their independent count, including through old Inbox links. Resolving or archiving a topic cannot settle a contradiction. Open questions means story decisions and candidate answers, separate from conversations. Lists have unique heading IDs and wrapping metadata, and a draft outlasts its page. Discussion references and actions retain 44px targets through 860px and on coarse pointers.

## Starting a topic where you are

A topic is started from the thing it is about (`app/src/app/anchored-talk.tsx`):

- On a scene sheet, Talk opens the scene’s discussion page. Talk about selection quotes the selected words. It records which occurrence the writer chose when words repeat and includes each paragraph’s part when a selection crosses paragraphs.
- On a chapter sheet, Talk opens the chapter’s discussion page. The complete chapter ID is the subject, even when titles repeat or contain URL punctuation. Scope links return to the chapter sheet, and saved subject and topic tabs retain their IDs.
- A record's detail in the World inspector has a "Talk" field: its open topics, each a reference to its sheet, then "Talk about this record". A planned scene's page talks about the scene, so the topic is the same as one started from the scene's prose.

A subject with no saved topics opens a focused composer, except Scratchpad, which requires an explicit text choice. New topic starts another discussion or returns to the current draft. A scene and its selected passage share one subject route. The scene’s Talk action preserves the selected passage, even before typing. A different selection cannot replace an unfinished question or edited request. The writer can send or discard it first. If the scene moves to Trash, the writer can still copy or discard the question. Restoring the scene returns the selection.

The Scratchpad's Discuss selection and Discuss whole page controls reuse `scratchpad-selection.ts` and `ScratchpadInputPreview`, also used by Process. Toolbar blur preserves the exact selection; empty or lost ranges never fall back to the pad. The capture opens an in-memory draft on `/talk?about=scratchpad` with the complete chosen excerpt, configured model and an empty-history notice before Send. The route alone only lists saved topics and links to the pad to choose text. It has no scope from which to read prose. Document IDs, old document links and saved subject tabs cannot supply an excerpt.

A saved Scratchpad topic and its live session carry `{ kind: "scratchpad", choice, excerpt }`. There is no source document identity to follow. The context builder returns only that excerpt with empty automatic source provenance and does not open the document or assemble a World packet. Subsequent questions, retry and reloaded sessions keep it byte for byte, even after pad edits or source removal. New choices create separate topics and fresh sessions, without importing any earlier whole-page history. The current unfinished Scratchpad draft is kept across tabs and cannot be retargeted while it has writing or request edits. Loading only reads. The History accompanying sends disclosure shows the session's saved provider messages, including tool results; the ordinary Context slip still controls prompt and request edits. Generated topic instructions stay out of profile defaults. Process still stages changes for review. Saved requests travel with the world and Stop cannot recall a sent request.

The sheet reads the saved conversation alongside the topic, even on a read-only device with no Agent profile. The first question has empty history. Each reply updates the history independently of opening or closing Context. A frozen excerpt needs no editor flush, so a failed save elsewhere cannot block it. Discussions that assemble context from live writing still require that writing to save first.

The first saved question supplies a compact title and a durable topic link. Only the subject route survives reloading an unsent draft. The writer can rename the saved topic inline during the first reply or later. The committed title reaches the sheet and topic list before the editing state clears. An older read finishing later cannot undo that rename. Resolve and Archive keep the topic open while its title, message or next request needs attention.

The model's context follows from the scope: a scene's or passage's topic gets the scene's packet (the scene, `reader-order --before` it, its events and people, what it touches, its prose), and a record's gets the record, what it touches and the scenes that touch it (`agent/context.ts`). A passage's quote goes in the topic's prompt. An article record also supplies its full linked prose for person and organisation actors, objects and entities. Alias refs read the canonical owner; absent prose says not written yet, missing or invalid documents say why they were not read. Reserved Scratchpad links refuse the request. A chapter supplies its planning fields and only active member scenes in saved telling order, with scene records and full prose or an explicit not-written/missing marker. Unassigned scenes and other chapters do not supply prose. Trash is filtered before assembly.

In the app, preview and fresh send flush current editor writing before assembling the packet. A failed save refuses the request without consuming the question. Unedited preview context refreshes on Send, including later replies; authored context edits are retained. Loading a discussion still sends nothing. Generated topic instructions stay out of profile defaults, while earlier prompts, request edits stay as they are.

Open topics show where they are anchored. On a scene sheet they are Talk notes on the Notes layer (`app/src/layers/talk.ts`): a passage's beside its words, a scene's (and a passage's whose words have gone) after the scene's last line, with "Open" to open the topic. On a record they are the Talk field's list. Discussions lists every topic by scope and status and marks those the model raised.

Not built yet: a tool for the agent to raise a topic itself (`Talk.raise` is the command it would call), proposals in a turn ("Record as fact"), and rendering a turn's Markdown beyond paragraphs.

## Why this fits the philosophy

- Writing stays the main surface. Chat sits beside it, scoped to one thing.
- The AI is a participant whose contributions are attributed and reviewable, the same way other people's are on Wikipedia, and like Patchwork's bots.
- Every action available in a topic (propose edit, add fact) is a typed command that an external agent can call as well.
