import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, okAsync, ResultAsync } from "neverthrow";
import { buildContextPacket } from "../agent/context";
import { createAgentDefaultsStore } from "../agent/defaults";
import { readSession, sessionRecord, sessionRecordId } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { Completion, JsonObject } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import documents from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, loadStory, saveStory } from "../story/store";
import { newStory, parseStory } from "../story/story";
import { loadTopic, type TopicScope, topicRecord } from "./records";
import { firstMessageTitle } from "./scope";
import { createTalk, type TalkModel, topicSessionId } from "./talk";

const fixture = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const model: TalkModel = {
  label: "Local",
  binding: {
    profile: {
      name: "test",
      kind: "generic",
      model: "local",
      baseUrl: "https://example.invalid",
      sampler: {},
    },
  },
};
const answer = (text = "Answer"): Completion => ({
  text,
  finishReason: "stop",
  toolCalls: [],
  logprobs: null,
  model: null,
});
const overloaded = () =>
  errAsync({
    kind: "http" as const,
    url: "https://example.invalid",
    status: 503,
    message: "Overloaded",
  });
const interrupted = () =>
  errAsync({
    kind: "failure" as const,
    operation: "save" as const,
    message: "Interrupted",
    cause: null,
  });
const scope: TopicScope = { kind: "scene", scene: "storm-night" };
const spec = { id: "retry", title: "The lamp", scope, message: "Why leave?" };
const sessionId = topicSessionId(spec.id);

async function setup(adapter: string) {
  const factory = new IDBFactory();
  const open = async () =>
    (await openIndexedDbStorage({ name: "retry", factory }))._unsafeUnwrap();
  let storage: StorageAdapter =
    adapter === "memory" ? createMemoryStorage() : await open();
  (await saveStory(storage, fixture, 1))._unsafeUnwrap();
  (
    await storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    )
  )._unsafeUnwrap();
  const requests: JsonObject[] = [];
  const complete: Complete = (_, request) => {
    requests.push(request.body);
    return okAsync(answer());
  };
  const service = (current: TalkModel | null = model, completion = complete) =>
    createTalk({ storage, model: () => current, complete: completion });
  return {
    get storage() {
      return storage;
    },
    requests,
    service,
    async reopen() {
      if (adapter !== "memory") {
        storage.close();
        storage = await open();
      }
    },
  };
}

for (const adapter of ["memory", "indexeddb"])
  describe(`${adapter} durable discussion retry`, () => {
    for (const later of [false, true])
      for (const boundary of ["question", "run", "step", "attach"])
        for (const committed of [false, true]) {
          test(`${later ? "later" : "first"} send interrupted ${committed ? "after" : "before"} ${boundary} commit`, async () => {
            const env = await setup(adapter);
            if (later)
              (
                await env.service().start({ ...spec, message: "Earlier" })
              )._unsafeUnwrap();
            const batch = env.storage.batch;
            let armed = true;
            env.storage.batch = (writes) => {
              const records = writes.flatMap((w) =>
                "record" in w ? [w.record] : [],
              );
              const at = records.some(
                (r) =>
                  "kind" in r &&
                  r.kind === "message" &&
                  "data" in r &&
                  (r.data as { author?: { kind: string } }).author?.kind ===
                    "model",
              )
                ? "attach"
                : records.some((r) => "kind" in r && r.kind === "step")
                  ? "step"
                  : records.some(
                        (r) =>
                          "kind" in r &&
                          r.kind === "session" &&
                          "data" in r &&
                          (r.data as { next?: string }).next === "model",
                      )
                    ? "run"
                    : records.some((r) => "kind" in r && r.kind === "message")
                      ? "question"
                      : "other";
              if (!armed || at !== boundary) return batch(writes);
              armed = false;
              return committed
                ? batch(writes).andThen(interrupted)
                : interrupted();
            };
            const sent = later
              ? await env.service().send(spec.id, spec.message)
              : await env.service().start(spec);
            expect(sent.isErr()).toBe(true);
            expect(armed).toBe(false);
            env.storage.batch = batch;
            await env.reopen();
            const calls = env.requests.length;
            const reopened = env.service();
            await reopened.load(spec.id);
            expect(env.requests).toHaveLength(calls); // Loading never sends.
            const retry =
              boundary === "question" && !committed
                ? later
                  ? await reopened.send(spec.id, spec.message)
                  : await reopened.start(spec)
                : await reopened.resume(spec.id);
            expect(retry.isOk()).toBe(true);
            const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
            expect(
              log.messages.filter((m) => m.author.kind === "human"),
            ).toHaveLength(1 + Number(later));
            expect(
              log.messages.filter((m) => m.author.kind === "model"),
            ).toHaveLength(1 + Number(later));
            expect(log.topic.pending).toBeUndefined();
            const before = env.requests.length;
            (await reopened.resume(spec.id))._unsafeUnwrap();
            expect(env.requests).toHaveLength(before);
            if (boundary === "attach" || (boundary === "step" && committed))
              expect(before).toBe(calls);
            env.storage.close();
          });
        }

    test("saved context and prompt survive edits, and a finished answer attaches offline", async () => {
      const env = await setup(adapter);
      const packet = (
        await buildContextPacket(env.storage, scope)
      )._unsafeUnwrap();
      const batch = env.storage.batch;
      let fail = true;
      env.storage.batch = (writes) => {
        if (
          fail &&
          writes.some(
            (w) =>
              w.kind === "saveAgentRecord" &&
              w.record.kind === "session" &&
              (w.record.data as { next: string }).next === "model",
          )
        ) {
          fail = false;
          return interrupted();
        }
        return batch(writes);
      };
      expect(
        (
          await env.service().start(spec, {
            edits: {
              context: { packet, text: "Only the writer's chosen context" },
              systemPrompt: {
                text: "The original edited prompt",
                scope: "session",
              },
              model: { name: "chosen", scope: "session" },
              sampler: { value: { temperature: 0.17 }, scope: "session" },
            },
          })
        ).isErr(),
      ).toBe(true);
      env.storage.batch = batch;
      (
        await executeStoryCommand(
          env.storage,
          {
            type: "setPremise",
            premise: "Unrelated newer writing",
          },
          3,
        )
      )._unsafeUnwrap();
      const changedSession = readSession(
        (
          await env.storage.agentRecords.load(sessionRecordId(sessionId))
        )._unsafeUnwrap(),
      )._unsafeUnwrap();
      changedSession.systemPrompt = "A newer session prompt";
      changedSession.messages[0] = {
        role: "system",
        content: changedSession.systemPrompt,
      };
      (
        await env.storage.agentRecords.save(sessionRecord(changedSession))
      )._unsafeUnwrap();
      await env.reopen();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      const request = env.requests[0];
      expect(JSON.stringify(request)).toContain(
        "Only the writer's chosen context",
      );
      expect(JSON.stringify(request)).not.toContain("Unrelated newer writing");
      expect(request?.model).toBe("chosen");
      expect(request?.temperature).toBe(0.17);
      expect(JSON.stringify(request)).toContain("The original edited prompt");
      // Simulate lost attachment before its commit, retaining the finished run.
      const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
      (
        await env.storage.talkRecords.save(
          topicRecord({ ...log.topic, messages: 1, answered: 0 }),
        )
      )._unsafeUnwrap();
      const count = env.requests.length;
      (await env.service(null).resume(spec.id))._unsafeUnwrap();
      expect(env.requests).toHaveLength(count);
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().topic.answered,
      ).toBe(1);
      env.storage.close();
    });

    test("Stop can retry after reopen, rapid activation is exclusive, identical later text is a new question", async () => {
      const env = await setup(adapter);
      const controller = new AbortController();
      // Abort at the model boundary using an abort-aware simulated provider.
      let started = () => {};
      const ready = new Promise<void>((resolve) => {
        started = resolve;
      });
      const paused: Complete = (_p, _r, options) =>
        new ResultAsync(
          new Promise((resolve) => {
            started();
            options?.signal?.addEventListener("abort", () =>
              resolve(
                err({
                  kind: "aborted",
                  url: "https://example.invalid",
                  message: "Stopped",
                }),
              ),
            );
          }),
        );
      const first = env
        .service(model, paused)
        .start(spec, { signal: controller.signal });
      await ready;
      expect((await env.service().start(spec))._unsafeUnwrapErr().kind).toBe(
        "turn_running",
      );
      expect(
        (await env.service().resume(spec.id))._unsafeUnwrapErr().kind,
      ).toBe("turn_running");
      controller.abort();
      expect((await first)._unsafeUnwrap().status).toBe("cancelled");
      await env.reopen();
      expect(
        (await env.service().load(spec.id))._unsafeUnwrap().stop?.reason,
      ).toBe("unanswered");
      (await env.service().resume(spec.id))._unsafeUnwrap();
      (await env.service().send(spec.id, spec.message))._unsafeUnwrap();
      const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
      expect(log.messages.map((m) => m.body)).toEqual([
        spec.message,
        "Answer",
        spec.message,
        "Answer",
      ]);
      expect(log.messages[0]?.id).not.toBe(log.messages[2]?.id);
      env.storage.close();
    });

    for (const testScope of [
      scope,
      { kind: "record", ref: "actor:mara" } as const,
      { kind: "world" } as const,
    ])
      test(`retry refuses removed ${testScope.kind} context before calling the provider`, async () => {
        const env = await setup(adapter);
        const failed: Complete = () => overloaded();
        (
          await env.service(model, failed).start({ ...spec, scope: testScope })
        )._unsafeUnwrap();
        (
          await executeStoryCommand(
            env.storage,
            testScope.kind === "world"
              ? { type: "removeScene", id: "storm-night" }
              : { type: "removeActor", id: "mara" },
            4,
          )
        )._unsafeUnwrap();
        await env.reopen();
        const retried = await env.service().resume(spec.id);
        expect(retried.isErr()).toBe(true);
        expect(env.requests).toHaveLength(0);
        expect(
          (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
        ).toHaveLength(1);
        env.storage.close();
      });

    const passage = {
      kind: "passage",
      scene: "storm-night",
      documentId: "doc-storm-night",
      blockId: "b_storm1",
      quote: "The wind took the shutters first.",
    } as const;

    for (const mode of ["start", "retry", "scene"] as const)
      test(`detaching the document ends only the passage discussion (${mode})`, async () => {
        const retry = mode === "retry";
        const local = mode !== "scene";
        const env = await setup(adapter);
        const tool: Complete = (_, req) => {
          env.requests.push(req.body);
          if (env.requests.length > 1) return okAsync(answer());
          return okAsync({
            ...answer(""),
            toolCalls: [
              {
                id: "unlink",
                type: "function",
                function: {
                  name: "setSceneDocument",
                  arguments: JSON.stringify({
                    id: passage.scene,
                    documentId: null,
                  }),
                },
              },
              {
                id: "skip",
                type: "function",
                function: { name: "list", arguments: "{}" },
              },
            ],
          });
        };
        const start = { ...spec, scope: local ? passage : scope };
        if (retry) {
          (
            await env.service(model, () => overloaded()).start(start)
          )._unsafeUnwrap();
          await env.reopen();
        }
        const service = env.service(model, tool);
        const result = (
          await (retry ? service.resume(spec.id) : service.start(start))
        )._unsafeUnwrap();
        expect(result.status).toBe("done");
        expect(env.requests).toHaveLength(local ? 1 : 2);
        expect(result.log.messages[1]?.calls.map((c) => c.ok)).toEqual([
          true,
          !local,
        ]);
        expect(result.log.messages[1]?.endedByRemoval).toBe(local || undefined);
        await env.reopen();
        (await env.service(null).resume(spec.id))._unsafeUnwrap();
        const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
        expect(log.topic.pending).toBeUndefined();
        expect(log.messages).toHaveLength(2);
        expect(
          (await loadStory(env.storage))
            ._unsafeUnwrap()
            .scenes.find((s) => s.id === passage.scene)?.documentId,
        ).toBeUndefined();
        env.storage.close();
      });

    for (const [id, retry, conflict] of [
      ["member", false, true],
      ["group", true, true],
      ["member", false, false],
    ] as const)
      test(`World tracks the removed ${id} only for a displayed membership (conflict: ${conflict}, retry: ${retry})`, async () => {
        const env = await setup(adapter);
        (
          await saveStory(
            env.storage,
            {
              ...newStory(""),
              timeline: fixture.timeline,
              actors: [
                {
                  id: "member",
                  name: "Private member",
                  kind: "person",
                  notes: "",
                },
                {
                  id: "group",
                  name: "Private group",
                  kind: "organization",
                  notes: "",
                },
              ],
              memberships: [
                {
                  id: "conflict",
                  member: "member",
                  group: "group",
                  since: conflict ? "tide" : "storm",
                  until: conflict ? "storm" : "tide",
                },
              ],
            },
            2,
          )
        )._unsafeUnwrap();
        (
          await env
            .service(model, (_, req) => {
              env.requests.push(req.body);
              return retry ? overloaded() : okAsync(answer());
            })
            .start({ ...spec, scope: { kind: "world" } })
        )._unsafeUnwrap();
        expect(JSON.stringify(env.requests[0]).includes("Private member")).toBe(
          conflict,
        );
        expect(JSON.stringify(env.requests[0]).includes("Private group")).toBe(
          conflict,
        );
        (
          await executeStoryCommand(env.storage, { type: "removeActor", id }, 3)
        )._unsafeUnwrap();
        await env.reopen();
        const attempt = () =>
          retry
            ? env.service().resume(spec.id)
            : env.service().send(spec.id, "Why?");
        if (!conflict) {
          (await attempt())._unsafeUnwrap();
          expect(env.requests).toHaveLength(2);
          env.storage.close();
          return;
        }
        expect((await attempt())._unsafeUnwrapErr().kind).toBe("invalid_scope");
        expect(env.requests).toHaveLength(1);
        (
          await executeStoryCommand(
            env.storage,
            { type: "restoreActor", id },
            4,
          )
        )._unsafeUnwrap();
        (await attempt())._unsafeUnwrap();
        expect(env.requests).toHaveLength(2);
        env.storage.close();
      });

    test("stale passage anchors refuse retry without disclosing saved words", async () => {
      const env = await setup(adapter);
      (
        await env
          .service(model, () => overloaded())
          .start({ ...spec, scope: passage })
      )._unsafeUnwrap();
      const doc = (
        await env.storage.documents.load("doc-storm-night")
      )._unsafeUnwrap();
      (
        await env.storage.documents.save({
          ...doc,
          content: [
            {
              type: "p",
              id: "b_storm1",
              children: [{ text: "Newer writing" }],
            },
          ],
        })
      )._unsafeUnwrap();
      await env.reopen();
      const result = await env.service().resume(spec.id);
      expect(result._unsafeUnwrapErr()).toMatchObject({
        kind: "invalid_scope",
        message: expect.stringContaining("passage"),
      });
      expect(env.requests).toHaveLength(0);
      env.storage.close();
    });

    for (const phase of ["during", "retry", "later", "legacy"] as const)
      test(`a saved tool answer cannot disclose an unlinked character after removal (${phase})`, async () => {
        const env = await setup(adapter);
        const remove = () =>
          executeStoryCommand(
            env.storage,
            { type: "removeActor", id: "ada" },
            4,
          );
        (
          await executeStoryCommand(
            env.storage,
            {
              type: "addActor",
              id: "ada",
              kind: "person",
              name: "Ada",
              notes: "Private oath",
            },
            2,
          )
        )._unsafeUnwrap();
        const batch = env.storage.batch;
        if (phase === "during") {
          env.storage.batch = (writes) => {
            const saved = batch(writes);
            if (
              !writes.some(
                (w) =>
                  w.kind === "saveAgentRecord" &&
                  w.record.kind === "session" &&
                  readSession(w.record)._unsafeUnwrap().messages.at(-1)
                    ?.role === "tool",
              )
            )
              return saved;
            env.storage.batch = batch;
            return saved.map(async (snapshots) => {
              (await remove())._unsafeUnwrap();
              return snapshots;
            });
          };
        }
        const complete: Complete = (_, req) => {
          env.requests.push(req.body);
          if (env.requests.length === 1)
            return okAsync({
              ...answer(""),
              toolCalls: [
                {
                  id: "lookup",
                  type: "function",
                  function: {
                    name: "show",
                    arguments: JSON.stringify({ ref: "actor:ada" }),
                  },
                },
              ],
            });
          return phase === "retry" || phase === "legacy"
            ? overloaded()
            : okAsync(answer());
        };
        const first = await env
          .service(model, complete)
          .start({ ...spec, scope: { kind: "world" } });
        expect(JSON.stringify(env.requests[0])).not.toContain("Private oath");
        if (phase === "during") {
          expect(first.isErr()).toBe(true);
          expect(env.requests).toHaveLength(1);
        } else {
          expect(first._unsafeUnwrap().status).toBe(
            phase === "later" ? "done" : "stopped",
          );
          expect(JSON.stringify(env.requests[1])).toContain("Private oath");
          (await remove())._unsafeUnwrap();
        }
        if (phase === "legacy") {
          const session = readSession(
            (
              await env.storage.agentRecords.load(sessionRecordId(sessionId))
            )._unsafeUnwrap(),
          )._unsafeUnwrap();
          delete session.toolSources;
          (
            await env.storage.agentRecords.save(sessionRecord(session))
          )._unsafeUnwrap();
        }
        await env.reopen();
        const before = env.requests.length;
        const refused =
          phase === "later"
            ? await env.service().send(spec.id, "Why?")
            : await env.service().resume(spec.id);
        expect(refused.isErr()).toBe(true);
        expect(env.requests).toHaveLength(before);
        (
          await executeStoryCommand(
            env.storage,
            { type: "restoreActor", id: "ada" },
            5,
          )
        )._unsafeUnwrap();
        if (phase === "later") {
          const original = (
            await loadTopic(env.storage, spec.id)
          )._unsafeUnwrap();
          expect(original.messages).toHaveLength(2);
          expect(original.topic.pending).toBeUndefined();
          (await env.service().send(spec.id, "Why?"))._unsafeUnwrap();
        } else (await env.service().resume(spec.id))._unsafeUnwrap();
        expect(env.requests).toHaveLength(before + 1);
        expect(JSON.stringify(env.requests.at(-1))).toContain("Private oath");
        env.storage.close();
      });

    for (const [toolName, id, subject] of [
      ["removeFact", fixture.facts[0]?.id, false],
      ["removeFact", fixture.facts[0]?.id, true],
      ["removeActor", "mara", false],
    ] as const)
      test(`a ${subject ? "record" : "world"} discussion's ${toolName} finishes without replaying removed writing`, async () => {
        const env = await setup(adapter);
        let calls = 0;
        const tool: Complete = () =>
          okAsync(
            calls++ === 0
              ? {
                  ...answer(""),
                  toolCalls: [
                    {
                      id: "remove",
                      type: "function",
                      function: {
                        name: toolName,
                        arguments: JSON.stringify({ id }),
                      },
                    },
                    {
                      id: "later",
                      type: "function",
                      function: { name: "list", arguments: "{}" },
                    },
                  ],
                }
              : answer("Finished"),
          );
        const continues = toolName === "removeFact" && !subject;
        const result = (
          await env.service(model, tool).start({
            ...spec,
            scope: subject
              ? { kind: "record", ref: `fact:${id}` }
              : { kind: "world" },
          })
        )._unsafeUnwrap();
        expect(result.status).toBe("done");
        expect(result.log.messages[1]?.calls.map((c) => c.ok)).toEqual([
          true,
          continues,
        ]);
        expect(calls).toBe(continues ? 2 : 1);
        await env.reopen();
        (await env.service(null).resume(spec.id))._unsafeUnwrap();
        const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
        expect(log.messages).toHaveLength(2);
        expect(log.topic.pending).toBeUndefined();
        if (continues)
          (await env.service().send(spec.id, "Continue"))._unsafeUnwrap();
        env.storage.close();
      });

    test("a folded record follows the active target even with unrelated Trash", async () => {
      const env = await setup(adapter);
      const original = (await loadStory(env.storage))._unsafeUnwrap();
      (
        await saveStory(
          env.storage,
          {
            ...original,
            aliases: [{ kind: "actor", from: "old", to: "mara" }],
          },
          10,
        )
      )._unsafeUnwrap();
      (
        await env
          .service()
          .start({ ...spec, scope: { kind: "record", ref: "actor:old" } })
      )._unsafeUnwrap();
      const stored = (await loadStory(env.storage))._unsafeUnwrap();
      (
        await saveStory(
          env.storage,
          {
            ...stored,
            actors: stored.actors.filter((a) => a.id !== "mara"),
            aliases: [
              ...stored.aliases,
              { kind: "actor", from: "mara", to: "ivo" },
            ],
            trash: [{ kind: "document", id: "other" }],
          },
          11,
        )
      )._unsafeUnwrap();
      (await env.service().send(spec.id, "Again"))._unsafeUnwrap();
      expect(env.requests).toHaveLength(2);
      (
        await executeStoryCommand(
          env.storage,
          { type: "removeActor", id: "ivo" },
          12,
        )
      )._unsafeUnwrap();
      expect((await env.service().send(spec.id, "Hidden")).isErr()).toBe(true);
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
      ).toHaveLength(4);
      env.storage.close();
    });

    test("a changed passage refuses first and later messages before saving either", async () => {
      const env = await setup(adapter);
      (await env.service().start({ ...spec, scope: passage }))._unsafeUnwrap();
      const doc = (
        await env.storage.documents.load(passage.documentId)
      )._unsafeUnwrap();
      (
        await env.storage.documents.save({ ...doc, content: [] })
      )._unsafeUnwrap();
      expect((await env.service().send(spec.id, "New")).isErr()).toBe(true);
      expect(
        (
          await env.service().start({ ...spec, id: "new", scope: passage })
        ).isErr(),
      ).toBe(true);
      expect((await loadTopic(env.storage, "new")).isErr()).toBe(true);
      const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
      expect(log.messages).toHaveLength(2);
      expect(log.topic.pending).toBeUndefined();
      expect(env.requests).toHaveLength(1);
      env.storage.close();
    });
    test("removed context prevents paused tools from running, and restoring it permits recovery", async () => {
      const env = await setup(adapter);
      // Pause after saving tool calls, before executing any, by using the runner event boundary.
      const batch = env.storage.batch;
      let fail = true;
      env.storage.batch = (writes) => {
        if (
          fail &&
          writes.some(
            (w) => w.kind === "saveAgentRecord" && w.record.kind === "step",
          )
        ) {
          fail = false;
          return batch(writes).andThen(interrupted);
        }
        return batch(writes);
      };
      const tool: Complete = () =>
        okAsync({
          ...answer(""),
          toolCalls: [
            {
              id: "rename",
              type: "function",
              function: {
                name: "updateActor",
                arguments: JSON.stringify({
                  id: "mara",
                  name: "Provider suggestion",
                }),
              },
            },
          ],
        });
      expect((await env.service(model, tool).start(spec)).isErr()).toBe(true);
      env.storage.batch = batch;
      (
        await executeStoryCommand(
          env.storage,
          { type: "removeActor", id: "mara" },
          4,
        )
      )._unsafeUnwrap();
      await env.reopen();
      expect((await env.service().resume(spec.id)).isErr()).toBe(true);
      expect(env.requests).toHaveLength(0);
      expect(
        (await loadStory(env.storage))
          ._unsafeUnwrap()
          .actors.find((a) => a.id === "mara")?.name,
      ).toBe("Mara");
      (
        await executeStoryCommand(
          env.storage,
          { type: "restoreActor", id: "mara" },
          5,
        )
      )._unsafeUnwrap();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(
        (await loadStory(env.storage))
          ._unsafeUnwrap()
          .actors.find((a) => a.id === "mara")?.name,
      ).toBe("Provider suggestion");
      expect(env.requests).toHaveLength(1);
      env.storage.close();
    });

    test("unrelated edits and unrelated Trash do not invalidate saved context", async () => {
      const env = await setup(adapter);
      (
        await executeStoryCommand(
          env.storage,
          {
            type: "addActor",
            id: "unrelated",
            name: "Unrelated",
            kind: "person",
            notes: "Private",
          },
          2,
        )
      )._unsafeUnwrap();
      (
        await env.service(model, () => overloaded()).start(spec)
      )._unsafeUnwrap();
      (
        await executeStoryCommand(
          env.storage,
          { type: "removeActor", id: "unrelated" },
          3,
        )
      )._unsafeUnwrap();
      (
        await executeStoryCommand(
          env.storage,
          { type: "updateActor", id: "ivo", notes: "A newer unrelated field" },
          4,
        )
      )._unsafeUnwrap();
      await env.reopen();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(env.requests).toHaveLength(1);
      expect(JSON.stringify(env.requests)).not.toContain(
        "A newer unrelated field",
      );
      env.storage.close();
    });

    test("Stop discards a late provider answer and retry uses the original message", async () => {
      const env = await setup(adapter);
      const controller = new AbortController();
      const late: Complete = () => {
        controller.abort();
        return okAsync(answer("Late answer"));
      };
      const stopped = (
        await env
          .service(model, late)
          .start(spec, { signal: controller.signal })
      )._unsafeUnwrap();
      expect(stopped.status).toBe("cancelled");
      expect(stopped.stop?.reason).toBe("unanswered");
      await env.reopen();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(
        (await loadTopic(env.storage, spec.id))
          ._unsafeUnwrap()
          .messages.map((m) => m.body),
      ).toEqual([spec.message, "Answer"]);
      env.storage.close();
    });

    test("an older stopped session remains readable and explicitly resumable", async () => {
      const env = await setup(adapter);
      (
        await env.service(model, () => overloaded()).start(spec)
      )._unsafeUnwrap();
      const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
      const { pending: _pending, ...topic } = log.topic;
      (await env.storage.talkRecords.save(topicRecord(topic)))._unsafeUnwrap();
      const session = readSession(
        (
          await env.storage.agentRecords.load(sessionRecordId(sessionId))
        )._unsafeUnwrap(),
      )._unsafeUnwrap();
      delete session.runs[0]?.messageId;
      (
        await env.storage.agentRecords.save(sessionRecord(session))
      )._unsafeUnwrap();
      await env.reopen();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
      ).toHaveLength(2);
      env.storage.close();
    });
  });

for (const adapter of ["memory", "indexeddb"]) {
  test(`${adapter}: a failed first save refreshes generated context while preserving authored session edits`, async () => {
    const env = await setup(adapter);
    const savedDefaults = createAgentDefaultsStore(
      { getItem: () => null, setItem: () => {} },
      "test",
    );
    const service = () =>
      createTalk({
        storage: env.storage,
        defaults: savedDefaults,
        model: () => model,
        complete: (_, request) => {
          env.requests.push(request.body);
          return okAsync(answer());
        },
      });
    const preview = (await service().nextTurn(spec.id, spec))._unsafeUnwrap();
    const batch = env.storage.batch;
    env.storage.batch = (writes) =>
      writes.some((w) => w.kind === "saveTalkRecord")
        ? interrupted()
        : batch(writes);
    expect(
      (
        await service().start(spec, {
          edits: {
            systemPrompt: {
              text: `Authored prefix\n${preview.systemPrompt}\nAuthored suffix`,
              scope: "session",
            },
            model: { name: "chosen-model", scope: "session" },
            sampler: { value: { temperature: 0.72 }, scope: "session" },
          },
        })
      ).isErr(),
    ).toBe(true);
    env.storage.batch = batch;
    expect((await loadTopic(env.storage, spec.id)).isErr()).toBe(true);
    await env.reopen();
    const changed = {
      ...spec,
      title: "Changed question 日本語",
      message: "Changed first question",
    };
    const next = (await service().nextTurn(spec.id, changed))._unsafeUnwrap();
    expect(next.systemPrompt).toStartWith("Authored prefix\n");
    expect(next.systemPrompt).toEndWith("\nAuthored suffix");
    expect(next.systemPrompt).toContain(
      'Its topic is "Changed question 日本語"',
    );
    expect(next.systemPrompt).not.toContain('Its topic is "The lamp"');
    expect(next.model).toBe("chosen-model");
    expect(next.sampler).toEqual({ temperature: 0.72 });
    (await service().start(changed))._unsafeUnwrap();
    const history = JSON.stringify(env.requests);
    expect(history).toContain("Changed question 日本語");
    expect(history).not.toContain('Its topic is "The lamp"');
    expect(savedDefaults.get("test", "plan").systemPrompt).not.toContain(
      "# This talk page",
    );
    const before = readSession(
      (
        await env.storage.agentRecords.load(sessionRecordId(sessionId))
      )._unsafeUnwrap(),
    )._unsafeUnwrap();
    (await service().rename(spec.id, "Rename after answer"))._unsafeUnwrap();
    const after = readSession(
      (
        await env.storage.agentRecords.load(sessionRecordId(sessionId))
      )._unsafeUnwrap(),
    )._unsafeUnwrap();
    expect(after).toEqual(before);
    expect(
      (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
    ).toHaveLength(2);
    env.storage.close();
  });
}

test("first-message titles collapse whitespace and keep whole Unicode graphemes", () => {
  expect(firstMessageTitle("  \n\t　")).toBe("");
  expect(firstMessageTitle(" 日本語　 🧑🏽‍🚀 \n é ")).toBe("日本語 🧑🏽‍🚀 é");
  expect(firstMessageTitle("🧑🏽‍🚀".repeat(73))).toBe(
    `${"🧑🏽‍🚀".repeat(71)}…`,
  );
  expect(firstMessageTitle("é".repeat(72))).toBe("é".repeat(72));
});
