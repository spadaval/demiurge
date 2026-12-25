import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { buildContextPacket } from "../agent/context";
import { createAgentDefaultsStore } from "../agent/defaults";
import { loadSessionLog } from "../agent/records";
import { type Complete, createAgentRunner } from "../agent/runner";
import type { Completion, JsonObject } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import documents from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, loadStory, saveStory } from "../story/store";
import { parseStory } from "../story/story";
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
                  : records.some((r) => "kind" in r && r.kind === "run")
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
            (w) => w.kind === "saveAgentRecord" && w.record.kind === "run",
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
      (
        await createAgentRunner({
          storage: env.storage,
          bindings: { plan: model.binding, prose: model.binding },
        }).configure(sessionId, { systemPrompt: "A newer session prompt" })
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
      test(`a failed question goes again after what its ${testScope.kind} shows went to Trash`, async () => {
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
        (await env.service().resume(spec.id))._unsafeUnwrap();
        expect(env.requests).toHaveLength(1);
        expect(
          (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
        ).toHaveLength(2);
        // The next one says what became of it.
        (await env.service().send(spec.id, "And now?"))._unsafeUnwrap();
        const last = JSON.stringify(
          (env.requests.at(-1)?.messages as unknown[]).at(-1),
        );
        expect(last).toContain("Went to Trash: ");
        expect(last.includes("is in Trash, or was part of")).toBe(
          testScope.kind === "record",
        );
        env.storage.close();
      });

    const passage = {
      kind: "passage",
      scene: "storm-night",
      documentId: "doc-storm-night",
      blockId: "b_storm1",
      quote: "The wind took the shutters first.",
    } as const;

    for (const mode of ["start", "retry"] as const)
      test(`removing the scene doesn't end the discussion of its passage (${mode})`, async () => {
        const retry = mode === "retry";
        const env = await setup(adapter);
        const tool: Complete = (_, req) => {
          env.requests.push(req.body);
          if (env.requests.length > 1) return okAsync(answer());
          return okAsync({
            ...answer(""),
            toolCalls: [
              {
                id: "remove",
                type: "function",
                function: {
                  name: "remove",
                  arguments: JSON.stringify({
                    refs: [`scene:${passage.scene}`],
                  }),
                },
              },
              {
                id: "skip",
                type: "function",
                function: { name: "search", arguments: "{}" },
              },
            ],
          });
        };
        const start = { ...spec, scope: passage };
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
        expect(env.requests).toHaveLength(2);
        expect(result.log.messages[1]).toMatchObject({
          body: "Answer",
          calls: [{ ok: true }, { ok: true }],
        });
        expect(result.log.messages[1]?.endedByRemoval).toBeUndefined();
        await env.reopen();
        (await env.service(null).resume(spec.id))._unsafeUnwrap();
        const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
        expect(log.topic.pending).toBeUndefined();
        expect(log.messages).toHaveLength(2);
        expect(
          (await loadStory(env.storage))
            ._unsafeUnwrap()
            .trash?.some(({ id }) => id === passage.scene),
        ).toBe(true);
        env.storage.close();
      });

    test("a question about a passage goes again after the passage was rewritten", async () => {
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
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(env.requests).toHaveLength(1);
      env.storage.close();
    });

    for (const phase of ["during", "retry", "later"] as const)
      test(`a character read before going to Trash can't be read again (${phase})`, async () => {
        const env = await setup(adapter);
        const remove = async () =>
          (
            await executeStoryCommand(
              env.storage,
              { type: "removeActor", id: "ada" },
              4,
            )
          )._unsafeUnwrap();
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
        const reading = (id: string) => ({
          ...answer(""),
          toolCalls: [
            {
              id,
              type: "function" as const,
              function: {
                name: "read",
                arguments: JSON.stringify({ refs: ["actor:ada"] }),
              },
            },
          ],
        });
        let failed = false;
        const complete: Complete = (_, req) => {
          env.requests.push(req.body);
          const said = JSON.stringify(req.body.messages);
          if (!said.includes('"first"')) return okAsync(reading("first"));
          if (phase === "retry" && !failed) {
            failed = true;
            return overloaded();
          }
          if (phase === "later" && !said.includes("Why?"))
            return okAsync(answer());
          if (said.includes('"again"')) return okAsync(answer());
          return new ResultAsync(
            (async () => {
              if (phase === "during") await remove();
              return ok(reading("again"));
            })(),
          );
        };
        const service = () => env.service(model, complete);
        const first = (
          await service().start({ ...spec, scope: { kind: "world" } })
        )._unsafeUnwrap();
        if (phase !== "during") {
          expect(first.status).toBe(phase === "later" ? "done" : "stopped");
          await remove();
          await env.reopen();
          (phase === "later"
            ? await service().send(spec.id, "Why?")
            : await service().resume(spec.id)
          )._unsafeUnwrap();
        }
        const results = (
          env.requests.at(-1)?.messages as { role: string; content: string }[]
        ).filter(({ role }) => role === "tool");
        expect(results).toHaveLength(2);
        expect(results[0]?.content).toContain("Private oath");
        expect(results[1]?.content).not.toContain("Private oath");
        expect(
          (await loadTopic(env.storage, spec.id))._unsafeUnwrap().topic.pending,
        ).toBeUndefined();
        env.storage.close();
      });

    for (const [kind, id, subject] of [
      ["fact", fixture.facts[0]?.id, false],
      ["fact", fixture.facts[0]?.id, true],
      ["actor", "mara", false],
    ] as const)
      test(`a ${subject ? "record" : "world"} discussion that removes its ${kind} goes on`, async () => {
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
                        name: "remove",
                        arguments: JSON.stringify({ refs: [`${kind}:${id}`] }),
                      },
                    },
                    {
                      id: "later",
                      type: "function",
                      function: { name: "search", arguments: "{}" },
                    },
                  ],
                }
              : answer("Finished"),
          );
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
          true,
        ]);
        expect(calls).toBe(2);
        await env.reopen();
        (await env.service(null).resume(spec.id))._unsafeUnwrap();
        const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
        expect(log.messages).toHaveLength(2);
        expect(log.topic.pending).toBeUndefined();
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
      (await env.service().send(spec.id, "Hidden"))._unsafeUnwrap();
      expect(JSON.stringify(env.requests.at(-1))).toContain(
        "(actor:ivo) is in Trash",
      );
      env.storage.close();
    });

    test("a rewritten passage refuses a new discussion, and the one it has goes on", async () => {
      const env = await setup(adapter);
      (await env.service().start({ ...spec, scope: passage }))._unsafeUnwrap();
      const doc = (
        await env.storage.documents.load(passage.documentId)
      )._unsafeUnwrap();
      (
        await env.storage.documents.save({ ...doc, content: [] })
      )._unsafeUnwrap();
      (await env.service().send(spec.id, "New"))._unsafeUnwrap();
      const sent = JSON.stringify(env.requests.at(-1));
      expect(sent).toContain("now says something else");
      expect(
        (
          await env.service().start({ ...spec, id: "new", scope: passage })
        ).isErr(),
      ).toBe(true);
      expect((await loadTopic(env.storage, "new")).isErr()).toBe(true);
      const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
      expect(log.messages).toHaveLength(4);
      expect(log.topic.pending).toBeUndefined();
      expect(env.requests).toHaveLength(2);
      env.storage.close();
    });
    test("a call the page closed on doesn't change what went to Trash since", async () => {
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
                name: "write",
                arguments: JSON.stringify({
                  actors: [{ ref: "actor:mara", name: "Provider suggestion" }],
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
      const resumed = (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(resumed.log.messages[1]?.calls).toMatchObject([{ ok: false }]);
      expect(env.requests).toHaveLength(1);
      expect(
        (await loadStory(env.storage))
          ._unsafeUnwrap()
          .actors.find((a) => a.id === "mara")?.name,
      ).toBe("Mara");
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
    const before = (
      await loadSessionLog(env.storage, sessionId)
    )._unsafeUnwrap();
    (await service().rename(spec.id, "Rename after answer"))._unsafeUnwrap();
    const after = (
      await loadSessionLog(env.storage, sessionId)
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
  const rest = "Then put them in the world, and say who they were before that.";
  expect(firstMessageTitle(`The bells ring from below. ${rest}`)).toBe(
    "The bells ring from below",
  );
  expect(firstMessageTitle(`Who rings the bells? ${rest}`)).toBe(
    "Who rings the bells?",
  );
  expect(firstMessageTitle(`No. And ${"on ".repeat(40)}`)).toEndWith("…");
});
