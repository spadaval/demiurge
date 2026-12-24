import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { ResultAsync } from "neverthrow";
import { loadProposal } from "~/agent/proposals";
import { listSessions } from "~/agent/records";
import { createAgentRunner } from "~/agent/runner";
import type { BackendProfile, Fetch, ToolCall } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StoredDocument } from "~/storage/types";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "~/story/scratchpad-id";
import {
  addScratchpadDocument,
  executeStoryCommand,
  loadScratchpad,
  loadStory,
  transactStory,
} from "~/story/store";
import { createStore } from "~/workspace/store";
import { createScratchpadProcess } from "./scratchpad-process";
import { createStoryReviews } from "./story-reviews";
import { createReviewWork } from "./work-guards";

const profile: BackendProfile = {
  name: "agent",
  model: "configured-agent",
  baseUrl: "https://example.invalid",
  kind: "generic",
  sampler: { temperature: 0.2, max_tokens: 1000 },
};
const call = (id: string, name: string, args: object): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const calls = [
  call("person", "addActor", {
    id: "ivo",
    name: "Ivo",
    kind: "person",
    notes: "",
  }),
  call("group", "addActor", {
    id: "guild",
    name: "Guild",
    kind: "organization",
    notes: "",
  }),
  call("link", "addMembership", {
    id: "member",
    member: "ivo",
    group: "guild",
  }),
  call("drive", "addDrive", {
    id: "escape",
    actorId: "ivo",
    want: "Leave",
    stakes: "Freedom",
    method: "Sneak",
  }),
  call("fact", "addFact", {
    id: "secret",
    text: "Ivo wants to leave.",
    about: ["actor:ivo", "drive:escape"],
  }),
];
const response = (tools: ToolCall[] = []) =>
  Response.json({
    choices: [
      {
        message: {
          role: "assistant",
          content: tools.length ? "" : "Ready",
          tool_calls: tools,
        },
        finish_reason: tools.length ? "tool_calls" : "stop",
      },
    ],
  });
const choice = (text = "SELECTED ONLY") => ({
  kind: "Scratchpad selection" as const,
  text,
  valid: () => true,
});
for (const adapter of ["memory", "indexeddb"]) {
  async function fixture(fetch: Fetch) {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: crypto.randomUUID(),
              factory: new IDBFactory(),
            })
          )._unsafeUnwrap();
    const work = createReviewWork();
    const reviews = createStoryReviews({
      storage,
      work,
      readOnly: false,
      scope: () => "world:main",
      active: () => true,
    });
    const profiles = createStore<BackendProfile | null>(
      structuredClone(profile),
    );
    const process = () =>
      createScratchpadProcess({
        reviews,
        profile: profiles,
        readOnly: false,
        fetch,
      });
    return { storage, work, reviews, profiles, process };
  }
  test(`${adapter}: Process confirms immutable input, stages links, and accepts once offline`, async () => {
    const requests: string[] = [];
    const f = await fixture(async (_url, init) => {
      requests.push(String(init.body));
      return response(
        requests.length === 1
          ? calls.slice(0, 2)
          : requests.length === 2
            ? calls.slice(2)
            : [],
      );
    });
    const sourceDocument: StoredDocument = {
      id: SCRATCHPAD_ID,
      purpose: SCRATCHPAD_PURPOSE,
      title: "World Scratchpad",
      content: [
        {
          type: "p",
          id: "pad",
          children: [{ text: "UNSELECTED SELECTED ONLY" }],
        },
      ],
      updatedAt: 1,
    };
    (await addScratchpadDocument(f.storage, sourceDocument))._unsafeUnwrap();
    const producer = f.process();
    const selected = choice();
    const preview = producer.prepare(selected)._unsafeUnwrap();
    expect(requests).toHaveLength(0);
    const expected = JSON.stringify(preview.request.body);
    preview.request.body.model = "wrong";
    preview.request.body.messages = [];
    preview.source.text = "UNSELECTED";
    preview.profile.model = "wrong";
    preview.offered.push("removeActor");
    f.profiles.set({ ...profile, model: "later-model" });
    selected.text = "UNSELECTED";
    await preview.start();
    expect(requests).toHaveLength(3);
    expect(requests[0]).toBe(expected);
    expect(requests.join()).not.toContain("UNSELECTED");
    expect(requests.join()).not.toContain("later-model");
    expect((await loadStory(f.storage))._unsafeUnwrap().actors).toHaveLength(0);
    const id = producer.state.get().review;
    if (!id) throw Error("No proposal");
    const saved = (await loadProposal(f.storage, id))._unsafeUnwrap();
    expect(saved.calls).toHaveLength(5);
    expect(saved.source.text).toBe("SELECTED ONLY");
    expect((await listSessions(f.storage))._unsafeUnwrap()).toHaveLength(0);
    const second = f.process().prepare(choice())._unsafeUnwrap();
    await second.start();
    expect(requests).toHaveLength(3);
    f.profiles.set(null);
    const laterWriting = {
      ...sourceDocument,
      content: [
        {
          type: "p",
          id: "pad",
          children: [{ text: "UNSELECTED SELECTED ONLY and later writing" }],
        },
      ],
      updatedAt: 2,
    };
    (await f.storage.documents.save(laterWriting))._unsafeUnwrap();
    const review = f.reviews.open(id);
    await review.ready;
    expect((await review.accept()).isOk()).toBe(true);
    expect((await review.accept()).isOk()).toBe(true);
    expect((await loadStory(f.storage))._unsafeUnwrap().actors).toHaveLength(2);
    expect((await loadScratchpad(f.storage))._unsafeUnwrap()).toEqual(
      laterWriting,
    );
    review.close();
    expect(f.work.operations.pending()).toBe(false);
    f.storage.close();
  });

  test(`${adapter}: Process finds the Helios the world has and corrects a dash-written ref`, async () => {
    const bodies: string[] = [];
    const turns = [
      [call("look", "list", { kind: "actor" })],
      [
        call("read", "show", { ref: "actor:helios" }),
        call("scene", "show", { ref: "scene:storm" }),
      ],
      [
        call("place", "addEntity", {
          id: "lighthouse",
          name: "The Lighthouse",
          kind: "place",
          notes: "",
        }),
        call("dash", "addFact", {
          id: "lamp",
          text: "Helios tends the lamp.",
          about: ["actor-helios", "entity-lighthouse"],
        }),
      ],
      [
        call("colon", "addFact", {
          id: "lamp",
          text: "Helios tends the lamp.",
          about: ["actor:helios", "entity:lighthouse"],
        }),
        call("update", "updateActor", {
          id: "helios",
          notes: "Keeps the light. Afraid of the dark.",
        }),
      ],
    ];
    const f = await fixture(async (_url, init) => {
      bodies.push(String(init.body));
      return response(turns[bodies.length - 1]);
    });
    for (const command of [
      {
        type: "addActor",
        id: "helios",
        name: "Helios",
        kind: "person",
        notes: "Keeps the light.",
      },
      { type: "addScene", id: "storm", title: "The storm", summary: "" },
    ] as const)
      (await executeStoryCommand(f.storage, command))._unsafeUnwrap();
    for (const [id, set] of [
      [
        "article",
        {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "helios" },
          documentId: "article",
        },
      ],
      ["prose", { type: "setSceneDocument", id: "storm", documentId: "prose" }],
    ] as const) {
      (
        await f.storage.documents.save({
          id,
          title: id,
          content: [{ type: "p", id, children: [{ text: `PRIVATE ${id}` }] }],
          updatedAt: 1,
        })
      )._unsafeUnwrap();
      (await executeStoryCommand(f.storage, set))._unsafeUnwrap();
    }
    (
      await addScratchpadDocument(f.storage, {
        id: SCRATCHPAD_ID,
        purpose: SCRATCHPAD_PURPOSE,
        title: "World Scratchpad",
        content: [
          { type: "p", id: "pad", children: [{ text: "PRIVATE idea" }] },
        ],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const producer = f.process();
    const preview = producer
      .prepare(choice("Helios tends the lamp and is afraid of the dark."))
      ._unsafeUnwrap();
    const shown = JSON.stringify(preview.request.body);
    await preview.start();
    expect(bodies).toHaveLength(5);
    // What the writer confirmed is what went first, and it names every tool
    // that can read the world. Only the answers to those add world records.
    expect(bodies[0]).toBe(shown);
    expect(preview.offered.slice(0, 4)).toEqual([
      "list",
      "show",
      "backlinks",
      "wiki",
    ]);
    expect(shown).not.toContain("Keeps the light.");
    expect(bodies[1]).toContain('actor:helios (\\\\\\"Helios\\\\\\") person');
    expect(bodies[2]).toContain("Keeps the light.");
    expect(bodies[2]).toContain("(2 words)");
    expect(bodies.join()).not.toContain("PRIVATE");
    expect(bodies[3]).toContain("is not a ref: write kind:id");
    const id = producer.state.get().review;
    if (!id) throw Error("No proposal");
    const saved = (await loadProposal(f.storage, id))._unsafeUnwrap();
    expect(saved.state).toBe("pending");
    expect(saved.calls.map((c) => c.id)).toEqual(["place", "colon", "update"]);
    const review = f.reviews.open(id);
    await review.ready;
    (await review.accept())._unsafeUnwrap();
    review.close();
    const story = (await loadStory(f.storage))._unsafeUnwrap();
    expect(story.actors).toMatchObject([
      { id: "helios", notes: "Keeps the light. Afraid of the dark." },
    ]);
    expect(story.facts[0]?.about).toEqual([
      { kind: "actor", id: "helios" },
      { kind: "entity", id: "lighthouse" },
    ]);
    f.storage.close();
  });

  for (const interruption of ["failure", "stop", "invalidate"] as const) {
    test(`${adapter}: ${interruption} after tools has no acceptable subset; retry is fresh`, async () => {
      const entered = Promise.withResolvers<void>(),
        release = Promise.withResolvers<void>();
      let count = 0;
      const f = await fixture(async () => {
        count++;
        if (count === 1) return response(calls);
        if (count === 2) {
          entered.resolve();
          await release.promise;
          return interruption === "failure"
            ? new Response("Failed", { status: 503 })
            : response();
        }
        return response();
      });
      const producer = f.process();
      const run = producer.prepare(choice())._unsafeUnwrap().start();
      await entered.promise;
      expect(f.work.operations.pending()).toBe(true);
      if (interruption === "stop") producer.stop();
      if (interruption === "invalidate") f.reviews.invalidate();
      release.resolve();
      await run;
      expect(f.work.operations.pending()).toBe(false);
      const id = producer.state.get().review;
      if (!id) throw Error("No saved attempt");
      const before = (await loadProposal(f.storage, id))._unsafeUnwrap();
      expect(["failed", "cancelled"]).toContain(before.state);
      expect(before.review).toBeNull();
      const view = f.reviews.open(id);
      await view.ready;
      expect((await view.accept()).isErr()).toBe(true);
      view.close();
      const runner = createAgentRunner({
        storage: f.storage,
        bindings: { plan: { profile }, prose: { profile } },
        complete: () => {
          throw Error("Must not resume staged work");
        },
      });
      expect((await runner.resume(id)).isErr()).toBe(true);
      await producer.prepare(choice("FRESH ONLY"))._unsafeUnwrap().start();
      const fresh = producer.state.get().review;
      expect(fresh).not.toBe(id);
      const after = (
        await loadProposal(f.storage, fresh ?? "")
      )._unsafeUnwrap();
      expect(JSON.stringify(after)).not.toContain("SELECTED ONLY");
      expect(after.calls).toHaveLength(0);
      expect((await loadStory(f.storage))._unsafeUnwrap().actors).toHaveLength(
        0,
      );
      f.storage.close();
    });
  }

  test(`${adapter}: overlapping producers and Stop in a held queue stay guarded`, async () => {
    let requests = 0;
    const f = await fixture(async () => {
      requests++;
      return response();
    });
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const held = transactStory(f.storage, (story) => {
      entered.resolve();
      return ResultAsync.fromSafePromise(release.promise).map(() => ({
        story,
        alongside: [],
        value: null,
      }));
    });
    await entered.promise;
    const one = f.process(),
      two = f.process();
    const a = one.prepare(choice())._unsafeUnwrap().start();
    const b = two.prepare(choice())._unsafeUnwrap().start();
    expect(f.work.operations.pending()).toBe(true);
    one.stop();
    release.resolve();
    await held;
    await Promise.all([a, b]);
    expect(requests).toBe(0);
    expect(f.work.operations.pending()).toBe(false);
    expect(two.state.get().message).toContain("saved story review");
    f.storage.close();
  });
}

test("a changed or closed choice and a reader cannot send", async () => {
  const storage = createMemoryStorage(),
    work = createReviewWork();
  const reviews = createStoryReviews({
    storage,
    work,
    readOnly: false,
    scope: () => "world",
    active: () => true,
  });
  const profiles = createStore<BackendProfile | null>(profile);
  let requests = 0;
  const fetch: Fetch = async () => {
    requests++;
    return response();
  };
  const process = createScratchpadProcess({
    reviews,
    profile: profiles,
    readOnly: false,
    fetch,
  });
  await process
    .prepare({ ...choice(), valid: () => false })
    ._unsafeUnwrap()
    .start();
  const closed = process.prepare(choice())._unsafeUnwrap();
  closed.close();
  await closed.start();
  expect(
    createScratchpadProcess({
      reviews,
      profile: profiles,
      readOnly: true,
      fetch,
    })
      .prepare(choice())
      .isErr(),
  ).toBe(true);
  expect(requests).toBe(0);
  storage.close();
});
