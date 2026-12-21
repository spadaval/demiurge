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
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { exportWorld, importWorld } from "../storage/world-file";
import { applyStoryCommands } from "../story/commands";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "../story/scratchpad-id";
import { executeStoryCommand, loadStory, updateStory } from "../story/store";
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
    expect(batches[0]?.filter((b) => b === "saveAgentRecord")).toHaveLength(1);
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
        if (next++ === 0)
          return okAsync(
            answer(call("read", "show", { ref: "scene:scene" }), person),
          );
        expect(JSON.stringify(request.body.messages)).toContain("(3 words)");
        expect(JSON.stringify(request)).not.toContain(
          "PRIVATE OUTSIDE SELECTION",
        );
        return f.storage.documents
          .save({ ...doc, content: [], updatedAt: 2 })
          .mapErr((cause) => ({
            kind: "network" as const,
            url: request.url,
            message: "Simulated document update failed",
            cause,
          }))
          .map(() => answer());
      }).stage({
        ...spec,
        source: { kind: "selection", text: "SELECTED ONLY" },
        systemPrompt: "Use the chosen source.",
      }),
    );
    expect(JSON.stringify(p)).not.toContain("PRIVATE OUTSIDE SELECTION");
    expect(p.documents.map((d) => d.id)).toEqual(["prose"]);
    expect(JSON.stringify(p.documents)).toContain("Original active prose");
    expect((await replayProposal(p, binding))._unsafeUnwrap().state).toBe(
      "pending",
    );
    expect((await value(loadStory(f.storage))).actors).toHaveLength(0);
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

test("real Git checkout restores pending and applied proposal state on reopen", async () => {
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
  expect((await value(loadProposal(storage, "staged"))).state).toBe("pending");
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
