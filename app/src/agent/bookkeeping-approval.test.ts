import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { createBible } from "../app/bible";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import type { StoryCommand } from "../story/commands";
import {
  executeStoryCommand,
  loadStory,
  loadStoryIdentities,
  updateStory,
} from "../story/store";
import { brokenLinks, changesOf } from "../test/change-log";
import { createConnectedStorage } from "../workspace/connected-storage";
import { createStorageConnection } from "../workspace/connection";
import {
  applyBookkeepingApproval,
  planBookkeepingApproval,
} from "./bookkeeping-approval";

const valid = () => ok(undefined);
for (const adapter of ["memory", "indexeddb"] as const) {
  async function fixture() {
    const factory = new IDBFactory();
    const memory = createMemoryStorage();
    const name = crypto.randomUUID();
    const open = () =>
      adapter === "memory"
        ? okAsync(memory)
        : openIndexedDbStorage({ name, factory });
    const storage = (await open())._unsafeUnwrap();
    for (const command of [
      { type: "addScene", id: "scene", title: "Scene", summary: "Old" },
      { type: "setSceneDocument", id: "scene", documentId: "doc" },
      {
        type: "addActor",
        id: "actor",
        name: "Actor",
        kind: "person",
        notes: "Keep",
      },
      { type: "addObject", id: "object", name: "Object", notes: "Keep" },
      {
        type: "addEntity",
        id: "entity",
        name: "Entity",
        kind: "place",
        notes: "Keep",
      },
    ] satisfies StoryCommand[])
      (await executeStoryCommand(storage, command, 1))._unsafeUnwrap();
    (
      await storage.documents.save({
        id: "doc",
        title: "Source",
        content: [{ type: "p", children: [{ text: "Rain falls." }] }],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const plan = async (command: StoryCommand) =>
      planBookkeepingApproval(
        (await loadStory(storage))._unsafeUnwrap(),
        (await loadStoryIdentities(storage))._unsafeUnwrap(),
        command,
        "doc",
        { kind: "scene", id: "scene" },
      )._unsafeUnwrap();
    return { storage, plan, open };
  }
  for (const kind of ["scene", "actor", "object", "entity"] as const) {
    test(`${adapter}: ${kind} newer queued summary wins; notes and independent suggestions survive`, async () => {
      const { storage, plan } = await fixture();
      const summary: StoryCommand =
        kind === "scene"
          ? { type: "updateScene", id: kind, summary: "Suggestion" }
          : {
              type: "setArticleMetadata",
              ref: { kind, id: kind },
              summary: "Suggestion",
            };
      const approval = await plan(summary);
      const fact = await plan({
        type: "addFact",
        id: "rain",
        text: "Rain falls",
        about: [{ kind: "actor", id: "actor" }],
      });
      const began = Promise.withResolvers<void>(),
        release = Promise.withResolvers<void>();
      const queued: StorageAdapter = {
        ...storage,
        batch: (writes) => {
          began.resolve();
          return ResultAsync.fromSafePromise(release.promise).andThen(() =>
            storage.batch(writes),
          );
        },
      };
      const writer = executeStoryCommand(
        queued,
        { ...summary, summary: "Newer" },
        2,
      );
      await began.promise;
      const apply = applyBookkeepingApproval(queued, approval, valid, 3);
      release.resolve();
      expect((await writer).isOk()).toBe(true);
      expect((await apply).isErr()).toBe(true);
      expect(
        (await applyBookkeepingApproval(storage, fact, valid, 4)).isOk(),
      ).toBe(true);
      expect((await changesOf(storage)).at(-1)).toMatchObject({
        who: "agent",
        why: { session: fact.id },
      });
      // The link leads to the receipt saved with it: the suggestion, and what
      // it was applied to.
      expect(await brokenLinks(storage)).toEqual([]);
      expect(
        (await storage.agentRecords.listForSession(fact.id))._unsafeUnwrap(),
      ).toMatchObject([
        {
          kind: "bookkeeping-application",
          data: { approval: { id: fact.id } },
        },
      ]);
      const story = (await loadStory(storage))._unsafeUnwrap();
      const records =
        kind === "scene"
          ? story.scenes
          : kind === "actor"
            ? story.actors
            : kind === "object"
              ? story.objects
              : story.entities;
      expect(records.find((r) => r.id === kind)?.summary).toBe("Newer");
      expect(story.actors[0]?.notes).toBe("Keep");
      storage.close();
    });
  }
  for (const type of ["addFact", "addOpenQuestion"] as const) {
    for (const lost of [false, true]) {
      test(`${adapter}: ${type}, ${lost ? "lost acknowledgement" : "failed write"}, second failure then unrelated edit and explicit retry never duplicates`, async () => {
        let { storage, plan, open } = await fixture();
        const approval = await plan(
          type === "addFact"
            ? {
                type,
                id: "rain",
                text: "Rain falls",
                about: [{ kind: "actor", id: "actor" }],
              }
            : {
                type,
                id: "rain",
                question: "Rain?",
                about: [{ kind: "actor", id: "actor" }],
                conflict: true,
              },
        );
        let batches = 0,
          fail = true;
        const broken = (): StorageAdapter => ({
          ...storage,
          close: () => {
            if (adapter === "indexeddb") storage.close();
          },
          batch: (writes) => {
            batches++;
            if (!fail) return storage.batch(writes);
            if (lost && batches === 1)
              return storage
                .batch(writes)
                .andThen(() =>
                  errAsync(
                    failure({ operation: "save" }, "lost acknowledgement"),
                  ),
                );
            return errAsync(failure({ operation: "save" }, "offline"));
          },
          agentRecords: {
            ...storage.agentRecords,
            load: (id) =>
              batches === 1 && fail
                ? errAsync(failure({ operation: "load" }, "offline"))
                : storage.agentRecords.load(id),
          },
        });
        const connected = createConnectedStorage(
          createStorageConnection(broken(), () =>
            open().map((reopened) => {
              storage = reopened;
              return broken();
            }),
          ),
          false,
        );
        const bible = createBible(connected);
        const first = await applyBookkeepingApproval(
          bible.storage,
          approval,
          valid,
          2,
        );
        expect(first.isErr()).toBe(true);
        fail = false;
        (
          await executeStoryCommand(
            connected,
            {
              type: "updateScene",
              id: "scene",
              summary: "Unrelated newer summary",
            },
            3,
          )
        )._unsafeUnwrap();
        expect(
          (
            await applyBookkeepingApproval(bible.storage, approval, valid, 4)
          ).isOk(),
        ).toBe(true);
        expect(
          (
            await applyBookkeepingApproval(bible.storage, approval, valid, 5)
          ).isOk(),
        ).toBe(true);
        await bible.refresh();
        const story = (await loadStory(storage))._unsafeUnwrap();
        expect(
          (type === "addFact" ? story.facts : story.openQuestions).map(
            (r) => r.id,
          ),
        ).toEqual(["rain"]);
        expect(story.scenes[0]?.summary).toBe("Unrelated newer summary");
        expect(bible.state.get().kind).toBe("ready");
        expect(
          (
            await storage.agentRecords.listForSession(approval.id)
          )._unsafeUnwrap(),
        ).toHaveLength(1);
        if (adapter === "indexeddb") {
          storage.close();
          storage = (await open())._unsafeUnwrap();
        }
        const reloaded = (await loadStory(storage))._unsafeUnwrap();
        expect(
          (type === "addFact" ? reloaded.facts : reloaded.openQuestions).map(
            (r) => r.id,
          ),
        ).toEqual(["rain"]);
        storage.close();
      });
    }
  }
  test(`${adapter}: equal-text collisions cannot claim the suggestion's authorship`, async () => {
    const { storage, plan } = await fixture();
    const approval = await plan({
      type: "addFact",
      id: "rain",
      text: "Rain falls",
      about: [],
    });
    (await executeStoryCommand(storage, approval.command, 2))._unsafeUnwrap();
    expect(
      (await applyBookkeepingApproval(storage, approval, valid)).isErr(),
    ).toBe(true);
    expect((await loadStory(storage))._unsafeUnwrap().facts).toHaveLength(1);
    expect(
      (await storage.agentRecords.listForSession(approval.id))._unsafeUnwrap(),
    ).toHaveLength(0);
    storage.close();
  });
  for (const target of ["owner", "subject", "unrelated", "document"] as const) {
    test(`${adapter}: ${target} remove/restore generations with identical fields`, async () => {
      const { storage, plan } = await fixture();
      const approval = await plan({
        type: "addFact",
        id: "rain",
        text: "Rain falls",
        about: [{ kind: "actor", id: "actor" }],
      });
      const ref =
        target === "owner"
          ? { kind: "scene" as const, id: "scene" }
          : target === "document"
            ? { kind: "document" as const, id: "doc" }
            : {
                kind: "actor" as const,
                id: target === "unrelated" ? "unrelated" : "actor",
              };
      if (target === "unrelated")
        (
          await executeStoryCommand(storage, {
            type: "addActor",
            id: ref.id,
            name: "Elsewhere",
            kind: "person",
            notes: "",
          })
        )._unsafeUnwrap();
      (
        await updateStory(
          storage,
          (story) => okAsync({ ...story, trash: [ref] }),
          2,
        )
      )._unsafeUnwrap();
      (
        await updateStory(
          storage,
          (story) => okAsync({ ...story, trash: [] }),
          2,
        )
      )._unsafeUnwrap();
      expect(
        (await applyBookkeepingApproval(storage, approval, valid)).isOk(),
      ).toBe(target === "unrelated");
      storage.close();
    });
  }
  for (const change of [
    "renamed subject",
    "detached owner",
    "recreated owner",
    "recreated subject",
    "trashed subject",
    "missing document",
    "unrelated notes",
  ] as const) {
    test(`${adapter}: ${change} is checked against the original review`, async () => {
      const { storage, plan } = await fixture();
      const approval = await plan({
        type: "addFact",
        id: "rain",
        text: "Rain falls",
        about: [{ kind: "actor", id: "actor" }],
      });
      const edit = async (command: StoryCommand) =>
        (await executeStoryCommand(storage, command, 1))._unsafeUnwrap();
      if (change === "renamed subject")
        await edit({ type: "updateActor", id: "actor", name: "Someone else" });
      if (change === "detached owner")
        await edit({ type: "setSceneDocument", id: "scene", documentId: null });
      if (change === "recreated owner" || change === "recreated subject") {
        const original = (await loadStory(storage))._unsafeUnwrap();
        (
          await updateStory(
            storage,
            (story) =>
              okAsync(
                change === "recreated owner"
                  ? { ...story, scenes: [] }
                  : { ...story, actors: [] },
              ),
            1,
          )
        )._unsafeUnwrap();
        (
          await updateStory(storage, () => okAsync(original), 1)
        )._unsafeUnwrap();
      }
      if (change === "trashed subject")
        (
          await updateStory(storage, (story) =>
            okAsync({ ...story, trash: [{ kind: "actor", id: "actor" }] }),
          )
        )._unsafeUnwrap();
      if (change === "missing document")
        (await storage.documents.delete("doc"))._unsafeUnwrap();
      if (change === "unrelated notes")
        await edit({ type: "updateActor", id: "actor", notes: "Newer notes" });
      expect(
        (await applyBookkeepingApproval(storage, approval, valid)).isOk(),
      ).toBe(change === "unrelated notes");
      const story = (await loadStory(storage))._unsafeUnwrap();
      expect(story.facts).toHaveLength(change === "unrelated notes" ? 1 : 0);
      if (change === "unrelated notes")
        expect(story.actors[0]?.notes).toBe("Newer notes");
      storage.close();
    });
  }
  test(`${adapter}: absent summary and no-op intentions are still guarded`, async () => {
    const { storage, plan } = await fixture();
    const approval = await plan({
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "actor" },
      summary: null,
    });
    (
      await executeStoryCommand(storage, {
        type: "setArticleMetadata",
        ref: { kind: "actor", id: "actor" },
        summary: "Newer",
      })
    )._unsafeUnwrap();
    expect(
      (await applyBookkeepingApproval(storage, approval, valid)).isErr(),
    ).toBe(true);
    expect((await loadStory(storage))._unsafeUnwrap().actors[0]?.summary).toBe(
      "Newer",
    );
    storage.close();
  });
  test(`${adapter}: a summary receipt reconciles a lost acknowledgement and preserves a later summary`, async () => {
    let { storage, plan, open } = await fixture();
    const approval = await plan({
      type: "updateScene",
      id: "scene",
      summary: "Suggestion",
    });
    let batches = 0;
    const first: StorageAdapter = {
      ...storage,
      close: () => {
        if (adapter === "indexeddb") storage.close();
      },
      batch: (writes) => {
        batches++;
        return storage
          .batch(writes)
          .andThen(() =>
            errAsync(failure({ operation: "save" }, "lost acknowledgement")),
          );
      },
    };
    const connection = createStorageConnection(first, () =>
      open().andThen((reopened) => {
        storage = reopened;
        return executeStoryCommand(
          storage,
          { type: "updateScene", id: "scene", summary: "Later human summary" },
          3,
        )
          .map(() => storage)
          .mapErr((error) => failure({ operation: "save" }, error));
      }),
    );
    const connected = createConnectedStorage(connection, false);
    expect(
      (await applyBookkeepingApproval(connected, approval, valid, 2)).isOk(),
    ).toBe(true);
    expect(batches).toBe(1);
    expect((await loadStory(storage))._unsafeUnwrap().scenes[0]?.summary).toBe(
      "Later human summary",
    );
    storage.close();
  });
  for (const change of [
    "answer",
    "selection",
    "unrelated answer",
    "nested endpoint restore",
  ] as const) {
    test(`${adapter}: typed candidate reference checks ${change}`, async () => {
      const { storage, plan } = await fixture();
      const edit = async (command: StoryCommand) =>
        (await executeStoryCommand(storage, command, 1))._unsafeUnwrap();
      await edit({
        type: "addOpenQuestion",
        id: "basis",
        question: "Weather?",
        conflict: false,
        about: [{ kind: "actor", id: "actor" }],
      });
      for (const id of ["first", "second"])
        await edit({
          type: "addCandidate",
          questionId: "basis",
          id,
          answer: id,
          touches: [],
        });
      const approval = await plan({
        type: "addFact",
        id: "rain",
        text: "Rain falls",
        about: [{ kind: "candidate", questionId: "basis", id: "first" }],
      });
      if (change === "answer" || change === "unrelated answer")
        await edit({
          type: "updateCandidate",
          questionId: "basis",
          id: change === "answer" ? "first" : "second",
          answer: "Changed",
        });
      if (change === "selection")
        await edit({
          type: "answerOpenQuestion",
          id: "basis",
          candidateId: "first",
        });
      if (change === "nested endpoint restore") {
        (
          await updateStory(
            storage,
            (story) =>
              okAsync({ ...story, trash: [{ kind: "actor", id: "actor" }] }),
            1,
          )
        )._unsafeUnwrap();
        (
          await updateStory(
            storage,
            (story) => okAsync({ ...story, trash: [] }),
            1,
          )
        )._unsafeUnwrap();
      }
      expect(
        (await applyBookkeepingApproval(storage, approval, valid)).isOk(),
      ).toBe(change === "unrelated answer");
      storage.close();
    });
  }
  for (const relationship of ["scene", "openQuestion", "candidate"] as const)
    for (const change of [
      "none",
      "restore",
      "restore cycle",
      "unrelated",
    ] as const)
      test(`${adapter}: ${relationship} suspended canonical links survive ${change}`, async () => {
        const { storage, plan } = await fixture();
        const edit = async (command: StoryCommand) =>
          (await executeStoryCommand(storage, command, 1))._unsafeUnwrap();
        await edit({
          type: "addDrive",
          id: "hidden-drive",
          actorId: "actor",
          want: "Wait",
          stakes: "Delay",
          method: "Wait",
        });
        await edit({
          type: "addFact",
          id: "hidden-fact",
          text: "Hidden",
          about: [{ kind: "actor", id: "actor" }],
        });
        await edit({
          type: "addOpenQuestion",
          id: "basis",
          question: "Why?",
          conflict: false,
          about: [{ kind: "actor", id: "actor" }],
        });
        await edit({
          type: "addCandidate",
          questionId: "basis",
          id: "first",
          answer: "Maybe",
          touches: [{ kind: "object", id: "object" }],
        });
        (
          await updateStory(storage, (story) =>
            okAsync({
              ...story,
              scenes: story.scenes.map((scene) => ({
                ...scene,
                viewpoint: "actor",
                actors: ["actor"],
                pressures: ["hidden-drive"],
                reveals: [{ kind: "fact" as const, id: "hidden-fact" }],
              })),
            }),
          )
        )._unsafeUnwrap();
        await edit({ type: "removeActor", id: "actor" });
        await edit({ type: "removeObject", id: "object" });
        const command: StoryCommand =
          relationship === "scene"
            ? { type: "updateScene", id: "scene", summary: "Suggestion" }
            : {
                type: "addFact",
                id: "reviewed",
                text: "Reviewed",
                about: [
                  relationship === "openQuestion"
                    ? { kind: "openQuestion", id: "basis" }
                    : { kind: "candidate", questionId: "basis", id: "first" },
                ],
              };
        const approval = await plan(command);
        // Hidden endpoints are allowed only as pre-existing canonical links.
        const story = (await loadStory(storage))._unsafeUnwrap();
        const identities = (await loadStoryIdentities(storage))._unsafeUnwrap();
        expect(
          planBookkeepingApproval(
            story,
            identities,
            {
              type: "addFact",
              id: "forbidden",
              text: "New hidden link",
              about: [{ kind: "actor", id: "actor" }],
            },
            "doc",
          ).isErr(),
        ).toBe(true);
        if (change === "restore" || change === "restore cycle") {
          await edit({ type: "restoreActor", id: "actor" });
          if (change === "restore cycle")
            await edit({ type: "removeActor", id: "actor" });
        }
        if (change === "unrelated")
          await edit({ type: "removeEntity", id: "entity" });
        expect(
          (await applyBookkeepingApproval(storage, approval, valid)).isOk(),
        ).toBe(change === "none" || change === "unrelated");
        const after = (await loadStory(storage))._unsafeUnwrap();
        expect(after.scenes[0]?.actors).toEqual(["actor"]);
        expect(after.scenes[0]?.pressures).toEqual(["hidden-drive"]);
        expect(after.openQuestions[0]?.about).toEqual([
          { kind: "actor", id: "actor" },
        ]);
        expect(after.openQuestions[0]?.candidates[0]?.touches).toEqual([
          { kind: "object", id: "object" },
        ]);
        storage.close();
      });
  test(`${adapter}: a candidate cycle guards a later-discovered suspended endpoint`, async () => {
    const { storage, plan } = await fixture();
    const edit = async (command: StoryCommand) =>
      (await executeStoryCommand(storage, command, 1))._unsafeUnwrap();
    await edit({
      type: "addOpenQuestion",
      id: "basis",
      question: "Why?",
      conflict: false,
      about: [],
    });
    for (const id of ["first", "second"])
      await edit({
        type: "addCandidate",
        questionId: "basis",
        id,
        answer: id,
        touches: [],
      });
    await edit({
      type: "updateCandidate",
      questionId: "basis",
      id: "first",
      touches: [{ kind: "candidate", questionId: "basis", id: "second" }],
    });
    await edit({
      type: "updateCandidate",
      questionId: "basis",
      id: "second",
      touches: [
        { kind: "candidate", questionId: "basis", id: "first" },
        { kind: "entity", id: "entity" },
      ],
    });
    await edit({ type: "removeEntity", id: "entity" });
    const approval = await plan({
      type: "addFact",
      id: "reviewed",
      text: "Reviewed",
      about: [{ kind: "candidate", questionId: "basis", id: "first" }],
    });
    await edit({ type: "restoreEntity", id: "entity" });
    expect(
      (await applyBookkeepingApproval(storage, approval, valid)).isErr(),
    ).toBe(true);
    expect((await loadStory(storage))._unsafeUnwrap().facts).toHaveLength(0);
    storage.close();
  });
  test(`${adapter}: a suspended endpoint's document Trash marker cannot be restored unnoticed`, async () => {
    const { storage, plan } = await fixture();
    (
      await storage.documents.save({
        id: "article",
        title: "Actor",
        content: [
          { type: "p", id: "article-p", children: [{ text: "Actor prose" }] },
        ],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    (
      await executeStoryCommand(storage, {
        type: "setArticleDocument",
        ref: { kind: "actor", id: "actor" },
        documentId: "article",
      })
    )._unsafeUnwrap();
    (
      await updateStory(storage, (story) =>
        okAsync({
          ...story,
          scenes: story.scenes.map((scene) => ({
            ...scene,
            actors: ["actor"],
          })),
          trash: [{ kind: "document", id: "article" }],
        }),
      )
    )._unsafeUnwrap();
    const approval = await plan({
      type: "updateScene",
      id: "scene",
      summary: "Suggestion",
    });
    (
      await updateStory(storage, (story) => okAsync({ ...story, trash: [] }))
    )._unsafeUnwrap();
    expect(
      (await applyBookkeepingApproval(storage, approval, valid)).isErr(),
    ).toBe(true);
    (
      await updateStory(storage, (story) =>
        okAsync({ ...story, trash: [{ kind: "document", id: "doc" }] }),
      )
    )._unsafeUnwrap();
    expect(
      planBookkeepingApproval(
        (await loadStory(storage))._unsafeUnwrap(),
        (await loadStoryIdentities(storage))._unsafeUnwrap(),
        approval.command,
        "doc",
      ).isErr(),
    ).toBe(true);
    storage.close();
  });
  test(`${adapter}: final live guard after asynchronous preparation rejects unfinished edits`, async () => {
    const { storage, plan } = await fixture();
    const approval = await plan({
      type: "updateScene",
      id: "scene",
      summary: "Suggestion",
    });
    let checks = 0;
    const result = await applyBookkeepingApproval(storage, approval, () =>
      ++checks === 1
        ? ok(undefined)
        : err({ kind: "invalid_story", message: "Unfinished edit" }),
    );
    expect(result.isErr()).toBe(true);
    expect(checks).toBe(2);
    expect((await loadStory(storage))._unsafeUnwrap().scenes[0]?.summary).toBe(
      "Old",
    );
    storage.close();
  });
}

test("Typed Bookkeeping plans leave Process and generic proposal tool offers unchanged", async () => {
  const { PROCESS_TOOLS } = await import("../app/scratchpad-process");
  const { PROPOSAL_MUTATIONS } = await import("./proposal-plan");
  const { PROPOSAL_TOOLS } = await import("./proposals");
  expect(PROCESS_TOOLS).toEqual([
    "addActor",
    "addMembership",
    "addDrive",
    "addFact",
    "addObject",
    "addEntity",
    "addFolder",
    "fileArticle",
    "addEvent",
  ]);
  expect(PROPOSAL_MUTATIONS).toEqual([
    "addActor",
    "updateActor",
    "addMembership",
    "updateMembership",
    "addDrive",
    "updateDrive",
    "addFact",
    "updateFact",
    "addObject",
    "updateObject",
    "addEntity",
    "updateEntity",
    "addFolder",
    "renameFolder",
    "fileArticle",
    "addEvent",
    "describeEvent",
  ]);
  expect(PROPOSAL_TOOLS).toEqual([
    "show",
    "list",
    "touches",
    "scenes",
    "backlinks",
    "wiki",
    "readerOrder",
    "span",
    "trace",
    "mentions",
    "gaps",
    "contradictions",
    "render",
    "addActor",
    "updateActor",
    "addMembership",
    "updateMembership",
    "addDrive",
    "updateDrive",
    "addFact",
    "updateFact",
    "addEvent",
    "describeEvent",
    "addObject",
    "updateObject",
    "addEntity",
    "updateEntity",
    "fileArticle",
    "addFolder",
    "renameFolder",
  ]);
});
