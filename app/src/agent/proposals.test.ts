import { expect, test } from "bun:test";
import { IDBFactory as TestDatabase } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { commitTree, documentTree, gitFiles, readWorld } from "../history/git";
import { draft, Repository } from "../history/repository";
import type { BackendProfile, Completion, ToolCall } from "../llm/types";
import {
  openIndexedDbStorage,
  openRevisionStorage,
} from "../storage/indexeddb";
import { failure } from "../storage/internal";
import { MAX_KEY_LENGTH, MAX_RECORD_BYTES } from "../storage/limits";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import {
  checkStoredRecord,
  exportWorld,
  importWorld,
} from "../storage/world-file";
import { applyStoryCommands } from "../story/commands";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "../story/scratchpad-id";
import {
  executeStoryCommand,
  loadStory,
  transactStory,
  updateStory,
} from "../story/store";
import { brokenLinks, changesOf } from "../test/change-log";
import {
  createProposalService,
  loadProposal,
  proposalRecord,
  readProposal,
  replayProposal,
  type StageSpec,
} from "./proposals";
import { listSessions, loadSessionLog } from "./records";
import { type Complete, createAgentRunner } from "./runner";

const profile: BackendProfile = {
  name: "simulation",
  kind: "generic",
  baseUrl: "https://example.invalid",
  model: "fixture",
  sampler: {},
};
const binding = { profile };
const spec: StageSpec = {
  id: "staged",
  source: {
    kind: "test",
    text: "Connect Ivo and the Guild with his drive and a fact.",
  },
};
function required<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("Missing test fixture value");
  return v;
}
const call = (id: string, name: string, args: object): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const person = call("person", "addActor", {
  id: "ivo",
  name: "Ivo",
  kind: "person",
  notes: "",
});
const group = call("group", "addActor", {
  id: "guild",
  name: "Guild",
  kind: "organization",
  notes: "",
});
const membership = call("membership", "addMembership", {
  id: "member",
  member: "ivo",
  group: "guild",
});
const drive = call("drive", "addDrive", {
  id: "escape",
  actorId: "ivo",
  want: "Leave",
  stakes: "Freedom",
  method: "Sneak",
});
const fact = call("fact", "addFact", {
  id: "secret",
  text: "The Guild knows Ivo wants to leave.",
  about: ["actor:ivo", "actor:guild", "drive:escape"],
});
const answer = (...toolCalls: ToolCall[]): Completion => ({
  text: toolCalls.length ? "" : "Ready for review.",
  toolCalls,
  logprobs: null,
  model: null,
  finishReason: toolCalls.length ? "tool_calls" : "stop",
});
const sequence = (...answers: Completion[]): Complete => {
  let next = 0;
  return () => okAsync(answers[next++] ?? answer());
};
const linked = () =>
  sequence(
    answer(call("query", "list", {}), fact, membership),
    answer(drive, group, person),
    answer(),
  );
async function value<T, E>(r: ResultAsync<T, E>) {
  return (await r)._unsafeUnwrap();
}
const service = (storage: StorageAdapter, complete: Complete = linked()) =>
  createProposalService({ storage, binding, complete });
const edit = (
  storage: StorageAdapter,
  command: Parameters<typeof executeStoryCommand>[1],
  now?: number,
) => value(executeStoryCommand(storage, command, now));
async function seed(storage: StorageAdapter) {
  await edit(
    storage,
    {
      type: "addActor",
      id: "ivo",
      name: "Ivo",
      kind: "person",
      notes: "original",
    },
    1,
  );
}

for (const adapter of ["memory", "indexeddb"]) {
  async function fixture() {
    const factory = new TestDatabase();
    const open = () =>
      value(openIndexedDbStorage({ name: "proposal", factory }));
    let storage = adapter === "memory" ? createMemoryStorage() : await open();
    return {
      get storage() {
        return storage;
      },
      async reopen() {
        if (adapter === "memory") {
          const dump = await value(storage.dump());
          storage.close();
          storage = createMemoryStorage();
          await value(storage.restore(dump));
        } else {
          storage.close();
          storage = await open();
        }
        return storage;
      },
    };
  }

  test(`${adapter}: mixed steps resolve all five forward creates and commit once`, async () => {
    const f = await fixture();
    const before = await value(f.storage.dump());
    let next = 0;
    const complete: Complete = (_profile, request) => {
      if (next === 1) {
        const text = JSON.stringify(request.body);
        expect(text).toContain('\\"kind\\":\\"queued\\"');
        expect(text).toContain('\\"applied\\":false');
      }
      return okAsync(
        [
          answer(call("query", "list", {}), fact, membership),
          answer(drive, group, person),
          answer(),
        ][next++] ?? answer(),
      );
    };
    const pending = await value(service(f.storage, complete).stage(spec));
    expect(pending.state).toBe("pending");
    expect(pending.review?.order).toEqual([3, 4, 1, 2, 0]);
    expect(pending.review?.effects).toHaveLength(5);
    expect(pending.steps).toHaveLength(3);
    expect((await value(f.storage.dump())).storyRecords).toEqual(
      before.storyRecords,
    );
    expect(
      (await value(f.storage.agentRecords.list())).map((r) => r.kind),
    ).toEqual(["proposal"]);
    await f.reopen();
    const batches: string[][] = [];
    const original = f.storage.batch;
    f.storage.batch = (writes) => {
      batches.push(writes.map((w) => w.kind));
      return original(writes);
    };
    const accepted = await Promise.all([
      service(f.storage).accept(pending.id),
      service(f.storage).accept(pending.id),
    ]);
    for (const result of accepted)
      expect(result._unsafeUnwrap().state).toBe("applied");
    expect(batches.filter((b) => b.includes("saveStoryRecord"))).toHaveLength(
      1,
    );
    expect(batches[0]?.filter((b) => b === "saveAgentRecord")).toHaveLength(6);
    const story = await value(loadStory(f.storage));
    expect(story.actors.map((a) => a.id)).toEqual(["guild", "ivo"]);
    expect(story.facts[0]?.about).toHaveLength(3);
    expect(story.drives[0]?.actorId).toBe("ivo");
    expect(story.memberships).toHaveLength(1);
    expect(
      (await value(loadProposal(f.storage, pending.id))).outcome?.changes,
    ).toHaveLength(5);
    expect((await service(f.storage).decline(pending.id)).isErr()).toBe(true);
    f.storage.close();
  });

  for (const phase of ["before", "after", "clone"])
    test(`${adapter}: ${phase} interruption saves the set and outcome together`, async () => {
      const f = await fixture();
      const pending = await value(service(f.storage).stage(spec));
      const batch = f.storage.batch;
      const interrupted = () =>
        errAsync(failure({ operation: "save" }, "simulated interruption"));
      f.storage.batch = (writes) => {
        if (!writes.some((w) => w.kind === "saveStoryRecord"))
          return batch(writes);
        if (phase === "before") return interrupted();
        if (phase === "after") return batch(writes).andThen(interrupted);
        return batch(
          writes.map((w) =>
            w.kind === "saveAgentRecord"
              ? { ...w, record: { ...w.record, uncloneable: () => {} } }
              : w,
          ),
        );
      };
      expect((await service(f.storage).accept(pending.id)).isErr()).toBe(true);
      f.storage.batch = batch;
      await f.reopen();
      const saved = phase === "after";
      expect((await value(loadProposal(f.storage, pending.id))).state).toBe(
        saved ? "applied" : "pending",
      );
      expect((await value(loadStory(f.storage))).actors).toHaveLength(
        saved ? 2 : 0,
      );
      if (saved)
        await edit(f.storage, {
          type: "updateActor",
          id: "ivo",
          name: "Writer",
        });
      await value(service(f.storage).accept(pending.id));
      expect(
        (await value(loadStory(f.storage))).actors.find((a) => a.id === "ivo")
          ?.name,
      ).toBe(saved ? "Writer" : "Ivo");
      f.storage.close();
    });

  test(`${adapter}: field baselines preserve unrelated edits, including same-target sequence`, async () => {
    const f = await fixture();
    await seed(f.storage);
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(
            call("rename", "updateActor", { id: "ivo", name: "First" }),
            call("rename2", "updateActor", { id: "ivo", name: "Final" }),
          ),
          answer(),
        ),
      ).stage(spec),
    );
    await edit(f.storage, {
      type: "updateActor",
      id: "ivo",
      notes: "writer's unrelated notes",
    });
    await value(service(f.storage).accept(p.id));
    expect((await value(loadStory(f.storage))).actors[0]).toMatchObject({
      name: "Final",
      notes: "writer's unrelated notes",
    });
    f.storage.close();
  });

  for (const change of ["name", "trash", "reuse", "no-op"])
    test(`${adapter}: refuse ${change} changed since the snapshot, inside the writer queue`, async () => {
      const f = await fixture();
      await seed(f.storage);
      const p = await value(
        service(
          f.storage,
          sequence(
            answer(
              call("rename", "updateActor", {
                id: "ivo",
                name: change === "no-op" ? "Ivo" : "Suggested",
              }),
            ),
            answer(),
          ),
        ).stage(spec),
      );
      if (change === "reuse") {
        // Recreate the exact value with the exact timestamp. Generation, rather
        // than ID, data equality or clock precision, distinguishes it.
        await value(f.storage.storyRecords.delete("actor/ivo"));
        await edit(
          f.storage,
          {
            type: "addActor",
            id: "ivo",
            name: "Ivo",
            kind: "person",
            notes: "original",
          },
          1,
        );
      } else {
        const entered = Promise.withResolvers<void>();
        const gate = Promise.withResolvers<void>();
        const queued = updateStory(f.storage, (story) => {
          entered.resolve();
          return ResultAsync.fromSafePromise(gate.promise).andThen(() =>
            applyStoryCommands(story, [
              change === "trash"
                ? { type: "removeActor", id: "ivo" }
                : { type: "updateActor", id: "ivo", name: "Writer" },
            ]).map((changed) => changed.story),
          );
        });
        await entered.promise;
        const accepting = service(f.storage).accept(p.id);
        gate.resolve();
        await queued;
        expect((await accepting).isErr()).toBe(true);
      }
      const before = await value(exportWorld(f.storage));
      expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
      expect(await value(exportWorld(f.storage))).toBe(before);
      f.storage.close();
    });

  test(`${adapter}: changed relationship ownership, trashed endpoints and occupied forward IDs refuse acceptance`, async () => {
    const f = await fixture();
    await seed(f.storage);
    await edit(f.storage, {
      type: "addActor",
      id: "other",
      name: "Other",
      kind: "person",
      notes: "",
    });
    await edit(f.storage, {
      type: "addDrive",
      id: "escape",
      actorId: "ivo",
      want: "Leave",
      stakes: "",
      method: "",
    });
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(call("want", "updateDrive", { id: "escape", want: "Stay" })),
          answer(),
        ),
      ).stage(spec),
    );
    await edit(f.storage, {
      type: "updateDrive",
      id: "escape",
      actorId: "other",
    });
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    await edit(f.storage, {
      type: "updateDrive",
      id: "escape",
      actorId: "ivo",
    });
    await edit(f.storage, { type: "removeActor", id: "ivo" });
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    f.storage.close();
    const fresh = await fixture();
    const linkedSet = await value(service(fresh.storage).stage(spec));
    await seed(fresh.storage);
    expect((await service(fresh.storage).accept(linkedSet.id)).isErr()).toBe(
      true,
    );
    expect((await value(loadStory(fresh.storage))).actors).toHaveLength(1);
    fresh.storage.close();
  });

  test(`${adapter}: decline wins across service instances and late staging callbacks cannot revive it`, async () => {
    const f = await fixture();
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<Completion>();
    const staging = service(f.storage, () => {
      entered.resolve();
      return ResultAsync.fromSafePromise(gate.promise);
    }).stage(spec);
    await entered.promise;
    await value(service(f.storage).decline("staged"));
    gate.resolve(answer(person));
    expect((await staging).isErr()).toBe(true);
    expect((await value(loadProposal(f.storage, "staged"))).state).toBe(
      "declined",
    );
    expect((await service(f.storage).accept("staged")).isErr()).toBe(true);
    expect((await value(loadStory(f.storage))).actors).toEqual([]);
    f.storage.close();
  });

  test(`${adapter}: pending and applied JSON and Git records reopen alongside v1 logs`, async () => {
    const f = await fixture();
    const live = createAgentRunner({
      storage: f.storage,
      bindings: { plan: binding, prose: binding },
      complete: () => okAsync(answer()),
    });
    await value(
      live.start({ id: "legacy", role: "plan", scope: { kind: "world" } }),
    );
    await value(live.send("legacy", "Question"));
    const p = await value(service(f.storage).stage(spec));
    for (const state of ["pending", "applied"] as const) {
      if (state === "applied") await value(service(f.storage).accept(p.id));
      const exported = await value(exportWorld(f.storage));
      expect(JSON.parse(exported).version).toBe(3);
      const target =
        adapter === "memory"
          ? createMemoryStorage()
          : await value(
              openIndexedDbStorage({
                factory: new TestDatabase(),
                name: "imported",
              }),
            );
      await value(importWorld(target, exported));
      expect((await value(loadProposal(target, p.id))).state).toBe(state);
      expect(await value(exportWorld(target))).toBe(exported);
      const git = gitFiles();
      const tree = await documentTree(git, await value(target.dump()));
      const oid = await commitTree(git, tree, [], "proposal checkpoint", 1);
      const roundtrip = await readWorld(git, oid);
      const restored = createMemoryStorage();
      await value(restored.restore(roundtrip));
      expect((await value(loadProposal(restored, p.id))).state).toBe(state);
      expect((await value(listSessions(restored))).map((s) => s.id)).toEqual([
        "legacy",
      ]);
      expect(
        (await value(loadSessionLog(restored, "legacy"))).steps,
      ).toHaveLength(1);
      let modelCalls = 0;
      const agent = createAgentRunner({
        storage: restored,
        bindings: { plan: binding, prose: binding },
        complete: () => {
          modelCalls++;
          return okAsync(answer());
        },
      });
      expect((await agent.resume(p.id))._unsafeUnwrapErr().kind).toBe(
        "no_session",
      );
      expect(modelCalls).toBe(0);
      const before = await value(exportWorld(f.storage));
      expect(
        (
          await replayProposal(
            await value(loadProposal(f.storage, p.id)),
            binding,
          )
        )._unsafeUnwrap().state,
      ).toBe("pending");
      expect(await value(exportWorld(f.storage))).toBe(before);
      target.close();
      restored.close();
    }
    await f.reopen();
    expect((await value(loadProposal(f.storage, p.id))).state).toBe("applied");
    f.storage.close();
  });

  const invalidSets: [string, ToolCall[]][] = [
    ["missing dependency", [membership, person]],
    ["duplicate create", [person, { ...person, id: "different-call" }]],
    [
      "cyclic dependencies",
      [
        call("a", "addFact", { id: "a", text: "A", about: ["fact:b"] }),
        call("b", "addFact", { id: "b", text: "B", about: ["fact:a"] }),
      ],
    ],
    ["unknown command", [person, call("bad", "unknown", {})]],
    [
      "unoffered mutation",
      [person, call("remove", "removeActor", { id: "ivo" })],
    ],
    [
      "unknown argument schema",
      [
        person,
        call("bad", "addActor", {
          id: "other",
          name: "Other",
          kind: "person",
          notes: "",
          schema: 99,
        }),
      ],
    ],
    [
      "malformed JSON",
      [
        person,
        { ...group, function: { name: "addActor", arguments: "{broken" } },
      ],
    ],
    ["duplicate call IDs", [person, { ...group, id: person.id }]],
    ["invalid query", [person, call("bad-query", "list", { extra: true })]],
  ];
  for (const [reason, calls] of invalidSets)
    test(`${adapter}: ${reason} leaves no acceptable subset`, async () => {
      const f = await fixture();
      const before = await value(f.storage.storyRecords.list());
      const result = await value(
        service(f.storage, sequence(answer(...calls), answer())).stage(spec),
      );
      expect(result.state).toBe("failed");
      await f.reopen();
      expect(
        (await value(loadProposal(f.storage, result.id))).review,
      ).toBeNull();
      expect((await service(f.storage).accept(result.id)).isErr()).toBe(true);
      expect(await value(f.storage.storyRecords.list())).toEqual(before);
      expect((await service(f.storage).stage(spec)).isErr()).toBe(true);
      f.storage.close();
    });

  for (const halt of [
    "pause",
    "stop",
    "provider error",
    "step limit",
    "truncation",
  ])
    test(`${adapter}: ${halt} after an earlier queued edit is inert after reopen and replay`, async () => {
      const f = await fixture();
      const abort = new AbortController();
      let next = 0;
      let pause = false;
      const complete: Complete = (_profile, request) => {
        if (next++ === 0) return okAsync(answer(person));
        if (halt === "provider error")
          return errAsync({
            kind: "network",
            url: request.url,
            message: "simulated failure",
            cause: null,
          });
        if (halt === "stop") abort.abort();
        if (halt === "pause") pause = true;
        return okAsync(
          halt === "truncation"
            ? { ...answer(), finishReason: "length" }
            : answer(),
        );
      };
      const p = await value(
        service(f.storage, complete).stage(
          { ...spec, maxSteps: halt === "step limit" ? 1 : 3 },
          { signal: abort.signal, shouldPause: () => pause },
        ),
      );
      expect(p.calls).toHaveLength(1);
      expect(p.state).toBe(halt === "stop" ? "cancelled" : "failed");
      await f.reopen();
      expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
      const replayed = await replayProposal(
        await value(loadProposal(f.storage, p.id)),
        binding,
      );
      expect(replayed.isErr()).toBe(true);
      expect((await value(loadProposal(f.storage, p.id))).state).toBe(p.state);
      expect(await value(f.storage.storyRecords.list())).toHaveLength(0);
      f.storage.close();
    });

  test(`${adapter}: a failure saving staged steps cannot become a live call, and retry needs a fresh ID`, async () => {
    const f = await fixture();
    const batch = f.storage.batch;
    let writes = 0;
    f.storage.batch = (ops) =>
      ++writes === 2
        ? errAsync(failure({ operation: "save" }, "staged write interrupted"))
        : batch(ops);
    expect(
      (await service(f.storage, sequence(answer(person))).stage(spec)).isErr(),
    ).toBe(true);
    f.storage.batch = batch;
    await f.reopen();
    const p = await value(loadProposal(f.storage, "staged"));
    expect(p.state).toBe("collecting");
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    const live = createAgentRunner({
      storage: f.storage,
      bindings: { plan: binding, prose: binding },
      complete: () => {
        throw new Error("must not call a live model");
      },
    });
    expect((await live.resume(p.id))._unsafeUnwrapErr().kind).toBe(
      "no_session",
    );
    expect((await replayProposal(p, binding)).isErr()).toBe(true);
    expect((await service(f.storage).stage(spec)).isErr()).toBe(true);
    await value(service(f.storage).decline(p.id));
    expect(
      (await value(service(f.storage).stage({ ...spec, id: "fresh" }))).state,
    ).toBe("pending");
    expect(await value(f.storage.storyRecords.list())).toHaveLength(0);
    f.storage.close();
  });

  test(`${adapter}: accept and decline are serialized across panes`, async () => {
    const f = await fixture();
    await value(service(f.storage).stage(spec));
    const [declined, accepted] = await Promise.all([
      service(f.storage).decline("staged"),
      service(f.storage).accept("staged"),
    ]);
    expect(declined._unsafeUnwrap().state).toBe("declined");
    expect(accepted.isErr()).toBe(true);
    expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
    await value(service(f.storage).stage({ ...spec, id: "second" }));
    const [applied, lateDecline] = await Promise.all([
      service(f.storage).accept("second"),
      service(f.storage).decline("second"),
    ]);
    expect(applied._unsafeUnwrap().state).toBe("applied");
    expect(lateDecline.isErr()).toBe(true);
    expect((await value(loadStory(f.storage))).actors).toHaveLength(2);
    f.storage.close();
  });

  test(`${adapter}: snapshot queries and replay retain active prose and exclude the rest of the Scratchpad`, async () => {
    const f = await fixture();
    await edit(f.storage, {
      type: "addScene",
      id: "scene",
      title: "Scene",
      summary: "",
    });
    const doc = {
      id: "prose",
      title: "Scene",
      content: [
        {
          id: "paragraph",
          type: "p",
          children: [{ text: "Original active prose" }],
        },
      ],
      updatedAt: 1,
    };
    await value(f.storage.documents.save(doc));
    await edit(f.storage, {
      type: "setSceneDocument",
      id: "scene",
      documentId: "prose",
    });
    await value(
      f.storage.documents.save({
        id: SCRATCHPAD_ID,
        title: "Scratchpad",
        purpose: SCRATCHPAD_PURPOSE,
        content: [
          { type: "p", children: [{ text: "PRIVATE OUTSIDE SELECTION" }] },
        ],
        updatedAt: 1,
      }),
    );
    let next = 0;
    const p = await value(
      service(f.storage, (_profile, request) => {
        const turn = next++;
        if (turn === 0)
          return okAsync(
            answer(call("read", "show", { ref: "scene:scene" }), person),
          );
        expect(JSON.stringify(request.body.messages)).toContain("(3 words)");
        expect(JSON.stringify(request)).not.toContain(
          "PRIVATE OUTSIDE SELECTION",
        );
        if (turn > 1) return okAsync(answer());
        return f.storage.documents
          .save({ ...doc, content: [], updatedAt: 2 })
          .mapErr((cause) => ({
            kind: "network" as const,
            url: request.url,
            message: "Simulated document update failed",
            cause,
          }))
          .map(() =>
            answer(call("read-again", "show", { ref: "scene:scene" })),
          );
      }).stage({
        ...spec,
        source: { kind: "selection", text: "SELECTED ONLY" },
        systemPrompt: "Use the chosen source.",
      }),
    );
    expect(JSON.stringify(p)).not.toContain("PRIVATE OUTSIDE SELECTION");
    expect(p.documents).toEqual([]);
    expect(JSON.stringify(p)).not.toContain("Original active prose");
    expect((await replayProposal(p, binding))._unsafeUnwrap().state).toBe(
      "pending",
    );
    expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
    f.storage.close();
  });

  test(`${adapter}: manuscripts, Trash, loose documents and unmarked Scratchpad collisions are never copied`, async () => {
    const f = await fixture();
    for (const [id, hidden] of [
      ["scene-prose", false],
      ["article-prose", true],
      ["loose", false],
      [SCRATCHPAD_ID, false],
    ] as const) {
      await value(
        f.storage.documents.save({
          id,
          title: id,
          content: [
            {
              type: "p",
              children: [{ text: `SECRET-${id} ${"x".repeat(500_000)}` }],
            },
          ],
          updatedAt: 1,
        }),
      );
      if (id === "loose") continue;
      await edit(f.storage, { type: "addScene", id, title: id, summary: "" });
      // A historical collision can bypass current authoring command checks.
      const r = await value(
        f.storage.storyRecords.load(`scene/${encodeURIComponent(id)}`),
      );
      await value(
        f.storage.storyRecords.save({
          ...r,
          data: { ...(r.data as object), documentId: id },
        }),
      );
      if (hidden) await edit(f.storage, { type: "removeScene", id });
    }
    await seed(f.storage);
    await edit(f.storage, {
      type: "setArticleDocument",
      ref: { kind: "actor", id: "ivo" },
      documentId: "trashed-article",
    });
    await value(
      f.storage.documents.save({
        id: "trashed-article",
        title: "Hidden",
        content: [{ type: "p", children: [{ text: "HIDDEN ARTICLE" }] }],
        updatedAt: 1,
      }),
    );
    await edit(f.storage, { type: "removeActor", id: "ivo" });
    const reads: string[] = [];
    const load = f.storage.documents.load;
    f.storage.documents.load = (id) => {
      reads.push(id);
      return load(id);
    };
    const p = await value(
      service(f.storage, sequence(answer(group), answer())).stage(spec),
    );
    expect(reads).toEqual(["scene-prose"]);
    expect(p.state).toBe("pending");
    const serialized = JSON.stringify(proposalRecord(p));
    expect(serialized).not.toContain("SECRET-");
    expect(serialized).not.toContain("HIDDEN ARTICLE");
    expect(p.documents).toEqual([]);
    expect(new TextEncoder().encode(serialized).length).toBeLessThan(
      MAX_RECORD_BYTES,
    );
    expect((await replayProposal(p, binding))._unsafeUnwrap().state).toBe(
      "pending",
    );
    await value(service(f.storage).decline(p.id));
    f.storage.close();
  });

  for (const legacy of [false, true])
    test(`${adapter}: ${legacy ? "legacy absent" : "new"} identities keep strict old envelopes and refuse fixed-clock recreation`, async () => {
      const f = await fixture();
      await seed(f.storage);
      if (legacy)
        for (const r of await value(f.storage.agentRecords.list()))
          await value(f.storage.agentRecords.delete(r.id));
      const identities = await value(f.storage.agentRecords.list());
      const p = await value(
        service(
          f.storage,
          sequence(
            answer(
              call("rename", "updateActor", { id: "ivo", name: "Proposed" }),
            ),
            answer(),
          ),
        ).stage(spec),
      );
      await edit(
        f.storage,
        { type: "updateActor", id: "ivo", notes: "unrelated" },
        1,
      );
      expect(
        (await value(f.storage.agentRecords.list())).filter(
          (r) => r.kind === "story-identity",
        ),
      ).toEqual(identities);
      for (const r of await value(f.storage.storyRecords.list())) {
        expect(Object.keys(r).sort()).toEqual([
          "data",
          "id",
          "kind",
          "updatedAt",
        ]);
        expect(
          checkStoredRecord("storyRecords", {
            ...r,
            generation: "unexpected",
          }).isErr(),
        ).toBe(true);
      }
      await edit(
        f.storage,
        { type: "updateActor", id: "ivo", notes: "original" },
        1,
      );
      await value(f.storage.storyRecords.delete("actor/ivo"));
      await seed(f.storage);
      expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
      await value(service(f.storage).decline(p.id));
      f.storage.close();
    });

  for (const link of ["knowledge", "fact"])
    test(`${adapter}: ${link} guards the referenced answer within its question`, async () => {
      const f = await fixture();
      await seed(f.storage);
      const questionId = "who";
      await edit(f.storage, {
        type: "addOpenQuestion",
        id: questionId,
        question: "Who kept the key?",
        about: [],
        conflict: false,
      });
      for (const id of ["keeper", "visitor"])
        await edit(f.storage, {
          type: "addCandidate",
          questionId,
          id,
          answer: id,
          touches: [],
        });
      const ref = { kind: "candidate", questionId, id: "keeper" } as const;
      await edit(
        f.storage,
        link === "knowledge"
          ? {
              type: "addKnowledge",
              id: "k",
              actor: "ivo",
              how: "believes",
              what: ref,
            }
          : { type: "addFact", id: "f", text: "Original", about: [ref] },
      );
      const stage = async (id: string) => {
        const proposal =
          link === "knowledge"
            ? call("new", "addFact", { id, text: id, about: ["knowledge:k"] })
            : call("change", "updateFact", { id: "f", text: id });
        const p = await value(
          service(f.storage, sequence(answer(proposal), answer())).stage({
            ...spec,
            id,
          }),
        );
        expect(p.state).toBe("pending");
        return p.id;
      };
      const first = await stage("first");
      await edit(f.storage, {
        type: "updateCandidate",
        questionId,
        id: "visitor",
        answer: "A stranger",
      });
      expect((await value(service(f.storage).accept(first))).state).toBe(
        "applied",
      );
      const second = await stage("second");
      await edit(f.storage, {
        type: "updateCandidate",
        questionId,
        id: "keeper",
        answer: "The old keeper",
      });
      await f.reopen();
      expect(
        (await service(f.storage).accept(second))._unsafeUnwrapErr(),
      ).toMatchObject({
        message: expect.stringContaining("candidate/keeper changed"),
      });
      expect((await value(loadProposal(f.storage, second))).state).toBe(
        "pending",
      );
      f.storage.close();
    });

  for (const change of [
    "scene title",
    "knowledge how",
    "knowledge actor",
    "knowledge since",
    "knowledge until",
    "nested fact",
    "version event",
    "version author",
    "explicit filing",
    "implicit filing",
    "unrelated folder",
    "unrelated notes",
    "dangling folder",
    "dangling parent",
  ])
    test(`${adapter}: semantic guards handle ${change}`, async () => {
      const f = await fixture();
      await edit(f.storage, {
        type: "addFolder",
        id: "starter-people",
        name: "People",
        parentId: null,
      });
      await seed(f.storage);
      await edit(f.storage, {
        type: "addActor",
        id: "other",
        name: "Other",
        kind: "person",
        notes: "",
      });
      await edit(f.storage, {
        type: "addFact",
        id: "known",
        text: "Original fact",
        about: [],
      });
      await edit(f.storage, {
        type: "addKnowledge",
        id: "k",
        actor: "ivo",
        how: "believes",
        what: { kind: "fact", id: "known" },
      });
      await edit(f.storage, {
        type: "addScene",
        id: "s",
        title: "Original",
        summary: "",
      });
      await edit(f.storage, {
        type: "addEvent",
        id: "e",
        label: "Event",
        summary: "",
      });
      await edit(f.storage, {
        type: "addVersion",
        id: "v",
        event: "e",
        by: ["ivo"],
        text: "Version",
      });
      if (change === "knowledge since" || change === "knowledge until")
        await edit(f.storage, {
          type: "updateKnowledge",
          id: "k",
          ...(change === "knowledge since" ? { since: "e" } : { until: "e" }),
        });
      if (change.startsWith("dangling")) {
        if (change === "dangling parent")
          await edit(f.storage, {
            type: "addFolder",
            id: "child",
            name: "Child",
            parentId: "starter-people",
          });
        await value(f.storage.storyRecords.delete("folder/starter-people"));
      }
      const ref = change.startsWith("scene")
        ? "scene:s"
        : change.startsWith("knowledge") || change === "nested fact"
          ? "knowledge:k"
          : change.startsWith("version")
            ? "version:v"
            : "actor:ivo";
      const calls = change.endsWith("filing")
        ? [
            call("create", "addActor", {
              id: "new",
              name: "New",
              kind: "person",
              notes: "",
              ...(change.startsWith("explicit")
                ? { folderId: "starter-people" }
                : {}),
            }),
          ]
        : change.startsWith("dangling")
          ? [
              call("repair", "addFolder", {
                id: "starter-people",
                name: "Restored",
                parentId: null,
              }),
              call(
                "update",
                change === "dangling parent" ? "renameFolder" : "updateActor",
                change === "dangling parent"
                  ? { id: "child", name: "Renamed" }
                  : { id: "ivo", notes: "updated" },
              ),
            ]
          : [
              call("fact", "addFact", {
                id: "proposed",
                text: "New fact",
                about: [ref],
              }),
            ];
      const p = await value(
        service(f.storage, sequence(answer(...calls), answer())).stage(spec),
      );
      expect(p.state).toBe("pending");
      if (change === "scene title")
        await edit(f.storage, {
          type: "updateScene",
          id: "s",
          title: "Changed",
        });
      if (change === "knowledge how")
        await edit(f.storage, {
          type: "updateKnowledge",
          id: "k",
          how: "knows",
        });
      if (change === "knowledge actor") {
        const r = await value(f.storage.storyRecords.load("knowledge/k"));
        await value(
          f.storage.storyRecords.save({
            ...r,
            data: { ...(r.data as object), actor: "other" },
          }),
        );
      }
      if (change === "nested fact")
        await edit(f.storage, {
          type: "updateFact",
          id: "known",
          text: "Changed",
        });
      if (
        change === "version event" ||
        change === "knowledge since" ||
        change === "knowledge until"
      )
        await edit(f.storage, {
          type: "describeEvent",
          id: "e",
          label: "Changed",
        });
      if (change === "version author")
        await edit(f.storage, {
          type: "updateActor",
          id: "ivo",
          name: "Changed",
        });
      if (change.endsWith("filing") || change === "unrelated folder")
        await edit(f.storage, {
          type: "renameFolder",
          id: "starter-people",
          name: "Changed",
        });
      if (change === "unrelated notes")
        await edit(f.storage, {
          type: "updateActor",
          id: "ivo",
          notes: "Changed",
        });
      const accepted = await service(f.storage).accept(p.id);
      expect(accepted.isOk()).toBe(
        change.startsWith("unrelated") || change.startsWith("dangling"),
      );
      f.storage.close();
    });

  for (const tamper of [
    "truncated",
    "missing answers",
    "wrong answer",
    "early final",
    "missing tools",
    "changed schema",
    "changed messages",
    "query answer",
    "final",
    "partial",
    "total calls",
    "documents",
  ])
    test(`${adapter}: reject saved transcript with ${tamper} before acceptance`, async () => {
      const f = await fixture();
      const p = await value(service(f.storage).stage(spec));
      const first = required(p.steps[0]);
      if (tamper === "truncated")
        (first.response as Record<string, unknown>).finishReason = "length";
      if (tamper === "missing answers") first.answers = [];
      if (tamper === "wrong answer") required(first.answers[1]).content = "{}";
      if (tamper === "early final")
        p.steps.unshift(structuredClone(required(p.steps.at(-1))));
      if (tamper === "missing tools") first.request.body.tools = [];
      if (tamper === "changed schema")
        required(
          (
            first.request.body.tools as { function: { parameters: object } }[]
          )[0],
        ).function.parameters = {};
      if (tamper === "changed messages") first.request.body.messages = [];
      if (tamper === "query answer")
        required(first.answers[0]).content = JSON.stringify({
          ok: true,
          kind: "query",
          tool: "wrong",
          lines: [],
          data: null,
        });
      if (tamper === "final")
        (
          required(p.steps.at(-1)).response as Record<string, unknown>
        ).finishReason = "length";
      if (tamper === "partial") p.steps.pop();
      if (tamper === "total calls") {
        const calls = Array.from({ length: 257 }, (_, i) =>
          call(`q${i}`, "list", {}),
        );
        first.response = answer(...calls) as unknown as typeof first.response;
        first.answers = calls.map((c) => ({
          ...required(first.answers[0]),
          tool_call_id: c.id,
        }));
      }
      if (tamper === "documents")
        p.documents = [
          { id: "duplicate", title: "Wrong", content: [], updatedAt: 1 },
        ];
      expect(readProposal(proposalRecord(p)).isErr()).toBe(true);
      await value(f.storage.agentRecords.save(proposalRecord(p)));
      expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
      expect((await value(loadStory(f.storage))).actors).toEqual([]);
      expect((await replayProposal(p, binding)).isErr()).toBe(true);
      f.storage.close();
    });

  for (const size of ["source", "repeated", "multibyte", "outcome", "fits"])
    test(`${adapter}: ${size} stays within the sync record byte limit`, async () => {
      const f = await fixture();
      const sizes: number[] = [];
      const batch = f.storage.batch;
      f.storage.batch = (writes) => {
        for (const w of writes)
          if (w.kind === "saveAgentRecord" && w.record.kind === "proposal")
            sizes.push(
              new TextEncoder().encode(JSON.stringify(w.record)).length,
            );
        return batch(writes);
      };
      const responses =
        size === "repeated"
          ? Array.from({ length: 8 }, (_, i) =>
              answer(call(`q${i}`, "list", {})),
            )
          : [];
      responses.push(
        answer(
          call("add", "addActor", {
            id: "new",
            name: "New",
            kind: "person",
            notes: "n".repeat(
              size === "outcome" ? 340_000 : size === "fits" ? 290_000 : 0,
            ),
          }),
        ),
        answer(),
      );
      const result = await service(f.storage, sequence(...responses)).stage({
        ...spec,
        offered: ["list", "addActor"],
        source: {
          kind: "test",
          text:
            size === "multibyte"
              ? "海".repeat(700_000)
              : "x".repeat(
                  size === "source"
                    ? 700_000
                    : size === "repeated"
                      ? 215_000
                      : 0,
                ),
        },
      });
      if (size === "fits") {
        const p = result._unsafeUnwrap();
        expect(p.state).toBe("pending");
        expect((await value(service(f.storage).accept(p.id))).state).toBe(
          "applied",
        );
      } else {
        expect(result._unsafeUnwrapErr()).toMatchObject({
          message: expect.stringContaining("too large"),
        });
        const saved = await loadProposal(f.storage, required(spec.id));
        if (saved.isOk()) expect(saved.value.state).toBe("failed");
        expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
      }
      expect(sizes.every((n) => n <= MAX_RECORD_BYTES)).toBe(true);
      f.storage.close();
    });

  test(`${adapter}: an identity-marker session name cannot strand a fresh review`, async () => {
    const f = await fixture();
    const p = await value(
      service(f.storage, sequence(answer(person), answer())).stage({
        ...spec,
        id: "story-identities",
      }),
    );
    expect(p.state).toBe("pending");
    expect((await value(service(f.storage).accept(p.id))).state).toBe(
      "applied",
    );
    expect(await value(listSessions(f.storage))).toEqual([]);
    f.storage.close();
  });

  test(`${adapter}: a valid long story key stays syncable through direct writing, proposal and recreation`, async () => {
    const f = await fixture();
    const id = "界".repeat(80);
    const add = {
      type: "addActor",
      id,
      kind: "person",
      name: "Original",
      notes: "",
    } as const;
    await edit(f.storage, add, 1);
    const other = "x".repeat(MAX_KEY_LENGTH - "actor/".length);
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(
            call("rename", "updateActor", { id, name: "Renamed" }),
            call("create", "addActor", {
              id: other,
              kind: "person",
              name: "Other",
              notes: "",
            }),
          ),
          answer(),
        ),
      ).stage(spec),
    );
    expect(p.state).toBe("pending");
    const reopened = await f.reopen();
    for (const r of await value(reopened.agentRecords.list()))
      expect(r.id.length).toBeLessThanOrEqual(MAX_KEY_LENGTH);
    await value(
      reopened.storyRecords.delete(`actor/${encodeURIComponent(id)}`),
    );
    await edit(reopened, add, 1);
    expect(
      (await service(reopened).accept(p.id))._unsafeUnwrapErr(),
    ).toMatchObject({
      message: expect.stringContaining("changed since review"),
    });
    const fresh = await value(
      service(
        reopened,
        sequence(
          answer(
            call("create", "addActor", {
              id: other,
              kind: "person",
              name: "Other",
              notes: "",
            }),
          ),
          answer(),
        ),
      ).stage({ ...spec, id: "fresh" }),
    );
    await value(service(reopened).accept(fresh.id));
    const markers = (await value(reopened.agentRecords.list())).filter(
      (r) => r.kind === "story-identity",
    );
    expect(markers).toHaveLength(2);
    for (const r of markers)
      expect(r.id.length).toBeLessThanOrEqual(MAX_KEY_LENGTH);
    reopened.close();
  });

  test(`${adapter}: oversized durable keys are refused before publication`, async () => {
    const f = await fixture();
    expect(
      (
        await service(f.storage).stage({ ...spec, id: "r".repeat(1024) })
      ).isErr(),
    ).toBe(true);
    expect(await value(f.storage.agentRecords.list())).toEqual([]);
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(
            call("long", "addActor", {
              id: "人".repeat(200),
              name: "Name",
              kind: "person",
              notes: "",
            }),
          ),
          answer(),
        ),
      ).stage(spec),
    );
    expect(p.state).toBe("failed");
    expect(p.reason).toContain("too long");
    expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
    f.storage.close();
  });

  test(`${adapter}: acceptance size recheck keeps a pending review declinable`, async () => {
    const f = await fixture();
    await seed(f.storage);
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(
            call("rename", "updateActor", { id: "ivo", name: "Proposed" }),
          ),
          answer(),
        ),
      ).stage(spec),
    );
    await edit(f.storage, {
      type: "updateActor",
      id: "ivo",
      notes: "n".repeat(1_000_000),
    });
    expect(
      (await service(f.storage).accept(p.id))._unsafeUnwrapErr(),
    ).toMatchObject({ message: expect.stringContaining("too large") });
    expect((await value(loadProposal(f.storage, p.id))).state).toBe("pending");
    expect((await value(service(f.storage).decline(p.id))).state).toBe(
      "declined",
    );
    expect((await value(loadStory(f.storage))).actors[0]?.name).toBe("Ivo");
    f.storage.close();
  });

  test(`${adapter}: in-flight requests are durable and ordinary resume stays inert while a writer edits`, async () => {
    const f = await fixture();
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<Completion>();
    let next = 0;
    const staging = service(f.storage, () => {
      if (next++ === 0) {
        entered.resolve();
        return ResultAsync.fromSafePromise(gate.promise);
      }
      return okAsync(answer());
    }).stage(spec);
    await entered.promise;
    const held = await value(loadProposal(f.storage, "staged"));
    expect(held.state).toBe("collecting");
    expect(held.steps[0]?.response).toEqual({ pending: true });
    expect(JSON.stringify(held.steps[0]?.request)).toContain(spec.source.text);
    const live = createAgentRunner({
      storage: f.storage,
      bindings: { plan: binding, prose: binding },
      complete: () => {
        throw new Error("must not resume staging");
      },
    });
    expect((await live.resume("staged"))._unsafeUnwrapErr().kind).toBe(
      "no_session",
    );
    await edit(f.storage, {
      type: "setPremise",
      premise: "The writer continues.",
    });
    gate.resolve(answer(person));
    const p = await value(staging);
    await value(service(f.storage).accept(p.id));
    expect((await value(loadStory(f.storage))).premise).toBe(
      "The writer continues.",
    );
    f.storage.close();
  });

  test(`${adapter}: Stop while final publication waits in the writer queue leaves no acceptable review`, async () => {
    const f = await fixture();
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const abort = new AbortController();
    let next = 0;
    let writer: ReturnType<typeof updateStory> | undefined;
    const staging = service(f.storage, () => {
      if (next++ === 0) return okAsync(answer(person));
      writer = updateStory(f.storage, (story) => {
        entered.resolve();
        return ResultAsync.fromSafePromise(gate.promise).map(() => story);
      });
      return okAsync(answer());
    }).stage(spec, { signal: abort.signal });
    await entered.promise;
    abort.abort();
    gate.resolve();
    const p = await value(staging);
    if (writer) await writer;
    expect(p.state).toBe("cancelled");
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
    f.storage.close();
  });

  test(`${adapter}: exact fixed-clock relationship recreation cannot reuse a reviewed identity`, async () => {
    const f = await fixture();
    await seed(f.storage);
    const initial = {
      type: "addDrive",
      id: "escape",
      actorId: "ivo",
      want: "Leave",
      stakes: "",
      method: "",
    } as const;
    await edit(f.storage, initial, 1);
    const p = await value(
      service(
        f.storage,
        sequence(
          answer(call("edit", "updateDrive", { id: "escape", want: "Stay" })),
          answer(),
        ),
      ).stage(spec),
    );
    await edit(f.storage, { type: "removeDrive", id: "escape" }, 1);
    await edit(f.storage, initial, 1);
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    expect((await value(loadStory(f.storage))).drives[0]?.want).toBe("Leave");
    f.storage.close();
  });

  test(`${adapter}: reference names stay at the review baseline while unrelated endpoint notes survive`, async () => {
    const f = await fixture();
    await seed(f.storage);
    const referencing = () =>
      sequence(
        answer(
          call("fact", "addFact", {
            id: "fact",
            text: "Ivo knows.",
            about: ["actor:ivo"],
          }),
        ),
        answer(),
      );
    const p = await value(service(f.storage, referencing()).stage(spec));
    await edit(f.storage, { type: "updateActor", id: "ivo", name: "Mara" });
    expect((await service(f.storage).accept(p.id)).isErr()).toBe(true);
    await value(service(f.storage).decline(p.id));
    const fresh = await value(
      service(f.storage, referencing()).stage({ ...spec, id: "fresh" }),
    );
    await edit(f.storage, {
      type: "updateActor",
      id: "ivo",
      notes: "New unrelated notes",
    });
    await value(service(f.storage).accept(fresh.id));
    expect((await value(loadStory(f.storage))).actors[0]?.notes).toBe(
      "New unrelated notes",
    );
    f.storage.close();
  });
}

test("proposal readers fail closed on unknown schemas, modes, identities, changed commands and simulated effects", async () => {
  const storage = createMemoryStorage();
  const p = await value(service(storage).stage(spec));
  const record = proposalRecord(p);
  for (const corrupt of [
    { ...record, kind: "session" },
    { ...record, id: "other/proposal" },
    { ...record, sessionId: "other" },
    { ...record, data: { ...JSON.parse(JSON.stringify(p)), version: 2 } },
    { ...record, data: { ...JSON.parse(JSON.stringify(p)), mode: "execute" } },
    { ...record, data: { ...JSON.parse(JSON.stringify(p)), extra: true } },
    { ...record, data: { ...JSON.parse(JSON.stringify(p)), calls: [person] } },
    { ...record, data: { ...JSON.parse(JSON.stringify(p)), review: {} } },
    {
      ...record,
      data: { ...JSON.parse(JSON.stringify(p)), offered: ["removeActor"] },
    },
  ]) {
    expect(readProposal(corrupt).isErr()).toBe(true);
    await value(storage.agentRecords.delete(record.id));
    await value(storage.agentRecords.save(corrupt));
    expect((await service(storage).accept(p.id)).isErr()).toBe(true);
    await value(storage.agentRecords.save(record));
  }
  expect(await value(storage.storyRecords.list())).toHaveLength(0);
  storage.close();
});

test("a Git checkout restores the story and leaves the proposal as it was last, on reopen too", async () => {
  const factory = new TestDatabase();
  const storage = await value(
    openIndexedDbStorage({ name: "history", factory }),
  );
  const revisions = await value(
    openRevisionStorage({ name: "history", factory }),
  );
  const repo = new Repository(revisions, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  await value(service(storage).stage(spec));
  const pending = await value(repo.checkpoint());
  await value(service(storage).accept("staged"));
  const applied = await value(repo.checkpoint());
  const restored = await value(
    repo.checkout({
      ...applied,
      action: { kind: "restore", oid: draft(pending.catalog).head },
    }),
  );
  // What a stored session records happened, so switching never takes it back.
  expect((await value(loadProposal(storage, "staged"))).state).toBe("applied");
  expect((await value(loadStory(storage))).actors).toHaveLength(0);
  await value(
    repo.checkout({
      ...restored,
      action: { kind: "restore", oid: draft(applied.catalog).head },
    }),
  );
  storage.close();
  revisions.close();
  const reopened = await value(
    openIndexedDbStorage({ name: "history", factory }),
  );
  expect((await value(loadProposal(reopened, "staged"))).state).toBe("applied");
  expect((await value(loadStory(reopened))).actors).toHaveLength(2);
  reopened.close();
});

for (const adapter of ["memory", "indexeddb"]) {
  test(`${adapter}: a held queue cannot change confirmed source, binding, options or tools`, async () => {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : await value(
            openIndexedDbStorage({
              name: crypto.randomUUID(),
              factory: new TestDatabase(),
            }),
          );
    const current = structuredClone(binding);
    const seen: string[] = [];
    const complete: Complete = (p, request) => {
      seen.push(JSON.stringify({ profile: p, request }));
      return okAsync(answer());
    };
    const proposals = createProposalService({
      storage,
      binding: current,
      complete,
    });
    const whole = await value(
      proposals.stage({ source: { kind: "whole", text: "OUTSIDE chosen" } }),
    );
    await value(proposals.decline(whole.id));
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const held = transactStory(storage, (story) => {
      entered.resolve();
      return ResultAsync.fromSafePromise(gate.promise).map(() => ({
        story,
        alongside: [],
        value: null,
      }));
    });
    await entered.promise;
    seen.length = 0;
    current.profile.sampler.stop = ["confirmed-stop"];
    const choice: StageSpec = {
      id: "selection",
      source: { kind: "selection", text: "chosen" },
      systemPrompt: "confirmed",
      offered: ["addActor"],
      maxSteps: 2,
    };
    const attempt = proposals.stage(choice);
    choice.source.text = "OUTSIDE chosen";
    choice.source.context = "OUTSIDE";
    choice.systemPrompt = "OUTSIDE";
    choice.offered = ["updateActor"];
    choice.maxSteps = 1;
    current.profile.name = "changed";
    current.profile.model = "changed";
    current.profile.baseUrl = "https://changed.invalid";
    current.profile.sampler.stop[0] = "OUTSIDE";
    current.profile.sampler = { temperature: 99 };
    gate.resolve();
    await held;
    const saved = await value(attempt);
    expect(saved.source).toEqual({ kind: "selection", text: "chosen" });
    expect(saved.systemPrompt).toBe("confirmed");
    expect(saved.offered).toEqual(["addActor"]);
    expect(saved.maxSteps).toBe(2);
    expect(seen).toHaveLength(1);
    expect(seen.join()).not.toContain("OUTSIDE");
    expect(seen.join()).not.toContain("changed");
    expect(
      JSON.stringify(await value(loadProposal(storage, saved.id))),
    ).not.toContain("OUTSIDE");
    const git = gitFiles();
    const tree = await documentTree(git, await value(storage.dump()));
    const oid = await commitTree(git, tree, [], "selection checkpoint", 1);
    const roundtrip = await readWorld(git, oid);
    const fromHistory = roundtrip.agentRecords.find(
      (r) => r.id === "selection/proposal",
    );
    expect(JSON.stringify(fromHistory)).not.toContain("OUTSIDE");
    const exported = JSON.parse(await value(exportWorld(storage)));
    const fromJson = exported.records.agentRecords.find(
      (r: { id: string }) => r.id === "selection/proposal",
    );
    expect(JSON.stringify(fromJson)).not.toContain("OUTSIDE");
    expect(await value(listSessions(storage))).toHaveLength(0);
    storage.close();
  });

  test(`${adapter}: exclusive staging serializes producers and survives reopening`, async () => {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : await value(
            openIndexedDbStorage({
              name: crypto.randomUUID(),
              factory: new TestDatabase(),
            }),
          );
    let requests = 0;
    const complete: Complete = () => {
      requests++;
      return okAsync(answer());
    };
    const one = createProposalService({ storage, binding, complete });
    const two = createProposalService({ storage, binding, complete });
    const attempts = await Promise.all([
      one.stage({ ...spec, id: "first", exclusive: true }),
      two.stage({ ...spec, id: "second", exclusive: true }),
    ]);
    expect(attempts.filter((r) => r.isOk())).toHaveLength(1);
    expect(requests).toBe(1);
    const reopened = createProposalService({ storage, binding, complete });
    expect(
      (await reopened.stage({ ...spec, id: "third", exclusive: true })).isErr(),
    ).toBe(true);
    await value(one.decline("first"));
    expect(
      (await reopened.stage({ ...spec, id: "fresh", exclusive: true })).isOk(),
    ).toBe(true);
    storage.close();
  });
}

for (const adapter of ["memory", "indexeddb"]) {
  test(`${adapter}: Stop during final write preparation cannot publish a pending set`, async () => {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : await value(
            openIndexedDbStorage({
              name: crypto.randomUUID(),
              factory: new TestDatabase(),
            }),
          );
    const controller = new AbortController();
    let final = false,
      checks = 0;
    const staging = createProposalService({
      storage,
      binding,
      complete: () => {
        final = true;
        return okAsync(answer());
      },
    }).stage(spec, {
      signal: controller.signal,
      shouldPause: () => {
        // The final response check and queue-time check succeed. Stop at
        // the last callback immediately before publishing the pending set.
        if (final && ++checks === 3) {
          controller.abort();
          return true;
        }
        return false;
      },
    });
    const result = await value(staging);
    expect(result.state).toBe("cancelled");
    expect((await value(loadProposal(storage, result.id))).review).toBeNull();
    expect((await service(storage).accept(result.id)).isErr()).toBe(true);
    storage.close();
  });
}

test("an accepted proposal is one change of the agent's, linked to its session", async () => {
  const storage = createMemoryStorage();
  await value(service(storage).stage(spec));
  // Drafting changes nothing in the world.
  expect(await changesOf(storage)).toEqual([]);
  await value(service(storage).accept("staged"));
  const changes = await changesOf(storage);
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({
    who: "agent",
    id: "proposal/staged",
    why: { session: "staged" },
  });
  expect(await brokenLinks(storage)).toEqual([]);
});
