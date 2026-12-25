# Talk Pages

A conversation with the co-author is about something in the world, and it is held in a sidebar beside every page. This file says what a conversation is, what is stored and what the model reads. How the sidebar looks and behaves is in `DESIGN.md` ("The co-author"). The name is from when each subject had a discussion page of its own; those pages went with the sidebar (`worldcrafter-f31n`, 2026-12-25). The interface says conversation, and the code says topic.

Status: built (`worldcrafter-lhh3`, 2026-11-23): topics, turns through the story agent runner, and the World inbox. Anchored launch from scenes, passages and records (`worldcrafter-rxvy`, 2026-11-23) is built too; the agent slip is `worldcrafter-w4mr`, hosted on topic sheets by `worldcrafter-ywt3`; edit proposals by block ID are `worldcrafter-yx9v`.

## Idea

Chat is useful, but Demiurge isn't a chatbot. **Every message has a subject.** The document is the artifact, and the conversation about it stands beside it. A discussion starts with a subject, and a message in it can be about something else ([What a message is about](#what-a-message-is-about)).

This replaces the old global chat threads (the old app's `src/lib/state/chat.ts`, now removed), which weren't attached to anything.

## Scopes

| Scope | Started from | Used for |
|---|---|---|
| World | The co-author's message box, following | Every conversation that follows the writer, and questions about the whole world |
| Scene or record | Discuss on its page or in its row's menu, or the pin | "Is Ardelia too young to lead the Ninefold?", rework this section, research |
| Passage | Discuss on selected words | Chosen words in one or several paragraphs |
| Chapter | Discuss on its page or in its row's menu, or the pin | The active scenes in that chapter's telling order |
| Scratchpad excerpt | Discuss selection and Discuss whole page there, or the pin | Only the chosen text, frozen in the saved topic |

## Structure

- A discussion is stored as a **topic** with a title and status: `open` / `resolved` / `archived`. The co-author's list has them all: those about the open page, then the rest, then the closed.
- Each message records its **author**: you, or a model (with model id and an assembled-request reference, so you can inspect exactly what it saw).
- Topics a model raised are listed with the writer's, with a dot and the model's name. While any is open, the button that opens the co-author has the same dot, and a screen reader hears how many. The model-raising command exists; an agent tool to invoke it is not built yet.

## Context is automatic and visible

A message about a document is sent with:
- that document (`prose` projection)
- its world-fact card and relations
- cards for entities it mentions
- the current topic

Like generation requests, the assembled request can be viewed and edited.

## Output and tool policy

The co-author's edits in a discussion are made at once, and one Undo takes back all a message led to. Scratchpad Process uses the separate staged-review contract and always needs explicit acceptance. The Scratchpad's text goes only with a message whose box named the Scratchpad when it was sent, or in a conversation started on words chosen there.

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

A conversation can follow the writer from page to page. A message of the writer's that is about something other than its topic's scope says so in `about`, in the shape of a topic's scope. One without it is about its topic's scope, as every message from before is (`subjectOf`). Commands take it as `about`: `start`, `send`, `add` and `nextTurn` in `talk/talk.ts`. The choice is made in the co-author's message box ([Following and pinned](#following-and-pinned)).

- **Context.** A message is sent with the context of its own subject, under a line that says what it is about and what the conversation as a whole is about. A passage is quoted there too. Earlier messages keep the context they were sent with. The session's scope stays the topic's.
- **A message sent during a turn** brings the context of its subject if nothing said before it in that turn was about that.
- **The Scratchpad.** `about` holds the excerpt, frozen, so every message about the Scratchpad stores and syncs its own copy.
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

## Following and pinned

The message box names what the next message is about (`app/src/app/co-author.ts`). A new conversation follows the writer, and Discuss opens one that is pinned.

- **Following.** The topic's scope is the world, and each message carries `about`: the page that was open. A page that is none of the world's things, such as Home, a folder or Trash, means the world, and so does a page the writer took off.
- **Pinned.** The topic's scope is its subject, so its messages carry no `about`. Pinning a conversation that has begun leaves the topic's scope, and its messages say what they are about. × takes the subject off: a new conversation is then about the world, and one that has begun follows from the next page on.
- **The subject is settled once, when the writer presses Send** (`settle`). The page is read then, and so is the Scratchpad's text, which is held nowhere before that. If the writer edited what is sent, the message stays about the page they edited it for.
- **The Scratchpad.** Following the writer onto it names it like any page, and leaving it again takes it out. An empty one has nothing to send, so the message is about the world.
- **Where it is kept.** Whether a conversation follows or is pinned, which one is shown and whether the sidebar is open are kept in this browser (`worldcrafter:<world>:co-author`). None of it is in the world, a backup or sync.
- **Typing in the page.** The page is saved before it is read. A message is refused only when that save fails, and what was typed stays in the box.

## Old addresses and tabs

`/talk`, `/talk?about=…`, `/topic/<id>`, `/topics`, `/topics/closed` and `/inbox` open the co-author over the page that was last open: the conversation, a new one pinned to the subject, or the list. A saved tab of one does the same and closes. No discussion page is left.

Resolving or archiving a topic does not settle a contradiction, which has its own list and count under World. Open questions holds story decisions and candidate answers, separate from conversations.

## Starting a topic where you are

Discuss is in the head of every page it applies to, in its row's menu, in a record's own menu and on selected text (`app/src/app/anchored-talk.tsx`). It opens the co-author with a new conversation pinned to that, and what was typed in an unsent one is kept.

- **Selected words** are quoted. The topic records which occurrence the writer chose when words repeat, and each paragraph's part when the selection crosses paragraphs.
- **A chapter** is known by its ID, also when titles repeat.
- **A passage whose scene is gone** keeps its quote and refuses to send.
- **The Scratchpad's** Discuss selection and Discuss whole page use the same selection as Process (`scratchpad-selection.ts`). Empty or lost selections never fall back to the whole page.

A saved Scratchpad topic and its live session carry `{ kind: "scratchpad", choice, excerpt }`. There is no source document identity to follow. The context builder returns only that excerpt with empty automatic source provenance and does not open the document or assemble a World packet. Later messages about it, retries and reloaded sessions keep it byte for byte, even after the pad is edited.

The first message gives the topic a short title, ending with a whole sentence when one fits. The writer can rename it while the first reply is on its way or later. An older read finishing later cannot undo that rename. Resolve and Archive keep the topic open while its title, message or next request needs attention. What is typed and not sent stays in memory, as edits to what is sent do, and leaving the world warns before it is lost. `unfinishedTalk` (`app/src/app/talk.ts`) says which conversations have any. The guard on leaving and the list's Unfinished group both ask it, so whatever blocks leaving can be found there, also in a conversation that another device closed.

The model's context follows from the scope: a scene's or passage's topic gets the scene's packet (the scene, `reader-order --before` it, its events and people, what it touches, its prose), and a record's gets the record, what it touches and the scenes that touch it (`agent/context.ts`). A passage's quote goes in the topic's prompt. An article record also supplies its full linked prose for person and organisation actors, objects and entities. Alias refs read the canonical owner; absent prose says not written yet, missing or invalid documents say why they were not read. Reserved Scratchpad links refuse the request. A chapter supplies its planning fields and only active member scenes in saved telling order, with scene records and full prose or an explicit not-written/missing marker. Unassigned scenes and other chapters do not supply prose. Trash is filtered before assembly.

What is sent can be read and changed before it goes. If the writer hasn't changed it, it is put together again on Send; what they changed is kept. Loading a discussion sends nothing. Generated topic instructions stay out of profile defaults, while earlier prompts, request edits stay as they are.

Open topics show where they are anchored. On a scene sheet they are notes headed Conversation on the Notes layer (`app/src/layers/talk.ts`): a passage's beside its words, a scene's (and a passage's whose words have gone) after the scene's last line, with "Open" to open the topic. A page's Discuss carries the number of open ones about it. The co-author lists every topic.

Not built yet: a tool for the agent to raise a topic itself (`Talk.raise` is the command it would call), proposals in a turn ("Record as fact").

## Why this fits the philosophy

- Writing stays the main surface. The co-author stands beside it, and each message is about one thing.
- The AI is a participant whose contributions are attributed and reviewable, the same way other people's are on Wikipedia, and like Patchwork's bots.
- Every action available in a topic (propose edit, add fact) is a typed command that an external agent can call as well.
