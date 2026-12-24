import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { loadProposal, proposalRecord } from "~/agent/proposals";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { executeStoryCommand, loadStory } from "~/story/store";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import { createBible } from "./bible";
import { seedReview } from "./story-review-fixtures";
import { createStoryReviews } from "./story-reviews";
import { createReviewWork } from "./work-guards";

const deferred = () => Promise.withResolvers<void>();
const interrupted = () =>
  errAsync(failure({ operation: "save" }, new Error("interrupted write")));

for (const adapter of ["memory", "indexeddb"] as const) {
  async function fixture(lostAcknowledgement = false) {
    const factory = new IDBFactory();
    const memory = createMemoryStorage();
    const open = () =>
      adapter === "memory"
        ? okAsync(memory)
        : openIndexedDbStorage({ name: "review-reconnect", factory });
    const first = (await open())._unsafeUnwrap();
    const proposal = await seedReview(first);
    const entered = deferred(),
      resume = deferred();
    let attempts = 0,
      commits = 0,
      failAgain = false,
      outage = false;
    let scope = "world:main",
      version = "main",
      active = true;
    let onReopen = async (_db: StorageAdapter): Promise<void> => {};
    const connection = createStorageConnection(
      {
        ...first,
        close: () => {
          if (adapter === "indexeddb") first.close();
        },
        batch: (writes) => {
          attempts++;
          if (!lostAcknowledgement) return interrupted();
          return first.batch(writes).andThen(() => {
            commits++;
            return interrupted();
          });
        },
      },
      () => {
        entered.resolve();
        return ResultAsync.fromSafePromise(resume.promise)
          .andThen(open)
          .andThen((db) =>
            ResultAsync.fromSafePromise(onReopen(db)).map(() => db),
          )
          .map((db) => ({
            ...db,
            close: () => {
              if (adapter === "indexeddb") db.close();
            },
            storyRecords: {
              ...db.storyRecords,
              list: () =>
                outage
                  ? errAsync(
                      failure(
                        { operation: "list", collection: "storyRecords" },
                        "still down",
                      ),
                    )
                  : db.storyRecords.list(),
            },
            batch: (writes) => {
              attempts++;
              return failAgain
                ? interrupted()
                : db.batch(writes).map((result) => {
                    commits++;
                    return result;
                  });
            },
          }));
      },
    );
    const bible = createBible(createConnectedStorage(connection, false));
    await bible.refresh();
    const storage = bible.storage;
    const work = createReviewWork();
    const service = createStoryReviews({
      storage,
      work,
      readOnly: false,
      scope: () => scope,
      active: () => active,
      version: () => okAsync(version),
    });
    const handle = service.open(proposal.id);
    await handle.ready;
    return {
      storage,
      bible,
      service,
      work,
      handle,
      proposal,
      entered,
      resume,
      attempts: () => attempts,
      commits: () => commits,
      changeScope: () => {
        scope = "world:other";
      },
      changeVersion: () => {
        version = "other";
      },
      suspend: () => {
        active = false;
      },
      failAgain: (fail: boolean) => {
        failAgain = fail;
      },
      outage: (down: boolean) => {
        outage = down;
      },
      onReopen: (change: typeof onReopen) => {
        onReopen = change;
      },
      async inspect() {
        const db = (await open())._unsafeUnwrap();
        const dump = (await db.dump())._unsafeUnwrap();
        if (adapter === "indexeddb") db.close();
        return dump;
      },
      close() {
        handle.close();
        connection.close();
      },
    };
  }

  for (const choice of ["accept", "decline"] as const) {
    for (const boundary of [
      "valid",
      "close",
      "scope",
      "version",
      "invalidate",
      "suspend",
      "proposal",
    ] as const)
      test(`${adapter}: reconnect rechecks ${boundary} before retrying ${choice}`, async () => {
        const f = await fixture();
        const run = f.handle[choice]();
        await f.entered.promise;
        if (boundary === "close") f.handle.close();
        if (boundary === "scope") f.changeScope();
        if (boundary === "version") f.changeVersion();
        if (boundary === "invalidate") f.service.invalidate();
        if (boundary === "suspend") f.suspend();
        const replacement =
          boundary === "proposal"
            ? await seedReview(createMemoryStorage(), "Bea")
            : null;
        if (replacement)
          f.onReopen(async (db) => {
            (
              await db.agentRecords.save(proposalRecord(replacement))
            )._unsafeUnwrap();
          });
        expect(f.work.operations.pending()).toBe(true);
        if (boundary === "close" || boundary === "invalidate")
          expect(f.work.open.pending()).toBe(false);
        f.resume.resolve();
        expect((await run).isOk()).toBe(boundary === "valid");
        const saved = (
          await loadProposal(f.storage, f.proposal.id)
        )._unsafeUnwrap();
        expect(saved.state).toBe(
          boundary === "valid"
            ? choice === "accept"
              ? "applied"
              : "declined"
            : "pending",
        );
        if (replacement) expect(saved).toEqual(replacement);
        expect(
          (await loadStory(f.storage))
            ._unsafeUnwrap()
            .actors.map((a) => a.name),
        ).toEqual(boundary === "valid" && choice === "accept" ? ["Ada"] : []);
        expect(f.bible.state.get()).toMatchObject({
          kind: "ready",
          story: {
            actors:
              boundary === "valid" && choice === "accept"
                ? [{ name: "Ada" }]
                : [],
          },
        });
        expect(f.attempts()).toBe(boundary === "valid" ? 2 : 1);
        expect(f.commits()).toBe(boundary === "valid" ? 1 : 0);
        expect(f.work.operations.pending()).toBe(false);
        expect(f.service.inventory.get().proposals[0]).toEqual(saved);
        if (boundary === "proposal" || boundary === "version") {
          expect(f.handle.state.get().failed).toBe(true);
          expect(f.handle.state.get().message).toContain("reopen");
        }
        f.close();
      });

    for (const boundary of ["valid", "close", "scope"] as const)
      test(`${adapter}: ${choice} reconciles a real committed batch with a lost acknowledgement (${boundary})`, async () => {
        const f = await fixture(true);
        const run = f.handle[choice]();
        await f.entered.promise;
        // The first batch really committed, rather than failing before write.
        const committed = await f.inspect();
        expect(
          committed.agentRecords.find((r) => r.kind === "proposal")?.data,
        ).toMatchObject({
          state: choice === "accept" ? "applied" : "declined",
        });
        expect(f.commits()).toBe(1);
        if (boundary === "close") f.handle.close();
        if (boundary === "scope") f.changeScope();
        f.resume.resolve();
        expect((await run).isOk()).toBe(boundary === "valid");
        expect(await f.inspect()).toEqual(committed);
        await loadStory(f.storage);
        expect(f.bible.state.get()).toMatchObject({
          kind: "ready",
          story: { actors: choice === "accept" ? [{ name: "Ada" }] : [] },
        });
        expect(f.attempts()).toBe(1);
        expect(f.commits()).toBe(1);
        expect(f.work.operations.pending()).toBe(false);
        expect(f.service.inventory.get().proposals[0]?.state).toBe(
          choice === "accept" ? "applied" : "declined",
        );
        const reopened = f.service.open(f.proposal.id);
        await reopened.ready;
        expect((await reopened[choice]()).isOk()).toBe(true);
        expect(await f.inspect()).toEqual(committed);
        reopened.close();
        f.close();
      });

    test(`${adapter}: a second ${choice} failure stays visible and allows a deliberate retry`, async () => {
      const f = await fixture();
      f.failAgain(true);
      const run = f.handle[choice]();
      await f.entered.promise;
      f.resume.resolve();
      expect((await run).isErr()).toBe(true);
      expect(f.attempts()).toBe(2);
      expect(f.commits()).toBe(0);
      expect(f.work.operations.pending()).toBe(false);
      expect(f.handle.state.get().message).toContain("This may not be saved");
      expect(f.handle.state.get().failed).toBe(true);
      expect(f.service.inventory.get().proposals[0]?.state).toBe("pending");
      expect((await loadStory(f.storage))._unsafeUnwrap().actors).toHaveLength(
        0,
      );
      f.failAgain(false);
      expect((await f.handle[choice]()).isOk()).toBe(true);
      const committed = await f.inspect();
      expect((await f.handle[choice]()).isOk()).toBe(true);
      expect(await f.inspect()).toEqual(committed);
      expect(f.commits()).toBe(1);
      expect(f.handle.state.get().failed).toBe(false);
      f.close();
    });
  }

  test(`${adapter}: deliberate reconciliation refreshes the Bible after a committed acceptance and two-failure outage`, async () => {
    const f = await fixture(true);
    f.outage(true);
    const failedRead = Promise.withResolvers<void>();
    const unsubscribe = f.bible.error.subscribe(() => {
      if (f.bible.error.get()) failedRead.resolve();
    });
    const accepting = f.handle.accept();
    await f.entered.promise;
    f.resume.resolve();
    expect((await accepting).isErr()).toBe(true);
    await failedRead.promise;
    expect(f.bible.state.get()).toMatchObject({
      kind: "ready",
      story: { actors: [] },
    });
    expect(f.bible.error.get()).toContain("couldn’t read it");
    expect(f.handle.state.get().message).toContain("This may not be saved");
    expect(f.attempts()).toBe(1);
    expect(f.commits()).toBe(1);
    const committed = await f.inspect();
    f.outage(false);
    expect((await f.handle.accept()).isOk()).toBe(true);
    expect(f.bible.state.get()).toMatchObject({
      kind: "ready",
      story: { actors: [{ name: "Ada" }] },
    });
    expect(f.bible.error.get()).toBeNull();
    expect(f.handle.state.get().failed).toBe(false);
    expect(f.service.inventory.get().proposals[0]?.state).toBe("applied");
    expect(await f.inspect()).toEqual(committed);
    expect(f.attempts()).toBe(1);
    expect(f.commits()).toBe(1);
    expect(f.work.operations.pending()).toBe(false);
    unsubscribe();
    f.close();
  });

  test(`${adapter}: a target changed during reopen refuses acceptance and preserves the writer's record`, async () => {
    const f = await fixture();
    const run = f.handle.accept();
    await f.entered.promise;
    f.onReopen(async (db) => {
      (
        await executeStoryCommand(db, {
          type: "addActor",
          id: "person",
          kind: "person",
          name: "Writer",
          notes: "Newer work",
        })
      )._unsafeUnwrap();
    });
    f.resume.resolve();
    expect((await run).isErr()).toBe(true);
    expect(
      (await loadStory(f.storage))._unsafeUnwrap().actors.map((a) => a.name),
    ).toEqual(["Writer"]);
    expect(
      (await loadProposal(f.storage, f.proposal.id))._unsafeUnwrap().state,
    ).toBe("pending");
    expect(f.attempts()).toBe(1);
    f.close();
  });

  test(`${adapter}: the original writer queue stays held across reconnect and its retry`, async () => {
    const f = await fixture();
    const accepting = f.handle.accept();
    await f.entered.promise;
    let settled = false;
    const editing = executeStoryCommand(f.storage, {
      type: "updateActor",
      id: "person",
      notes: "Queued after acceptance",
    }).map((value) => {
      settled = true;
      return value;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(f.work.operations.pending()).toBe(true);
    f.resume.resolve();
    expect((await accepting).isOk()).toBe(true);
    expect((await editing).isOk()).toBe(true);
    const story = (await loadStory(f.storage))._unsafeUnwrap();
    expect(story.actors.map((a) => [a.name, a.notes])).toEqual([
      ["Ada", "Queued after acceptance"],
    ]);
    expect(f.work.operations.pending()).toBe(false);
    f.close();
  });

  test(`${adapter}: reconciling a committed acceptance preserves an edit made during reopen`, async () => {
    const f = await fixture(true);
    const accepting = f.handle.accept();
    await f.entered.promise;
    f.onReopen(async (db) => {
      (
        await executeStoryCommand(db, {
          type: "updateActor",
          id: "person",
          name: "Writer renamed",
          notes: "Newer work",
        })
      )._unsafeUnwrap();
    });
    f.resume.resolve();
    expect((await accepting).isOk()).toBe(true);
    expect(
      (await loadStory(f.storage))
        ._unsafeUnwrap()
        .actors.map((a) => [a.name, a.notes]),
    ).toEqual([["Writer renamed", "Newer work"]]);
    expect(f.bible.state.get()).toMatchObject({
      kind: "ready",
      story: { actors: [{ name: "Writer renamed", notes: "Newer work" }] },
    });
    expect(f.attempts()).toBe(1);
    expect(f.commits()).toBe(1);
    f.close();
  });
}
