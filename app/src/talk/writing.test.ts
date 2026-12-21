import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync } from "neverthrow";
import { buildContextPacket, packetText } from "../agent/context";
import { loadSessionLog, readSession, sessionRecordId } from "../agent/records";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import { exportWorld, importWorld } from "../storage/world-file";
import documents from "../story/fixtures/lighthouse.documents.json";
import { SCRATCHPAD_ID } from "../story/scratchpad-id";
import { loadStory, saveStory } from "../story/store";
import { parseStory } from "../story/story";
import { loadTopic, type TopicScope } from "./records";
import {
  agentScope,
  discussionSubject,
  parseTarget,
  targetScope,
  topicsOn,
} from "./scope";
import {
  createTalk,
  profilePrompt,
  type TalkModel,
  topicSessionId,
} from "./talk";

const fixture = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const chapterId = "legacy:chapter/west/α %#?+";
const scope: TopicScope = { kind: "chapter", chapter: chapterId };
const model: TalkModel = {
  label: "Simulated",
  binding: {
    profile: {
      name: "test",
      kind: "generic",
      model: "test",
      baseUrl: "https://example.invalid",
      sampler: {},
    },
  },
};
const content = (text: string) => [
  { type: "p", id: "p", children: [{ text }] },
];

async function setup(adapter: string) {
  const storage =
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            name: crypto.randomUUID(),
            factory: new IDBFactory(),
          })
        )._unsafeUnwrap();
  const story = structuredClone(fixture);
  story.chapters = [chapterId, "same-name"].map((id) => ({
    id,
    title: "Repeated chapter",
    synopsis: "A plan",
    notes: "",
    order: 0,
  }));
  story.scenes = story.scenes.map(
    ({ bookId: _book, chapterId: _chapter, ...scene }) => ({
      ...scene,
      ...(["arrival", "quiet", "storm-night"].includes(scene.id)
        ? { chapterId }
        : {}),
    }),
  );
  const first = story.scenes[0];
  if (!first) throw Error("missing first scene");
  const { documentId: _, ...planned } = first;
  story.scenes.splice(1, 0, {
    ...planned,
    id: "quiet",
    title: "Quiet",
    chapterId,
  });
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  (
    await storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    )
  )._unsafeUnwrap();
  (
    await storage.documents.save({
      id: SCRATCHPAD_ID,
      purpose: "world-scratchpad",
      title: "Private",
      content: content("PRIVATE PAD TEXT"),
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const requests: string[] = [];
  const talk = createTalk({
    storage,
    model: () => model,
    complete: (_, request) => {
      requests.push(JSON.stringify(request.body.messages));
      return okAsync({
        text: "Answer",
        finishReason: "stop",
        toolCalls: [],
        logprobs: null,
        model: null,
      });
    },
  });
  return { storage, talk, requests };
}

for (const adapter of ["memory", "indexeddb"])
  describe(`${adapter} discussions of writing`, () => {
    test("a linked blank scene and a planned scene both show that prose is unwritten", async () => {
      const { storage } = await setup(adapter);
      const story = (await loadStory(storage))._unsafeUnwrap();
      const id = story.scenes.find((s) => s.id === "arrival")?.documentId;
      if (!id) throw Error("missing arrival prose");
      for (const text of ["", "   "]) {
        (
          await storage.documents.save({
            id,
            title: "Arrival",
            content: content(text),
            updatedAt: 3,
          })
        )._unsafeUnwrap();
        const packet = (
          await buildContextPacket(storage, agentScope(scope))
        )._unsafeUnwrap();
        for (const scene of ["arrival", "quiet"])
          expect(
            packet.sections.find((s) => s.title === `Prose of scene:${scene}`)
              ?.lines,
          ).toEqual(["(not written yet)"]);
      }
    });

    test("chapter requests keep identity, planned scenes and telling order through backup and legacy siblings", async () => {
      const { storage, talk, requests } = await setup(adapter);
      const story = (await loadStory(storage))._unsafeUnwrap();
      const removed = story.scenes.find((s) => s.id === "storm-night");
      if (!removed) throw Error("missing fixture scene");
      story.trash = [
        {
          kind: "scene",
          id: removed.id,
          ...(removed.documentId ? { documentId: removed.documentId } : {}),
        },
      ];
      // Keep an active written scene after a planned one; omit unassigned prose.
      const confession = story.scenes.find((s) => s.id === "confession");
      if (!confession) throw Error("missing confession");
      story.scenes.push({
        ...confession,
        id: "last",
        title: "Last",
        chapterId,
        documentId: "last-prose",
      });
      (
        await storage.documents.save({
          id: "last-prose",
          title: "Last",
          content: content("LAST CHAPTER PROSE"),
          updatedAt: 2,
        })
      )._unsafeUnwrap();
      (await saveStory(storage, story, 3))._unsafeUnwrap();
      const sent = (
        await talk.start({
          id: "chapter-topic",
          title: "Why?",
          message: "Does it work?",
          scope,
        })
      )._unsafeUnwrap();
      expect(sent.log.topic.version).toBe(2);
      const request = requests[0] ?? "";
      expect(request).toContain("scene:arrival");
      expect(request).toContain("scene:quiet");
      expect(request.indexOf("Scene arrival")).toBeLessThan(
        request.indexOf("Scene quiet"),
      );
      expect(request.indexOf("Scene quiet")).toBeLessThan(
        request.indexOf("Scene last"),
      );
      expect(request).toContain("(not written yet)");
      expect(request).toContain("LAST CHAPTER PROSE");
      expect(request).not.toContain("PRIVATE PAD TEXT");
      expect(request).not.toContain("storm-night");
      expect(request).not.toContain("I owe them a ship");
      expect(request).not.toContain("Scene confession");
      const session = readSession(
        (
          await storage.agentRecords.load(
            sessionRecordId(topicSessionId("chapter-topic")),
          )
        )._unsafeUnwrap(),
      )._unsafeUnwrap();
      expect(session.version).toBe(2);
      const prompt = session.systemPrompt;
      expect(
        profilePrompt(prompt, prompt, scope)._unsafeUnwrap(),
      ).not.toContain("# This talk page");
      expect(
        profilePrompt(prompt.replace("Why?", "Changed"), prompt, scope).isErr(),
      ).toBe(true);
      expect(session.approveMutations).toBe(false);
      expect(parseTarget(discussionSubject(scope))).toEqual(scope);
      const target = parseTarget(discussionSubject(scope));
      if (!target) throw Error("missing discussion target");
      expect(targetScope(target)).toEqual(scope);
      expect(agentScope(scope)).toEqual(scope);
      expect(
        topicsOn(
          [sent.log.topic],
          { kind: "chapter", chapter: "same-name" },
          story,
        ),
      ).toEqual([]);
      (
        await talk.start({
          id: "legacy",
          title: "World",
          message: "Question",
          scope: { kind: "world" },
        })
      )._unsafeUnwrap();
      const file = (await exportWorld(storage))._unsafeUnwrap();
      expect(JSON.parse(file).version).toBe(6);
      const copy = createMemoryStorage();
      (await importWorld(copy, file))._unsafeUnwrap();
      for (const [id, version] of [
        ["chapter-topic", 2],
        ["legacy", 1],
      ] as const) {
        const log = (
          await loadSessionLog(copy, topicSessionId(id))
        )._unsafeUnwrap();
        expect(log.session.version).toBe(version);
        expect(log.steps.map((step) => step.version)).toEqual([1]);
      }
      expect((await loadTopic(copy, "chapter-topic"))._unsafeUnwrap()).toEqual(
        sent.log,
      );
      expect(
        (await loadTopic(copy, "legacy"))._unsafeUnwrap().topic.version,
      ).toBe(1);
      storage.close();
    });

    for (const [ref, documentId, prose] of [
      ["actor:mara", "person-prose", "PERSON ARTICLE TEXT"],
      ["actor:guild", "group-prose", "GROUP ARTICLE TEXT"],
      ["object:lamp", "object-prose", "OBJECT ARTICLE TEXT"],
      ["entity:skerry-point", "entity-prose", "ENTITY ARTICLE TEXT"],
    ])
      test(`${ref} includes the full linked prose, including after a folded alias`, async () => {
        if (!ref || !documentId || !prose) throw Error("missing case");
        const { storage, talk, requests } = await setup(adapter);
        const story = (await loadStory(storage))._unsafeUnwrap();
        const [kind, id] = ref.split(":");
        const owner = [
          ...story.actors,
          ...story.objects,
          ...story.entities,
        ].find((r) => r.id === id);
        if (!owner) throw Error("missing owner");
        owner.documentId = documentId;
        (
          await storage.documents.save({
            id: documentId,
            title: "Article",
            content: content(prose.repeat(100)),
            updatedAt: 1,
          })
        )._unsafeUnwrap();
        const canonical =
          kind === "actor"
            ? { kind: "actor" as const, id: owner.id }
            : kind === "object"
              ? { kind: "object" as const, id: owner.id }
              : { kind: "entity" as const, id: owner.id };
        story.aliases.push({
          kind: canonical.kind,
          from: "old",
          to: canonical.id,
        });
        (await saveStory(storage, story, 2))._unsafeUnwrap();
        const alias = `${kind}:old`;
        (
          await talk.start({
            id: "article",
            title: "Why?",
            message: "Read it",
            scope: { kind: "record", ref: alias },
          })
        )._unsafeUnwrap();
        expect(requests[0]).toContain(prose.repeat(100));
        expect(requests[0]).not.toContain("PRIVATE PAD TEXT");
        expect(
          (await loadTopic(storage, "article"))._unsafeUnwrap().topic.version,
        ).toBe(1);
        owner.documentId = "missing";
        (await saveStory(storage, story, 3))._unsafeUnwrap();
        expect(
          packetText((await talk.nextTurn("article"))._unsafeUnwrap().packet),
        ).toContain("document missing does not exist");
        owner.documentId = SCRATCHPAD_ID;
        (await saveStory(storage, story, 4))._unsafeUnwrap();
        expect((await talk.send("article", "Do not send pad")).isErr()).toBe(
          true,
        );
        expect(requests).toHaveLength(1);
        storage.close();
      });

    test("a packet for another subject refuses before storing a question", async () => {
      const { storage, talk, requests } = await setup(adapter);
      const packet = (
        await buildContextPacket(storage, { kind: "world" })
      )._unsafeUnwrap();
      expect(
        (
          await talk.start(
            { id: "wrong-packet", title: "Question", message: "Why?", scope },
            { edits: { context: { packet, text: packetText(packet) } } },
          )
        ).isErr(),
      ).toBe(true);
      expect((await storage.talkRecords.list())._unsafeUnwrap()).toEqual([]);
      expect(requests).toEqual([]);
      storage.close();
    });

    test("missing chapters, hidden owners and stale passages refuse a new question", async () => {
      const { storage, talk, requests } = await setup(adapter);
      expect(
        (
          await talk.start({
            id: "missing",
            title: "No",
            message: "Question",
            scope: { kind: "chapter", chapter: "gone" },
          })
        ).isErr(),
      ).toBe(true);
      const story = (await loadStory(storage))._unsafeUnwrap();
      story.trash = [{ kind: "actor", id: "mara" }];
      (await saveStory(storage, story, 2))._unsafeUnwrap();
      expect(
        (
          await talk.start({
            id: "hidden",
            title: "No",
            message: "Question",
            scope: { kind: "record", ref: "actor:mara" },
          })
        ).isErr(),
      ).toBe(true);
      expect(
        (
          await talk.start({
            id: "stale",
            title: "No",
            message: "Question",
            scope: {
              kind: "passage",
              scene: "arrival",
              documentId: "doc-arrival",
              blockId: "gone",
              quote: "OLD QUOTE",
            },
          })
        ).isErr(),
      ).toBe(true);
      expect(requests).toHaveLength(0);
      expect((await storage.talkRecords.list())._unsafeUnwrap()).toEqual([]);
      storage.close();
    });
  });
