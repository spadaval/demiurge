import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { BackendProfile, Completion, ToolCall } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import {
  executeStoryCommand,
  loadStory,
  loadStoryIdentities,
  updateStory,
} from "../story/store";
import { createConnectedStorage } from "../workspace/connected-storage";
import { createStorageConnection } from "../workspace/connection";
import {
  createProposalService,
  loadProposal,
  type Proposal,
  proposalRecord,
  readProposal,
} from "./proposals";
import type { Complete } from "./runner";

const profile: BackendProfile = {
  name: "simulation",
  kind: "generic",
  baseUrl: "https://example.invalid",
  model: "fixture",
  sampler: {},
};
const answer = (...toolCalls: ToolCall[]): Completion => ({
  text: toolCalls.length ? "" : "Ready.",
  toolCalls,
  logprobs: null,
  model: null,
  finishReason: toolCalls.length ? "tool_calls" : "stop",
});
const call = (id: string, name: string, args: object): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const phases = [
  "start",
  "request",
  "collected",
  "next request",
  "pending",
  "failed",
  "cancelled",
  "oversized",
] as const;
type Phase = (typeof phases)[number];
const matches = (p: Proposal, phase: Phase) => {
  if (phase === "start") return p.state === "collecting" && !p.steps.length;
  if (phase === "request" || phase === "next request")
    return (
      p.state === "collecting" &&
      p.steps.length === (phase === "request" ? 1 : 2) &&
      JSON.stringify(p.steps.at(-1)?.response) === '{"pending":true}'
    );
  if (phase === "collected")
    return (
      p.state === "collecting" &&
      p.steps.length === 1 &&
      p.steps[0]?.answers.length === 2
    );
  if (phase === "oversized")
    return p.state === "failed" && !!p.reason?.includes("too large");
  return p.state === phase;
};
const interrupted = () =>
  errAsync(failure({ operation: "save" }, "lost storage acknowledgement"));

for (const adapter of ["memory", "indexeddb"] as const) {
  async function fixture(phase: Phase, lostAcknowledgement: boolean) {
    const factory = new IDBFactory();
    const memory = createMemoryStorage();
    const open = () =>
      adapter === "memory"
        ? okAsync(memory)
        : openIndexedDbStorage({ name: "stage-reconnect", factory });
    const first = (await open())._unsafeUnwrap();
    (
      await executeStoryCommand(first, {
        type: "addScene",
        id: "scene",
        title: "Original scene",
        summary: "",
      })
    )._unsafeUnwrap();
    const doc = {
      id: "prose",
      title: "Scene",
      content: [
        {
          id: "paragraph",
          type: "p",
          children: [{ text: "Three original words" }],
        },
      ],
      updatedAt: 1,
    };
    (await first.documents.save(doc))._unsafeUnwrap();
    (
      await executeStoryCommand(first, {
        type: "setSceneDocument",
        id: "scene",
        documentId: doc.id,
      })
    )._unsafeUnwrap();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const controller = new AbortController();
    const writes: Proposal[] = [];
    let injected = false;
    let predecessor: Proposal | undefined;
    let successor: Proposal | undefined;
    let reopened: StorageAdapter | undefined;
    let requests = 0;
    let paused = false;
    let commits = 0;
    const wrap = (db: StorageAdapter): StorageAdapter => ({
      ...db,
      close: () => {
        if (adapter === "indexeddb") db.close();
      },
      batch: (batch) => {
        const record = batch.find(
          (w) => w.kind === "saveAgentRecord" && w.record.kind === "proposal",
        );
        if (record?.kind !== "saveAgentRecord") return db.batch(batch);
        const p = readProposal(record.record)._unsafeUnwrap();
        writes.push(structuredClone(p));
        const commit = () =>
          db.batch(batch).map((result) => {
            commits++;
            return result;
          });
        if (injected || !matches(p, phase)) return commit();
        injected = true;
        successor = structuredClone(p);
        return db.agentRecords
          .load(record.record.id)
          .map((old): Proposal | undefined => readProposal(old)._unsafeUnwrap())
          .orElse((e) =>
            e.kind === "not_found" ? okAsync(undefined) : errAsync(e),
          )
          .andThen((old) => {
            predecessor = old;
            return lostAcknowledgement
              ? commit().andThen(interrupted)
              : interrupted();
          });
      },
    });
    const connection = createStorageConnection(wrap(first), () => {
      entered.resolve();
      return ResultAsync.fromSafePromise(resume.promise)
        .andThen(open)
        .map((db) => {
          reopened = db;
          return wrap(db);
        });
    });
    const storage = createConnectedStorage(connection, false);
    const complete: Complete = () => {
      requests++;
      if (phase === "failed")
        return errAsync({
          kind: "network",
          url: profile.baseUrl,
          message: "Provider failed",
          cause: undefined,
        });
      if (phase === "cancelled") {
        controller.abort();
        return okAsync(answer());
      }
      if (phase === "oversized")
        return okAsync({ ...answer(), text: "x".repeat(2_000_000) });
      return okAsync(
        requests === 1
          ? answer(
              call("query", "show", { ref: "scene:scene" }),
              call("create", "addActor", {
                id: "person",
                name: "Ada",
                kind: "person",
                notes: "",
              }),
            )
          : answer(),
      );
    };
    const service = createProposalService({
      storage,
      binding: { profile },
      complete,
      now: () => 10,
    });
    return {
      storage,
      service,
      controller,
      pause: () => {
        paused = true;
      },
      entered,
      resume,
      writes,
      requests: () => requests,
      commits: () => commits,
      predecessor: () => predecessor,
      successor: () => {
        if (!successor) throw new Error("Missing failed transition");
        return successor;
      },
      async raw() {
        const db = (await open())._unsafeUnwrap();
        return db;
      },
      stage: (exclusive = true) =>
        service.stage(
          {
            id: "run",
            exclusive,
            source: { kind: "test", text: "Selected source" },
            offered: ["show", "addActor"],
          },
          { signal: controller.signal, shouldPause: () => paused },
        ),
      close: () => {
        connection.close();
        reopened?.close();
      },
    };
  }

  for (const phase of phases)
    for (const lost of [false, true])
      test(`${adapter}: ${phase} keeps its exact transition after ${lost ? "lost acknowledgement" : "failed write"}`, async () => {
        const f = await fixture(phase, lost);
        const staging = f.stage();
        await f.entered.promise;
        const expected = structuredClone(f.successor());
        const db = await f.raw();
        const saved = await loadProposal(db, "run");
        expect(saved.isOk() ? saved.value : undefined).toEqual(
          lost ? expected : f.predecessor(),
        );
        if (adapter === "indexeddb") db.close();
        f.resume.resolve();
        const result = await staging;
        if (phase === "oversized") {
          expect(result._unsafeUnwrapErr()).toMatchObject({
            message: expect.stringContaining("too large"),
          });
        } else {
          const p = result._unsafeUnwrap();
          expect(p.state).toBe(
            phase === "failed" || phase === "cancelled" ? phase : "pending",
          );
          expect(p.snapshot.scenes[0]?.title).toBe("Original scene");
          expect(p.documents).toEqual([]);
          if (p.state === "pending") {
            expect(p.calls).toHaveLength(1);
            expect(p.steps).toHaveLength(2);
            expect(p.steps[0]?.answers[0]?.content).toContain("(3 words)");
          }
          expect(
            (await loadProposal(f.storage, "run"))._unsafeUnwrap(),
          ).toEqual(p);
        }
        const attempts = f.writes.filter((p) => matches(p, phase));
        expect(attempts).toEqual(lost ? [expected] : [expected, expected]);
        expect(f.requests()).toBe(
          ["failed", "cancelled", "oversized"].includes(phase) ? 1 : 2,
        );
        expect(f.commits()).toBe(
          ["failed", "cancelled", "oversized"].includes(phase) ? 3 : 5,
        );
        expect((await loadStory(f.storage))._unsafeUnwrap().actors).toEqual([]);
        f.close();
      });

  for (const phase of phases)
    for (const lost of [false, true])
      test(`${adapter}: ${phase} rejects a changed same-ID ${lost ? "successor" : "predecessor"}`, async () => {
        const f = await fixture(phase, lost);
        const staging = f.stage();
        await f.entered.promise;
        const db = await f.raw();
        const replacement = structuredClone(
          lost ? f.successor() : (f.predecessor() ?? f.successor()),
        );
        replacement.reason = "Other writer's record, same ID and clock";
        (
          await db.agentRecords.save(proposalRecord(replacement))
        )._unsafeUnwrap();
        if (adapter === "indexeddb") db.close();
        const requests = f.requests(),
          commits = f.commits();
        f.resume.resolve();
        expect((await staging).isErr()).toBe(true);
        expect((await loadProposal(f.storage, "run"))._unsafeUnwrap()).toEqual(
          replacement,
        );
        expect(f.requests()).toBe(requests);
        expect(f.commits()).toBe(commits);
        f.close();
      });

  for (const lost of [false, true]) {
    test(`${adapter}: non-exclusive start refuses a same-key record moved to another session (${lost})`, async () => {
      const f = await fixture("start", lost);
      const staging = f.stage(false);
      await f.entered.promise;
      const db = await f.raw();
      const replacement = {
        ...proposalRecord(f.successor()),
        sessionId: "other-session",
      };
      (await db.agentRecords.save(replacement))._unsafeUnwrap();
      if (adapter === "indexeddb") db.close();
      f.resume.resolve();
      expect((await staging).isErr()).toBe(true);
      expect(
        (await f.storage.agentRecords.load(replacement.id))._unsafeUnwrap(),
      ).toEqual(replacement);
      expect(f.requests()).toBe(0);
      expect(f.commits()).toBe(lost ? 1 : 0);
      f.close();
    });

    test(`${adapter}: a non-exclusive start also reconciles its own record (${lost})`, async () => {
      const f = await fixture("start", lost);
      const staging = f.stage(false);
      await f.entered.promise;
      f.resume.resolve();
      expect((await staging)._unsafeUnwrap().state).toBe("pending");
      expect(f.requests()).toBe(2);
      expect(f.commits()).toBe(5);
      f.close();
    });

    test(`${adapter}: start keeps frozen story, identities and prose across reopen (${lost})`, async () => {
      const f = await fixture("start", lost);
      const staging = f.stage();
      await f.entered.promise;
      const expected = structuredClone(f.successor());
      const db = await f.raw();
      (
        await updateStory(db, (story) => okAsync({ ...story, scenes: [] }))
      )._unsafeUnwrap();
      (
        await executeStoryCommand(db, {
          type: "addScene",
          id: "scene",
          title: "Newer title",
          summary: "",
        })
      )._unsafeUnwrap();
      expect((await loadStoryIdentities(db))._unsafeUnwrap()).not.toEqual(
        expected.generations,
      );
      (
        await db.documents.save({
          id: "prose",
          title: "Changed",
          content: [],
          updatedAt: 2,
        })
      )._unsafeUnwrap();
      if (adapter === "indexeddb") db.close();
      f.resume.resolve();
      const p = (await staging)._unsafeUnwrap();
      expect(p.snapshot).toEqual(expected.snapshot);
      expect(p.generations).toEqual(expected.generations);
      expect(p.steps[0]?.answers[0]?.content).toContain("(3 words)");
      expect(
        (await loadStory(f.storage))._unsafeUnwrap().scenes[0]?.title,
      ).toBe("Newer title");
      f.close();
    });

    test(`${adapter}: exclusive start refuses another saved blocker during reopen (${lost})`, async () => {
      const f = await fixture("start", lost);
      const staging = f.stage();
      await f.entered.promise;
      const db = await f.raw();
      const other = { ...f.successor(), id: "other" };
      (await db.agentRecords.save(proposalRecord(other)))._unsafeUnwrap();
      if (adapter === "indexeddb") db.close();
      f.resume.resolve();
      expect((await staging).isErr()).toBe(true);
      expect(f.requests()).toBe(0);
      f.close();
    });

    test(`${adapter}: staging retains its writer queue through reopen (${lost})`, async () => {
      const f = await fixture("start", lost);
      const staging = f.stage();
      await f.entered.promise;
      let edited = false;
      const editing = executeStoryCommand(f.storage, {
        type: "updateScene",
        id: "scene",
        title: "Queued title",
      }).map((value) => {
        edited = true;
        return value;
      });
      await Promise.resolve();
      expect(edited).toBe(false);
      expect(f.requests()).toBe(0);
      f.resume.resolve();
      const p = (await staging)._unsafeUnwrap();
      expect((await editing).isOk()).toBe(true);
      expect(p.snapshot.scenes[0]?.title).toBe("Original scene");
      expect(
        (await loadStory(f.storage))._unsafeUnwrap().scenes[0]?.title,
      ).toBe("Queued title");
      f.close();
    });

    for (const phase of ["start", "request", "collected", "pending"] as const)
      for (const halt of ["Stop", "Pause"] as const)
        test(`${adapter}: ${halt} during ${phase} reconnect is retained (${lost})`, async () => {
          const f = await fixture(phase, lost);
          const staging = f.stage();
          await f.entered.promise;
          if (halt === "Stop") f.controller.abort();
          else f.pause();
          f.resume.resolve();
          const p = (await staging)._unsafeUnwrap();
          // Stop before publication cancels; an already committed pending review
          // remains available rather than rewriting or undoing that publication.
          expect(p.state).toBe(
            phase === "pending" && lost
              ? "pending"
              : halt === "Stop"
                ? "cancelled"
                : "failed",
          );
          expect(
            (await loadProposal(f.storage, "run"))._unsafeUnwrap(),
          ).toEqual(p);
          expect(f.requests()).toBe(
            phase === "start" || phase === "request"
              ? 0
              : phase === "collected"
                ? 1
                : 2,
          );
          f.close();
        });
  }
}
