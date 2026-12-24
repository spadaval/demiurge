import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import {
  createProposalDecisions,
  listProposals,
  loadProposal,
  proposalRecord,
} from "~/agent/proposals";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { executeStoryCommand, loadStory, transactStory } from "~/story/store";
import { seedReview } from "./story-review-fixtures";
import { createStoryReviews } from "./story-reviews";
import { createReviewWork } from "./work-guards";

const deferred = () => Promise.withResolvers<void>();
for (const adapter of ["memory", "indexeddb"]) {
  const storage = async () =>
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            name: "reviews",
            factory: new IDBFactory(),
          })
        )._unsafeUnwrap();
  function reviews(db: StorageAdapter) {
    const work = createReviewWork();
    let scope = "world:main";
    let active = true;
    const service = createStoryReviews({
      storage: db,
      work,
      readOnly: false,
      scope: () => scope,
      active: () => active,
    });
    return {
      suspend: () => {
        active = false;
      },
      ...service,
      work,
      change: () => {
        scope = "world:other";
      },
    };
  }
  test(`${adapter}: a decision in a newer view never retargets an older review with the same ID`, async () => {
    const db = await storage();
    const original = await seedReview(db);
    const service = reviews(db);
    const older = service.open("review");
    await older.ready;
    const replacement = await seedReview(createMemoryStorage(), "Bea");
    (
      await db.batch([
        { kind: "saveAgentRecord", record: proposalRecord(replacement) },
      ])
    )._unsafeUnwrap();
    const newer = service.open("review");
    await newer.ready;
    expect((await newer.decline()).isOk()).toBe(true);
    expect(older.state.get().proposal).toEqual(original);
    expect((await older.accept()).isErr()).toBe(true);
    expect((await loadStory(db))._unsafeUnwrap().actors).toHaveLength(0);
    older.close();
    newer.close();
    db.close();
  });
  for (const choice of ["accept", "decline"] as const) {
    test(`${adapter}: ${choice} reports an unavailable workspace before any write`, async () => {
      const db = await storage();
      await seedReview(db);
      const service = reviews(db);
      const handle = service.open("review");
      await handle.ready;
      service.suspend();
      expect((await handle[choice]()).isErr()).toBe(true);
      expect(handle.state.get().message).toContain("reopen");
      expect(handle.state.get().busy).toBeNull();
      expect((await loadProposal(db, "review"))._unsafeUnwrap().state).toBe(
        "pending",
      );
      handle.close();
      db.close();
    });

    test(`${adapter}: awaiting ${choice} includes the inventory read and guard release`, async () => {
      const db = await storage();
      await seedReview(db);
      const gate = deferred(),
        entered = deferred();
      const service = reviews({
        ...db,
        agentRecords: {
          ...db.agentRecords,
          list: () => {
            entered.resolve();
            return ResultAsync.fromSafePromise(gate.promise).andThen(() =>
              db.agentRecords.list(),
            );
          },
        },
      });
      const handle = service.open("review");
      await handle.ready;
      const run = handle[choice]();
      await entered.promise;
      expect(service.work.operations.pending()).toBe(true);
      gate.resolve();
      expect((await run).isOk()).toBe(true);
      expect(service.work.operations.pending()).toBe(false);
      expect(service.inventory.get().proposals[0]?.state).toBe(
        choice === "accept" ? "applied" : "declined",
      );
      handle.close();
      db.close();
    });
    test(`${adapter}: concurrent opposite choices show the committed ${choice} in both lists`, async () => {
      const db = await storage();
      await seedReview(db);
      const service = reviews(db);
      const first = service.open("review");
      const other = service.open("review");
      await Promise.all([first.ready, other.ready]);
      const [won, refused] = await Promise.all([
        first[choice](),
        other[choice === "accept" ? "decline" : "accept"](),
      ]);
      expect(won.isOk()).toBe(true);
      expect(refused.isErr()).toBe(true);
      for (const view of [first, other]) {
        expect(view.state.get().proposal?.state).toBe(
          choice === "accept" ? "applied" : "declined",
        );
        expect(view.state.get().busy).toBeNull();
        view.close();
      }
      expect(service.work.open.pending()).toBe(false);
      db.close();
    });

    test(`${adapter}: ${choice} rejects unseen replacement queued after the displayed read with identical clocks`, async () => {
      const db = await storage();
      const shown = await seedReview(db);
      const replacement = await seedReview(createMemoryStorage(), "Bea");
      expect(shown.createdAt).toBe(replacement.createdAt);
      expect(shown.updatedAt).toBe(replacement.updatedAt);
      const service = reviews(db),
        handle = service.open(shown.id);
      await handle.ready;
      const gate = deferred(),
        started = deferred();
      const replacing = transactStory(db, (story) => {
        started.resolve();
        return ResultAsync.fromSafePromise(gate.promise).map(() => ({
          story,
          alongside: [
            {
              kind: "saveAgentRecord" as const,
              record: proposalRecord(replacement),
            },
          ],
          value: null,
        }));
      });
      await started.promise;
      expect((await loadProposal(db, shown.id))._unsafeUnwrap()).toEqual(shown);
      const decision = handle[choice]();
      expect(service.work.operations.pending()).toBe(true);
      gate.resolve();
      (await replacing)._unsafeUnwrap();
      expect((await decision).isErr()).toBe(true);
      expect(handle.state.get().message).toContain("changed since this review");
      expect((await loadProposal(db, shown.id))._unsafeUnwrap().state).toBe(
        "pending",
      );
      expect((await loadStory(db))._unsafeUnwrap().actors).toHaveLength(0);
      handle.close();
      const reopened = service.open(shown.id);
      await reopened.ready;
      expect(
        reopened.state
          .get()
          .proposal?.review?.effects.some((e) =>
            JSON.stringify(e.after).includes("Bea"),
          ),
      ).toBe(true);
      expect((await reopened[choice]()).isOk()).toBe(true);
      expect((await loadProposal(db, shown.id))._unsafeUnwrap().state).toBe(
        choice === "accept" ? "applied" : "declined",
      );
      reopened.close();
      db.close();
    });
    for (const boundary of ["close", "scope", "invalidate", "suspend"])
      test(`${adapter}: ${boundary} invalidates queued ${choice}, but operation remains guarded`, async () => {
        const db = await storage();
        const p = await seedReview(db),
          service = reviews(db),
          handle = service.open(p.id);
        await handle.ready;
        const gate = deferred(),
          started = deferred();
        const blocking = transactStory(db, (story) => {
          started.resolve();
          return ResultAsync.fromSafePromise(gate.promise).map(() => ({
            story,
            alongside: [],
            value: null,
          }));
        });
        await started.promise;
        const decision = handle[choice]();
        if (boundary === "scope") service.change();
        else if (boundary === "invalidate") service.invalidate();
        else if (boundary === "suspend") service.suspend();
        else handle.close();
        expect(service.work.operations.pending()).toBe(true);
        gate.resolve();
        await blocking;
        expect((await decision).isErr()).toBe(true);
        if (boundary !== "close") {
          expect(handle.state.get().busy).toBeNull();
          expect(handle.state.get().failed).toBe(true);
          expect(handle.state.get().message).toContain("reopen");
        }
        expect(service.work.operations.pending()).toBe(false);
        expect((await loadProposal(db, p.id))._unsafeUnwrap().state).toBe(
          "pending",
        );
        handle.close();
        expect(service.work.open.pending()).toBe(false);
        db.close();
      });
    test(`${adapter}: ${choice} failure retries offline and duplicate acknowledgement is idempotent`, async () => {
      const db = await storage();
      await seedReview(db);
      let fail = true;
      const wrapper: StorageAdapter = {
        ...db,
        batch: (writes) =>
          fail
            ? errAsync({
                kind: "failure",
                operation: "save",
                collection: "agentRecords",
                message: "disk full",
                cause: null,
              })
            : db.batch(writes),
      };
      const service = reviews(wrapper),
        handle = service.open("review");
      await handle.ready;
      expect((await handle[choice]()).isErr()).toBe(true);
      expect(handle.state.get().failed).toBe(true);
      expect((await loadProposal(db, "review"))._unsafeUnwrap().state).toBe(
        "pending",
      );
      fail = false;
      expect((await handle[choice]()).isOk()).toBe(true);
      expect((await handle[choice]()).isOk()).toBe(true);
      expect((await loadStory(db))._unsafeUnwrap().actors).toHaveLength(
        choice === "accept" ? 1 : 0,
      );
      handle.close();
      db.close();
    });
  }
  test(`${adapter}: mixed imported versions keep valid reviews reachable and invalid entries inert`, async () => {
    const source = createMemoryStorage();
    const p = await seedReview(source);
    const raw = JSON.parse((await exportWorld(source))._unsafeUnwrap());
    const invalid = {
      ...proposalRecord(p),
      id: "unknown/proposal",
      sessionId: "unknown",
      data: { ...p, id: "unknown", version: 3 },
    };
    raw.records.agentRecords.push(invalid);
    const db = await storage();
    (await importWorld(db, JSON.stringify(raw)))._unsafeUnwrap();
    const service = reviews(db);
    await service.refresh();
    expect(service.inventory.get().proposals.map((p) => p.id)).toEqual([
      "review",
    ]);
    expect(service.inventory.get().invalid).toHaveLength(1);
    expect((await listProposals(db))._unsafeUnwrap()).toHaveLength(1);
    expect((await createProposalDecisions(db).accept("unknown")).isErr()).toBe(
      true,
    );
    expect((await createProposalDecisions(db).decline("unknown")).isErr()).toBe(
      true,
    );
    db.close();
  });
  test(`${adapter}: unrelated edits survive content-bound acceptance`, async () => {
    const db = await storage();
    await seedReview(db);
    const service = reviews(db),
      handle = service.open("review");
    await handle.ready;
    (
      await executeStoryCommand(db, {
        type: "addActor",
        id: "other",
        kind: "person",
        name: "Writer addition",
        notes: "Kept",
      })
    )._unsafeUnwrap();
    expect((await handle.accept()).isOk()).toBe(true);
    expect(
      (await loadStory(db))
        ._unsafeUnwrap()
        .actors.map((a) => a.name)
        .sort(),
    ).toEqual(["Ada", "Writer addition"]);
    handle.close();
    db.close();
  });
  test(`${adapter}: close during acceptance write preparation is checked immediately before commit`, async () => {
    const db = await storage();
    await seedReview(db);
    let hold = false;
    let armed = false;
    const gate = deferred(),
      started = deferred();
    const wrapper: StorageAdapter = {
      ...db,
      agentRecords: {
        ...db.agentRecords,
        load: (id) =>
          db.agentRecords.load(id).map((record) => {
            if (armed) hold = true;
            return record;
          }),
      },
      storyRecords: {
        ...db.storyRecords,
        list: () => {
          if (!hold) return db.storyRecords.list();
          hold = false;
          started.resolve();
          return ResultAsync.fromSafePromise(gate.promise).andThen(() =>
            db.storyRecords.list(),
          );
        },
      },
    };
    const service = reviews(wrapper),
      handle = service.open("review");
    await handle.ready;
    // First canonical load is also a list; arm after proposal reload so this
    // holds saveNow's asynchronous preparation instead of transaction entry.
    armed = true;
    const decision = handle.accept();
    await started.promise;
    handle.close();
    expect(service.work.operations.pending()).toBe(true);
    gate.resolve();
    expect((await decision).isErr()).toBe(true);
    expect((await loadStory(db))._unsafeUnwrap().actors).toHaveLength(0);
    expect((await loadProposal(db, "review"))._unsafeUnwrap().state).toBe(
      "pending",
    );
    db.close();
  });
}

test("staging owns the guard before provider assembly and through completion or failure", async () => {
  for (const fail of [false, true]) {
    const db = createMemoryStorage(),
      work = createReviewWork();
    const service = createStoryReviews({
      storage: db,
      work,
      readOnly: false,
      scope: () => "world:main",
      active: () => true,
    });
    const gate = deferred(),
      entered = deferred();
    const staging = service.stage(
      {
        binding: {
          profile: {
            name: "test",
            kind: "generic",
            baseUrl: "https://example.invalid",
            model: "fixture",
            sampler: {},
          },
        },
        complete: () => {
          entered.resolve();
          return ResultAsync.fromSafePromise(gate.promise).andThen(() =>
            fail
              ? errAsync({
                  kind: "network" as const,
                  message: "offline",
                  url: "https://example.invalid",
                  cause: null,
                })
              : okAsync({
                  text: "Ready",
                  toolCalls: [],
                  logprobs: null,
                  model: null,
                  finishReason: "stop",
                }),
          );
        },
      },
      { id: "stage", source: { kind: "test", text: "chosen" } },
    );
    expect(work.operations.pending()).toBe(true);
    await entered.promise;
    expect(work.operations.pending()).toBe(true);
    gate.resolve();
    const result = await staging;
    expect(result._unsafeUnwrap().state).toBe(fail ? "failed" : "pending");
    expect(work.operations.pending()).toBe(false);
    db.close();
  }
});

test("retry after a committed decision loses its acknowledgement does not repeat the edit", async () => {
  const db = createMemoryStorage();
  await seedReview(db);
  let lose = true;
  const storage: StorageAdapter = {
    ...db,
    batch: (writes) =>
      db.batch(writes).andThen((saved) => {
        if (!lose) return okAsync(saved);
        lose = false;
        return errAsync({
          kind: "failure" as const,
          operation: "save" as const,
          collection: "agentRecords" as const,
          message: "acknowledgement lost",
          cause: null,
        });
      }),
  };
  const service = createStoryReviews({
    storage,
    work: createReviewWork(),
    readOnly: false,
    scope: () => "main",
    active: () => true,
  });
  const handle = service.open("review");
  await handle.ready;
  expect((await handle.accept()).isErr()).toBe(true);
  expect(handle.state.get().message).toContain("This may not be saved");
  expect((await loadProposal(db, "review"))._unsafeUnwrap().state).toBe(
    "applied",
  );
  const before = (await db.dump())._unsafeUnwrap();
  expect((await handle.accept()).isOk()).toBe(true);
  expect((await db.dump())._unsafeUnwrap()).toEqual(before);
  handle.close();
  db.close();
});

for (const choice of ["accept", "decline"] as const)
  test(`${choice} reads the active stored version again inside the writer queue`, async () => {
    const db = createMemoryStorage();
    await seedReview(db);
    let version = "main";
    const service = createStoryReviews({
      storage: db,
      work: createReviewWork(),
      readOnly: false,
      scope: () => "world",
      active: () => true,
      version: () => okAsync(version),
    });
    const handle = service.open("review");
    await handle.ready;
    const gate = deferred(),
      started = deferred();
    const blocking = transactStory(db, (story) => {
      started.resolve();
      return ResultAsync.fromSafePromise(gate.promise).map(() => ({
        story,
        alongside: [],
        value: null,
      }));
    });
    await started.promise;
    const deciding = handle[choice]();
    version = "other";
    gate.resolve();
    await blocking;
    expect((await deciding).isErr()).toBe(true);
    expect((await loadProposal(db, "review"))._unsafeUnwrap().state).toBe(
      "pending",
    );
    handle.close();
    db.close();
  });

for (const choice of ["accept", "decline"] as const)
  test(`headless ${choice} pins its pre-queue read as well`, async () => {
    const db = createMemoryStorage();
    const shown = await seedReview(db);
    const replacement = await seedReview(createMemoryStorage(), "Bea");
    const gate = deferred(),
      entered = deferred();
    const replacing = transactStory(db, (story) => {
      entered.resolve();
      return ResultAsync.fromSafePromise(gate.promise).map(() => ({
        story,
        alongside: [
          {
            kind: "saveAgentRecord" as const,
            record: proposalRecord(replacement),
          },
        ],
        value: null,
      }));
    });
    await entered.promise;
    expect((await loadProposal(db, shown.id))._unsafeUnwrap()).toEqual(shown);
    const deciding = createProposalDecisions(db)[choice](shown.id);
    gate.resolve();
    await replacing;
    expect((await deciding).isErr()).toBe(true);
    expect((await loadProposal(db, shown.id))._unsafeUnwrap().state).toBe(
      "pending",
    );
    expect((await loadStory(db))._unsafeUnwrap().actors).toHaveLength(0);
    db.close();
  });

test("invalidating a workspace cannot publish a late staged review or release its operation early", async () => {
  const storage = createMemoryStorage(),
    work = createReviewWork();
  const service = createStoryReviews({
    storage,
    work,
    readOnly: false,
    scope: () => "world",
    active: () => true,
  });
  const gate = deferred(),
    entered = deferred();
  const staging = service.stage(
    {
      binding: {
        profile: {
          name: "test",
          kind: "generic",
          baseUrl: "https://example.invalid",
          model: "fixture",
          sampler: {},
        },
      },
      complete: () => {
        entered.resolve();
        return ResultAsync.fromSafePromise(gate.promise).map(() => ({
          text: "Ready",
          toolCalls: [],
          logprobs: null,
          model: null,
          finishReason: "stop",
        }));
      },
    },
    { id: "stage", source: { kind: "test", text: "chosen" } },
  );
  await entered.promise;
  service.invalidate();
  expect(work.operations.pending()).toBe(true);
  gate.resolve();
  expect((await staging)._unsafeUnwrap().state).toBe("failed");
  expect(work.operations.pending()).toBe(false);
  expect(
    (await loadProposal(storage, "stage"))._unsafeUnwrap().review,
  ).toBeNull();
  storage.close();
});
