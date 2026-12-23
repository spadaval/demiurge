import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, okAsync, ResultAsync } from "neverthrow";
import { buildContextPacket, packetText } from "../agent/context";
import { loadSessionLog, readSession, sessionRecord } from "../agent/records";
import type { Complete } from "../agent/runner";
import type { ScratchpadScope } from "../agent/scope";
import { draft, Repository } from "../history/repository";
import type { Completion } from "../llm/types";
import {
  openIndexedDbStorage,
  openRevisionStorage,
} from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { exportWorld, importWorld } from "../storage/world-file";
import { SCRATCHPAD_ID } from "../story/scratchpad-id";
import { addScratchpadDocument } from "../story/store";
import { loadTopic, readTopic, topicRecord } from "./records";
import {
  agentScope,
  discussionSubject,
  parseTarget,
  sameScope,
  targetScope,
} from "./scope";
import {
  createTalk,
  profilePrompt,
  type TalkModel,
  topicSessionId,
} from "./talk";

const scope: ScratchpadScope = {
  kind: "scratchpad",
  choice: "selection",
  excerpt: "CHOSEN\nPASSAGE",
};
const whole: ScratchpadScope = {
  kind: "scratchpad",
  choice: "whole-page",
  excerpt: "OUTSIDE CHOSEN\nPASSAGE",
};
const spec = {
  id: "excerpt",
  title: "What works?",
  message: "Question",
  scope,
};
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
const answer = (): Completion => ({
  text: "ANSWER",
  toolCalls: [],
  finishReason: "stop",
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
const content = (text: string) => [
  { type: "p", id: "p", children: [{ text }] },
];
async function setup(adapter: string) {
  const factory = new IDBFactory();
  const open = async () =>
    (await openIndexedDbStorage({ name: "excerpt", factory }))._unsafeUnwrap();
  let storage: StorageAdapter =
    adapter === "memory" ? createMemoryStorage() : await open();
  (
    await addScratchpadDocument(storage, {
      id: SCRATCHPAD_ID,
      purpose: "world-scratchpad",
      title: "Pad",
      content: content(whole.excerpt),
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const requests: string[] = [];
  const complete: Complete = (_, request) => {
    requests.push(JSON.stringify(request));
    return okAsync(answer());
  };
  return {
    factory,
    get storage() {
      return storage;
    },
    requests,
    service: (completion = complete) =>
      createTalk({ storage, model: () => model, complete: completion }),
    async reopen() {
      if (adapter !== "memory") {
        storage.close();
        storage = await open();
      }
    },
  };
}

for (const adapter of ["memory", "indexeddb"])
  describe(`${adapter} explicit Scratchpad discussions`, () => {
    test("a failed editor save blocks live context but not a frozen excerpt", async () => {
      const env = await setup(adapter);
      let saves = 0;
      const talk = createTalk({
        storage: env.storage,
        model: () => model,
        complete: () => okAsync(answer()),
        beforeContext: async () => {
          saves++;
          return err({ kind: "invalid_scope", message: "Unsaved writing" });
        },
      });
      (await talk.nextTurn(spec.id, spec))._unsafeUnwrap();
      (await talk.start(spec))._unsafeUnwrap();
      (await talk.load(spec.id))._unsafeUnwrap();
      (await talk.nextTurn(spec.id))._unsafeUnwrap();
      (await talk.send(spec.id, "One more question"))._unsafeUnwrap();
      expect(saves).toBe(0);
      expect(
        (
          await talk.start({ ...spec, id: "live", scope: { kind: "world" } })
        ).isErr(),
      ).toBe(true);
      expect(saves).toBe(1);
      env.storage.close();
    });

    test("a different excerpt cannot supply history or an unattached answer", async () => {
      const env = await setup(adapter);
      const talk = env.service();
      (await talk.start(spec))._unsafeUnwrap();
      const original = (await loadTopic(env.storage, spec.id))._unsafeUnwrap()
        .topic;
      (await talk.send(spec.id, "Second question"))._unsafeUnwrap();
      // Simulate a topic restored before its corresponding agent session arrives.
      const mixed = { ...original, scope: whole };
      (await env.storage.talkRecords.save(topicRecord(mixed)))._unsafeUnwrap();
      expect((await talk.load(spec.id)).isErr()).toBe(true);
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().topic,
      ).toEqual(mixed);
      env.storage.close();
    });

    test("a fresh excerpt excludes an earlier whole-page thread and keeps its exact text after editing, reload and import", async () => {
      const env = await setup(adapter);
      const talk = env.service();
      (
        await talk.start({ ...spec, id: "whole", scope: whole })
      )._unsafeUnwrap();
      const selected = (await talk.start(spec))._unsafeUnwrap();
      const first = env.requests.at(-1) ?? "";
      expect(first).toContain("CHOSEN");
      expect(first).not.toContain("OUTSIDE");
      expect(first).not.toContain("ANSWER");
      expect(selected.log.topic.version).toBe(2);
      const doc = (
        await env.storage.documents.load(SCRATCHPAD_ID)
      )._unsafeUnwrap();
      (
        await env.storage.documents.save({
          ...doc,
          content: content("NEW PAD CONTENT"),
          updatedAt: 3,
        })
      )._unsafeUnwrap();
      await env.reopen();
      const reopened = env.service();
      const count = env.requests.length;
      const loaded = (await reopened.load(spec.id))._unsafeUnwrap();
      expect(loaded.topic.scope).toEqual(scope);
      expect(env.requests).toHaveLength(count);
      const preview = (await reopened.nextTurn(spec.id))._unsafeUnwrap();
      expect(preview.history.map((m) => m.role)).toEqual(["user", "assistant"]);
      expect(JSON.stringify(preview.history)).toContain("ANSWER");
      expect(JSON.stringify(preview)).not.toContain("OUTSIDE");
      expect(JSON.stringify(preview)).not.toContain("NEW PAD CONTENT");
      (await reopened.send(spec.id, "Continue"))._unsafeUnwrap();
      expect(env.requests.at(-1)).toContain("ANSWER");
      expect(env.requests.at(-1)).not.toContain("OUTSIDE");
      expect(env.requests.at(-1)).not.toContain("NEW PAD CONTENT");
      const log = (
        await loadSessionLog(env.storage, topicSessionId(spec.id))
      )._unsafeUnwrap();
      expect(log.session.version).toBe(2);
      expect(log.session.approveMutations).toBe(false);
      expect(
        log.session.runs.every((r) => sameScope(r.context.scope, scope)),
      ).toBe(true);
      expect(JSON.stringify(log)).not.toContain("OUTSIDE");
      expect(JSON.stringify(log)).not.toContain("NEW PAD CONTENT");
      const stripped = profilePrompt(
        log.session.systemPrompt,
        log.session.systemPrompt,
        scope,
      )._unsafeUnwrap();
      expect(stripped).not.toContain(scope.excerpt);
      expect(stripped).not.toContain("# This talk page");
      const file = (await exportWorld(env.storage))._unsafeUnwrap();
      expect(JSON.parse(file).version).toBe(6);
      const copy = createMemoryStorage();
      (await importWorld(copy, file))._unsafeUnwrap();
      expect(
        (await loadTopic(copy, spec.id))._unsafeUnwrap().topic.scope,
      ).toEqual(scope);
      const copied = createTalk({
        storage: copy,
        model: () => model,
        complete: (_, request) => {
          expect(JSON.stringify(request)).not.toContain("NEW PAD CONTENT");
          expect(JSON.stringify(request)).not.toContain("OUTSIDE");
          return okAsync(answer());
        },
      });
      (await copied.send(spec.id, "Imported reply"))._unsafeUnwrap();
      // Removing the source document cannot expand or revoke the already chosen excerpt.
      (await copy.documents.delete(SCRATCHPAD_ID))._unsafeUnwrap();
      expect(
        packetText((await buildContextPacket(copy, scope))._unsafeUnwrap()),
      ).toContain(scope.excerpt);
      env.storage.close();
    });

    for (const later of [false, true])
      for (const boundary of ["question", "run", "step", "attach"])
        for (const committed of [false, true])
          test(`${later ? "later" : "first"} send interrupted ${committed ? "after" : "before"} ${boundary} commit retains only the chosen excerpt`, async () => {
            const env = await setup(adapter);
            if (later) (await env.service().start(spec))._unsafeUnwrap();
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
            const result = later
              ? await env.service().send(spec.id, spec.message)
              : await env.service().start(spec);
            expect(result.isErr()).toBe(true);
            expect(armed).toBe(false);
            env.storage.batch = batch;
            const doc = (
              await env.storage.documents.load(SCRATCHPAD_ID)
            )._unsafeUnwrap();
            (
              await env.storage.documents.save({
                ...doc,
                content: content("LATER PRIVATE WRITING"),
                updatedAt: 4,
              })
            )._unsafeUnwrap();
            await env.reopen();
            const talk = env.service();
            const count = env.requests.length;
            await talk.load(spec.id);
            expect(env.requests).toHaveLength(count);
            const retry =
              boundary === "question" && !committed
                ? later
                  ? await talk.send(spec.id, spec.message)
                  : await talk.start(spec)
                : await talk.resume(spec.id);
            expect(retry.isOk()).toBe(true);
            const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
            expect(
              log.messages.filter((m) => m.author.kind === "human"),
            ).toHaveLength(1 + Number(later));
            expect(
              log.messages.filter((m) => m.author.kind === "model"),
            ).toHaveLength(1 + Number(later));
            expect(log.topic.pending).toBeUndefined();
            for (const text of [
              env.requests.join(),
              JSON.stringify(
                (
                  await loadSessionLog(env.storage, topicSessionId(spec.id))
                )._unsafeUnwrap(),
              ),
            ]) {
              expect(text).not.toContain("OUTSIDE");
              expect(text).not.toContain("LATER PRIVATE WRITING");
            }
            const done = env.requests.length;
            (await talk.resume(spec.id))._unsafeUnwrap();
            expect(env.requests).toHaveLength(done);
            env.storage.close();
          });

    test("Stop during a reply allows continued typing and retries the same excerpt after reload", async () => {
      const env = await setup(adapter);
      const controller = new AbortController();
      let started!: () => void;
      const ready = new Promise<void>((resolve) => {
        started = resolve;
      });
      const complete: Complete = (_, request, options) =>
        new ResultAsync(
          (async () => {
            env.requests.push(JSON.stringify(request));
            started();
            await new Promise<void>((resolve) =>
              options?.signal?.addEventListener("abort", () => resolve(), {
                once: true,
              }),
            );
            return okAsync(answer());
          })(),
        );
      const running = env
        .service(complete)
        .start(spec, { signal: controller.signal });
      await ready;
      const doc = (
        await env.storage.documents.load(SCRATCHPAD_ID)
      )._unsafeUnwrap();
      (
        await env.storage.documents.save({
          ...doc,
          content: content("TYPING DURING RESPONSE"),
          updatedAt: 3,
        })
      )._unsafeUnwrap();
      controller.abort();
      await running;
      await env.reopen();
      (await env.service().resume(spec.id))._unsafeUnwrap();
      expect(env.requests.join()).not.toContain("OUTSIDE");
      expect(env.requests.join()).not.toContain("TYPING DURING RESPONSE");
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().topic.scope,
      ).toEqual(scope);
      env.storage.close();
    });

    test("history preview includes ordinary tool calls and results without reading the pad", async () => {
      const env = await setup(adapter);
      let calls = 0;
      const talk = env.service((_, request) => {
        env.requests.push(JSON.stringify(request));
        return okAsync(
          calls++ === 0
            ? {
                ...answer(),
                text: "",
                toolCalls: [
                  {
                    id: "change",
                    type: "function",
                    function: {
                      name: "setPremise",
                      arguments: JSON.stringify({
                        premise: "EXPLICIT TOOL CHANGE",
                      }),
                    },
                  },
                ],
              }
            : answer(),
        );
      });
      const result = (await talk.start(spec))._unsafeUnwrap();
      expect(result.status).toBe("done");
      const next = (await talk.nextTurn(spec.id))._unsafeUnwrap();
      expect(next.history.some((m) => m.role === "tool")).toBe(true);
      expect(JSON.stringify(next.history)).toContain("EXPLICIT TOOL CHANGE");
      expect(JSON.stringify(next.history)).not.toContain("OUTSIDE");
      expect(env.requests).toHaveLength(2);
      expect(env.requests.join()).not.toContain("OUTSIDE");
      expect(
        packetText(
          (
            await buildContextPacket(env.storage, { kind: "world" })
          )._unsafeUnwrap(),
        ),
      ).not.toContain("CHOSEN");
      env.storage.close();
    });

    test("reader and send guards reject borrowed scopes, versions and a different saved excerpt", async () => {
      const env = await setup(adapter);
      const talk = env.service();
      (await talk.start(spec))._unsafeUnwrap();
      const log = (
        await loadSessionLog(env.storage, topicSessionId(spec.id))
      )._unsafeUnwrap();
      const topic = (await loadTopic(env.storage, spec.id))._unsafeUnwrap()
        .topic;
      expect(readTopic(topicRecord({ ...topic, version: 1 })).isErr()).toBe(
        true,
      );
      expect(
        readSession(sessionRecord({ ...log.session, version: 1 })).isErr(),
      ).toBe(true);
      expect(
        readSession(
          sessionRecord({
            ...log.session,
            runs: log.session.runs.map((r) => ({
              ...r,
              context: { ...r.context, scope: whole },
            })),
          }),
        ).isErr(),
      ).toBe(true);
      (
        await env.storage.agentRecords.save(
          sessionRecord({ ...log.session, scope: whole, runs: [] }),
        )
      )._unsafeUnwrap();
      expect((await talk.nextTurn(spec.id)).isErr()).toBe(true);
      expect((await talk.send(spec.id, "Wrong history")).isErr()).toBe(true);
      expect(env.requests).toHaveLength(1);
      (
        await env.storage.agentRecords.save(sessionRecord(log.session))
      )._unsafeUnwrap();
      const packet = (
        await buildContextPacket(env.storage, whole)
      )._unsafeUnwrap();
      expect(
        (
          await talk.send(spec.id, "Wrong packet", {
            edits: { context: { packet, text: packetText(packet) } },
          })
        ).isErr(),
      ).toBe(true);
      expect(env.requests).toHaveLength(1);
      expect(
        (await loadTopic(env.storage, spec.id))._unsafeUnwrap().messages,
      ).toHaveLength(2);
      env.storage.close();
    });
  });

test("Scratchpad routes and document IDs never supply a discussion excerpt", () => {
  const target = parseTarget(discussionSubject(scope));
  expect(target).toEqual({ kind: "scratchpad" });
  expect(target && targetScope(target)).toBeNull();
  expect(parseTarget(SCRATCHPAD_ID)).toBeNull();
  expect(agentScope(scope)).toEqual(scope);
  expect(sameScope(scope, whole)).toBe(false);
});

test("Versions restores the saved excerpt and its history alongside earlier Scratchpad writing", async () => {
  const env = await setup("indexeddb");
  const store = (
    await openRevisionStorage({ name: "excerpt", factory: env.factory })
  )._unsafeUnwrap();
  const repo = new Repository(store, env.storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  (await env.service().start(spec))._unsafeUnwrap();
  const first = (await repo.checkpoint())._unsafeUnwrap();
  const original = draft(first.catalog).head;
  const doc = (await env.storage.documents.load(SCRATCHPAD_ID))._unsafeUnwrap();
  (
    await env.storage.documents.save({
      ...doc,
      content: content("NEW VERSION WRITING"),
      updatedAt: 4,
    })
  )._unsafeUnwrap();
  (await env.service().send(spec.id, "Later version question"))._unsafeUnwrap();
  const later = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
  expect(later.messages).toHaveLength(4);
  const second = (await repo.checkpoint())._unsafeUnwrap();
  const restored = (
    await repo.checkout({
      ...second,
      action: { kind: "restore", oid: original },
    })
  )._unsafeUnwrap();
  // Opening it records the answers its session holds, and the later one is no
  // part of the topic this version has.
  (await env.service().load(spec.id))._unsafeUnwrap();
  const log = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
  expect(log.topic.scope).toEqual(scope);
  expect(log.messages).toHaveLength(2);
  const next = (await env.service().nextTurn(spec.id))._unsafeUnwrap();
  expect(JSON.stringify(next)).not.toContain("NEW VERSION WRITING");
  expect(JSON.stringify(next)).not.toContain("Later version question");
  expect(JSON.stringify(next)).not.toContain("OUTSIDE");
  expect(packetText(next.packet)).toContain(scope.excerpt);
  (
    await env.service().send(spec.id, "Continue restored excerpt")
  )._unsafeUnwrap();
  expect(env.requests.at(-1)).not.toContain("OUTSIDE");
  expect(env.requests.at(-1)).not.toContain("Later version question");
  expect(env.requests.at(-1)).toContain(spec.message);
  const continued = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
  expect(continued.messages.map(({ body }) => body).slice(2)).toEqual([
    "Continue restored excerpt",
    expect.any(String),
  ]);
  expect(continued.topic.session).not.toBe(later.topic.session);

  // The later version still has its own turns, and its session goes on.
  const third = (await repo.checkpoint())._unsafeUnwrap();
  expect(draft(third.catalog).head).not.toBe(draft(restored.catalog).head);
  (
    await repo.checkout({
      ...third,
      action: { kind: "restore", oid: draft(second.catalog).head },
    })
  )._unsafeUnwrap();
  (await env.service().send(spec.id, "Back to the later one"))._unsafeUnwrap();
  expect(env.requests.at(-1)).toContain("Later version question");
  expect(env.requests.at(-1)).not.toContain("Continue restored excerpt");
  const back = (await loadTopic(env.storage, spec.id))._unsafeUnwrap();
  expect(back.topic.session).toBe(later.topic.session);
  expect(back.messages).toHaveLength(6);
  env.storage.close();
  store.close();
});
