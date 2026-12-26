/** The part of `sync-builds-trial.ts` that runs in the page. */
import type { ScratchpadScope } from "../src/agent/scope";
import { canonicalJson } from "../src/storage/canonical";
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

/** Every story record and document here as stored, in one order, as text. */
const stored = () =>
  withStorage(async (storage) => {
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id < b.id ? -1 : 1;
    const records = (await storage.storyRecords.list())._unsafeUnwrap();
    const documents = (await storage.documents.list())._unsafeUnwrap();
    return canonicalJson([[...records].sort(byId), [...documents].sort(byId)]);
  });

Object.assign(globalThis, { trial: { seed, say, abouts, run, stored } });
