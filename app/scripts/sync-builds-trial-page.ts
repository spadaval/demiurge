/** The part of `sync-builds-trial.ts` that runs in the page. */
import { okAsync } from "neverthrow";
import { createProposalService } from "../src/agent/proposals";
import type { ScratchpadScope } from "../src/agent/scope";
import type { Completion, ToolCall } from "../src/llm/types";
import { canonicalJson } from "../src/storage/canonical";
import {
  beatsAnnotationId,
  PASSAGE_BEATS_KIND,
} from "../src/story/beats-migration";
import type { StoryCommand } from "../src/story/commands";
import { executeStoryCommands } from "../src/story/store";
import { loadTopic, type TopicScope } from "../src/talk/records";
import { createTalk, describeTalkError } from "../src/talk/talk";
import { seed, withStorage } from "./trial-world";

/** What messages are about, by the name the script gives it. */
const subjects = (excerpt: string) => ({
  chapter: {
    kind: "chapter",
    chapter: "demiurge:legacy-chapter:arrival",
  } satisfies TopicScope,
  scratchpad: {
    kind: "scratchpad",
    choice: "selection",
    excerpt,
  } satisfies ScratchpadScope,
});

type Message = {
  topic: string;
  text: string;
  about?: "chapter" | "scratchpad";
  excerpt?: string;
};

/**
 * Sends a message, as the app does, in a discussion about the world. No page
 * can choose what a message is about yet. Says how the turn ended.
 */
const say = (url: string, { topic, text, about, excerpt = "" }: Message) =>
  withStorage(async (storage) => {
    const talk = createTalk({
      storage,
      model: () => ({
        label: "Trial models",
        binding: {
          stream: true,
          profile: {
            name: "trial",
            kind: "generic",
            baseUrl: url,
            model: "fake",
            sampler: {},
          },
        },
      }),
    });
    const run = about ? { about: subjects(excerpt)[about] } : {};
    const begun = (await loadTopic(storage, topic)).isOk();
    const turn = await (begun
      ? talk.send(topic, text, run)
      : talk.start(
          { id: topic, title: text, scope: { kind: "world" }, message: text },
          run,
        ));
    return turn.match(
      ({ status }) => status as string,
      (error) => describeTalkError(error),
    );
  });

/** What each message of a discussion says it is about, as it is stored. */
const abouts = (topic: string) =>
  withStorage(async (storage) =>
    (await loadTopic(storage, topic))
      ._unsafeUnwrap()
      .messages.map(({ about }) => about?.kind ?? null),
  );

/** Runs a batch of story commands, as the app does. Says why not, or null. */
const run = (commands: readonly StoryCommand[]) =>
  withStorage(async (storage) =>
    (await executeStoryCommands(storage, commands)).match(
      () => null,
      (error) => JSON.stringify(error),
    ),
  );

/**
 * Leaves a Scratchpad review waiting, as Process does, with a model that asks
 * for these calls and is then done. Says what state it is in.
 */
const stage = (id: string, calls: readonly { name: string; args: object }[]) =>
  withStorage(async (storage) => {
    const answer = (toolCalls: ToolCall[]): Completion => ({
      text: toolCalls.length > 0 ? "" : "Done.",
      toolCalls,
      logprobs: null,
      model: null,
      finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
    });
    const answers = [
      calls.map(
        ({ name, args }, index): ToolCall => ({
          id: `call-${index}`,
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        }),
      ),
    ];
    const staged = await createProposalService({
      storage,
      binding: {
        profile: {
          name: "trial",
          kind: "generic",
          baseUrl: "https://example.invalid",
          model: "fake",
          sampler: {},
        },
      },
      complete: () => okAsync(answer(answers.shift() ?? [])),
    }).stage({
      id,
      source: { kind: "scratchpad", text: "Who put out the lamp?" },
    });
    return staged.match(
      ({ state, reason }) => (reason ? `${state}: ${reason}` : state),
      (error) => JSON.stringify(error),
    );
  });

/** Gives a scene a beat as builds wrote it before beats were records. */
const oldBeat = (scene: string, id: string) =>
  withStorage(async (storage) => {
    const documentId = `doc-${scene}`;
    const document = (await storage.documents.load(documentId))._unsafeUnwrap();
    const [first] = document.content as readonly { id?: unknown }[];
    const text = { summary: "", purpose: "", learns: "", holdsBack: "" };
    const beat = { id, name: "A knock", ...text, createdAt: 1, updatedAt: 1 };
    const anchors = { [String(first?.id)]: id };
    (
      await storage.annotations.save({
        id: beatsAnnotationId(documentId),
        documentId,
        kind: PASSAGE_BEATS_KIND,
        data: { version: 1, beats: [beat], anchors },
        updatedAt: 1000,
      })
    )._unsafeUnwrap();
    return true;
  });

/**
 * Every story record and document here as stored, and which paragraph has
 * which beat, in one order, as text.
 */
const stored = () =>
  withStorage(async (storage) => {
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id < b.id ? -1 : 1;
    const records = (await storage.storyRecords.list())._unsafeUnwrap();
    const documents = (await storage.documents.list())._unsafeUnwrap();
    const anchors = (
      await storage.annotations.load(beatsAnnotationId("doc-arrival"))
    )._unsafeUnwrap();
    return canonicalJson([
      [...records].sort(byId),
      [...documents].sort(byId),
      anchors.data,
    ]);
  });

Object.assign(globalThis, {
  trial: { seed, oldBeat, say, abouts, run, stage, stored },
});
