import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, okAsync, ResultAsync } from "neverthrow";
import { buildContextPacket } from "../agent/context";
import { readSession, sessionRecord, sessionRecordId } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { Completion, JsonObject } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import documents from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, loadStory, saveStory } from "../story/store";
import { parseStory } from "../story/story";
import { loadTopic, type TopicScope, topicRecord } from "./records";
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
        const failed: Complete = () =>
          errAsync({
            kind: "http",
            url: "https://example.invalid",
            status: 503,
            message: "Overloaded",
          });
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

    test("stale passage anchors refuse retry without disclosing saved words", async () => {
      const env = await setup(adapter);
      const passage: TopicScope = {
        kind: "passage",
        scene: "storm-night",
        documentId: "doc-storm-night",
        blockId: "b_storm1",
        quote: "The wind took the shutters first.",
      };
      (
        await env
          .service(model, () =>
            errAsync({
              kind: "http",
              url: "https://example.invalid",
              status: 503,
              message: "Overloaded",
            }),
          )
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
        await env
          .service(model, () =>
            errAsync({
              kind: "http",
              url: "https://example.invalid",
              status: 503,
              message: "Overloaded",
            }),
          )
          .start(spec)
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
        await env
          .service(model, () =>
            errAsync({
              kind: "http",
              url: "https://example.invalid",
              status: 503,
              message: "Overloaded",
            }),
          )
          .start(spec)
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
