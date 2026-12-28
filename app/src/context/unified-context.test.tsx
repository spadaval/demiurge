/**
 * Unified World Wiki context for prose generation (worldcrafter-t4nh &
 * worldcrafter-w7r1): a scene created in the story bible gets its scene
 * position (never legacy "Not a scene"), and current Wiki articles, facts,
 * drives, aliases and active prose feed World cards while preserving old
 * worlds.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { p } from "~/content/test-trees";
import { ContextViewer } from "~/generate/context-viewer";
import type { BackendProfile } from "~/llm/types";
import { runOutlineCommand } from "~/outline/store";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { applyStoryCommands } from "~/story/commands";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
  saveStory,
} from "~/story/store";
import { newStory, type Story } from "~/story/story";
import { createTimelineStore, type TimelineStore } from "~/time/store";
import { emptyTimeline } from "~/time/timeline";
import {
  createWorldStore,
  directRenameDocument,
  type WorldStore,
} from "~/world/store";
import { buildContext, SCENE_NOTES } from "./builder";
import { gatherBibleContext, gatherWorldContext } from "./gather";
import { createRequestStore } from "./requests";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: BackendProfile = {
  name: "prose",
  kind: "llamacpp",
  baseUrl: "http://localhost:8080/v1",
  model: "prose-model",
  sampler: { temperature: 0.7 },
};

let storage: StorageAdapter;
let world: WorldStore;
let timeline: TimelineStore;
let root: Root | undefined;
let container: HTMLElement | undefined;

beforeEach(() => {
  storage = createMemoryStorage();
  world = createWorldStore(storage, {
    now: () => 1,
    renameDocument: directRenameDocument(storage, () => 1),
  });
  timeline = createTimelineStore(storage, world, { now: () => 1 });
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  storage.close();
});

function renderViewer(element: ReactNode): HTMLElement {
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  act(() => target.render(element));
  return container;
}

describe("unified story-bible scene context (worldcrafter-t4nh)", () => {
  test("a scene made with New scene gets scene position, Wiki cards, facts, aliases, and bounded active prose", async () => {
    // Two scenes in telling order; neither is in the legacy outline/timeline.
    (
      await addSceneWithDocument(
        storage,
        {
          id: "s1",
          title: "The Harbor",
          content: [p("s1p1", { text: "Salt hung in the air." })],
          updatedAt: 1,
        },
        1,
      )
    )._unsafeUnwrap();
    (
      await addSceneWithDocument(
        storage,
        {
          id: "s2",
          title: "The Jetty",
          content: [
            p("s2p1", {
              text: "The Red Queen watched the tide turn toward Old Salt. [[ check if Brass Lamp is lit ]]",
            }),
          ],
          updatedAt: 2,
        },
        2,
      )
    )._unsafeUnwrap();

    // Wiki articles: actor with alias in notes + drive + prose, place with alias + facts, object linked to s2.
    (
      await executeStoryCommand(
        storage,
        {
          type: "addActor",
          id: "ardelia",
          name: "Ardelia Voss",
          kind: "person",
          notes: "Aliases: the Red Queen\nHarbor magistrate.",
        },
        3,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "addDrive",
          id: "hold-quay",
          actorId: "ardelia",
          want: "Keep the quay open through winter",
          stakes: "The town starves",
          method: "Bribe the pilots",
        },
        4,
      )
    )._unsafeUnwrap();
    (
      await addArticleDocument(
        storage,
        { kind: "actor", id: "ardelia" },
        {
          id: "doc-ardelia",
          title: "Ardelia Voss",
          content: [
            p("ap1", {
              text: "She wore wool dyed in madder. [[ author note: secret cousin ]]",
            }),
          ],
          updatedAt: 5,
        },
        5,
      )
    )._unsafeUnwrap();

    (
      await executeStoryCommand(
        storage,
        {
          type: "addEntity",
          id: "saltcombe",
          name: "Saltcombe",
          kind: "place",
          notes: "Also known as: Old Salt",
        },
        6,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "addFact",
          id: "f-cliffs",
          text: "Built on basalt cliffs above the marsh.",
          about: [{ kind: "entity", id: "saltcombe" }],
        },
        7,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "addFact",
          id: "f-bell",
          text: "Its fog bell rings at low water.",
          about: [{ kind: "entity", id: "saltcombe" }],
        },
        8,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "addFact",
          id: "f-tunnel",
          text: "A smugglers' tunnel runs beneath the quay.",
          about: [{ kind: "entity", id: "saltcombe" }],
        },
        9,
      )
    )._unsafeUnwrap();
    // Scene 1 reveals f-bell; scene 2 withholds f-tunnel.
    (
      await executeStoryCommand(
        storage,
        {
          type: "setSceneLinks",
          id: "s1",
          how: "reveals",
          refs: [{ kind: "fact", id: "f-bell" }],
        },
        10,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "setSceneLinks",
          id: "s2",
          how: "withholds",
          refs: [{ kind: "fact", id: "f-tunnel" }],
        },
        11,
      )
    )._unsafeUnwrap();

    // An object linked to scene 2 even though it is only mentioned in a writer note (not active prose).
    (
      await executeStoryCommand(
        storage,
        {
          type: "addObject",
          id: "lamp",
          name: "Brass Lamp",
          notes: "Burns whale oil.",
        },
        12,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "setSceneLinks",
          id: "s2",
          how: "plants",
          refs: [{ kind: "object", id: "lamp" }],
        },
        13,
      )
    )._unsafeUnwrap();

    const gathered = (
      await gatherWorldContext(world, timeline, "s2", storage)
    )._unsafeUnwrap();
    expect(gathered.position).toEqual({ kind: "bible_scene", scene: "s2" });

    const packet = (await gatherBibleContext(storage, "s2"))._unsafeUnwrap();
    const doc = (await storage.documents.load("s2"))._unsafeUnwrap();
    const assembled = buildContext({
      documentId: "s2",
      content: doc.content,
      cursor: null,
      entries: gathered.entries,
      position: gathered.position,
      pins: [],
      bible: packet
        ? { packet, selection: { pinned: [], excluded: [] } }
        : null,
      instruction: null,
      profile: PROFILE,
      layout: "chat",
      stream: true,
      budget: { limit: 16_000 },
    })._unsafeUnwrap();

    expect(assembled.breakdown.position).toEqual({
      kind: "scene",
      scene: "s2",
    });
    const system = (
      assembled.request.body.messages as { role: string; content: string }[]
    )[0]?.content;
    expect(system).toContain(SCENE_NOTES);
    expect(system).not.toContain("not a scene in the outline");

    // Linked Brass Lamp + alias-mentioned Saltcombe & Ardelia all become World cards.
    const byTitle = new Map(
      assembled.breakdown.cards.map((card) => [card.title, card]),
    );
    expect(byTitle.get("Brass Lamp")).toMatchObject({
      included: true,
      reasons: ["pinned"],
    });
    expect(byTitle.get("Ardelia Voss")?.included).toBe(true);
    expect(byTitle.get("Ardelia Voss")?.reasons).toEqual(["mentioned"]);
    expect(byTitle.get("Ardelia Voss")?.mention?.name).toBe("the Red Queen");
    expect(byTitle.get("Saltcombe")?.included).toBe(true);
    expect(byTitle.get("Saltcombe")?.reasons).toEqual(["mentioned"]);
    expect(byTitle.get("Saltcombe")?.mention?.name).toBe("Old Salt");

    // Ardelia's card has her drive and active prose, without writer notes.
    const ardeliaCard = byTitle.get("Ardelia Voss")?.text ?? "";
    expect(ardeliaCard).toContain("Keep the quay open through winter");
    expect(ardeliaCard).toContain("She wore wool dyed in madder.");
    expect(ardeliaCard).not.toContain("secret cousin");

    // Saltcombe's card includes known and general facts but omits withheld secrets.
    const saltcombeCard = byTitle.get("Saltcombe")?.text ?? "";
    expect(saltcombeCard).toContain("Facts (known to the reader):");
    expect(saltcombeCard).toContain("- Its fog bell rings at low water.");
    expect(saltcombeCard).toContain("Facts:");
    expect(saltcombeCard).toContain(
      "- Built on basalt cliffs above the marsh.",
    );
    expect(JSON.stringify(assembled.request.body)).not.toContain(
      "smugglers' tunnel",
    );

    // Requests round-trip through RequestStore and render in ContextViewer without "Not a scene".
    const requests = createRequestStore(storage, { now: () => 20 });
    const saved = (await requests.save(assembled, null))._unsafeUnwrap();
    const loaded = (await requests.load(saved.id))._unsafeUnwrap();
    expect(loaded).toEqual(saved);

    const view = renderViewer(
      <ContextViewer record={saved} onSend={() => {}} />,
    );
    expect(view.textContent).toContain("Facts as of this scene.");
    expect(view.textContent).not.toContain("Not a scene");
    expect(view.textContent).toContain("Ardelia Voss");
    expect(view.textContent).toContain("Saltcombe");
    expect(view.textContent).toContain("Brass Lamp");
  });

  test("ContextViewer omits noisy 'No world cards.' when a fresh unified scene has no cards yet", async () => {
    (
      await addSceneWithDocument(
        storage,
        {
          id: "empty-scene",
          title: "Prologue",
          content: [p("p1", { text: "Rain tapped the glass." })],
          updatedAt: 1,
        },
        1,
      )
    )._unsafeUnwrap();

    const gathered = (
      await gatherWorldContext(world, timeline, "empty-scene", storage)
    )._unsafeUnwrap();
    const packet = (
      await gatherBibleContext(storage, "empty-scene")
    )._unsafeUnwrap();
    const assembled = buildContext({
      documentId: "empty-scene",
      content: [p("p1", { text: "Rain tapped the glass." })],
      cursor: null,
      entries: gathered.entries,
      position: gathered.position,
      pins: [],
      bible: packet
        ? { packet, selection: { pinned: [], excluded: [] } }
        : null,
      instruction: null,
      profile: PROFILE,
      layout: "chat",
      stream: true,
      budget: { limit: 16_000 },
    })._unsafeUnwrap();
    const requests = createRequestStore(storage, { now: () => 2 });
    const saved = (await requests.save(assembled, null))._unsafeUnwrap();

    const view = renderViewer(
      <ContextViewer record={saved} onSend={() => {}} />,
    );
    expect(view.textContent).toContain("Facts as of this scene.");
    expect(view.textContent).not.toContain("Not a scene");
    expect(view.textContent).not.toContain("No world cards.");
  });

  test("preserves legacy worlds and merges migrated legacy aliases and fields without duplication", async () => {
    (
      await storage.documents.save({
        id: "old-scene",
        title: "Old Scene",
        content: [p("op1", { text: "Al stepped onto the deck." })],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    (
      await storage.documents.save({
        id: "doc-aldric",
        title: "Aldric",
        content: [p("ap1", { text: "Raised at sea." })],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    (
      await runOutlineCommand(
        storage,
        { type: "addBook", bookId: "b1", title: "Book One" },
        1,
      )
    )._unsafeUnwrap();
    (
      await runOutlineCommand(
        storage,
        { type: "addChapter", bookId: "b1", chapterId: "c1", title: "Ch 1" },
        1,
      )
    )._unsafeUnwrap();
    (
      await runOutlineCommand(
        storage,
        { type: "addScene", chapterId: "c1", documentId: "old-scene" },
        1,
      )
    )._unsafeUnwrap();
    (
      await world.execute({
        name: "attachEntry",
        payload: { documentId: "doc-aldric", kind: "person", aliases: ["Al"] },
      })
    )._unsafeUnwrap();
    (
      await world.execute({
        name: "setField",
        payload: { documentId: "doc-aldric", field: "rank", value: "captain" },
      })
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "addActor",
          id: "aldric",
          name: "Aldric",
          kind: "person",
          notes: "Keeps the logbook.",
        },
        2,
      )
    )._unsafeUnwrap();
    (
      await executeStoryCommand(
        storage,
        {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "aldric" },
          documentId: "doc-aldric",
        },
        3,
      )
    )._unsafeUnwrap();

    (
      await executeStoryCommand(
        storage,
        {
          type: "setArticleMetadata",
          ref: { kind: "actor", id: "aldric" },
          summary: "Veteran captain",
          aliases: ["The Captain", "al"],
          tags: ["crew"],
        },
        4,
      )
    )._unsafeUnwrap();

    const gathered = (
      await gatherWorldContext(world, timeline, "old-scene", storage)
    )._unsafeUnwrap();
    expect(gathered.position.kind).toBe("scene");
    const aldricEntries = gathered.entries.filter(
      (e) => e.documentId === "doc-aldric",
    );
    expect(aldricEntries).toHaveLength(1);
    expect(aldricEntries[0]?.aliases).toEqual(["Al", "The Captain"]);
    expect(aldricEntries[0]?.tags).toContain("crew");
    expect(aldricEntries[0]?.wiki?.summary).toBe("Veteran captain");
    expect(aldricEntries[0]?.wiki?.notes).toBe("Keeps the logbook.");

    const assembled = buildContext({
      documentId: "old-scene",
      content: [p("op1", { text: "Al stepped onto the deck." })],
      cursor: null,
      entries: gathered.entries,
      position: gathered.position,
      pins: [],
      instruction: null,
      profile: PROFILE,
      layout: "chat",
      stream: true,
      budget: { limit: 16_000 },
    })._unsafeUnwrap();

    expect(assembled.breakdown.cards).toHaveLength(1);
    const cardText = assembled.breakdown.cards[0]?.text ?? "";
    expect(cardText).toContain("Aliases: Al");
    expect(cardText).toContain("- rank: captain");
    expect(cardText).toContain("Notes: Keeps the logbook.");
    expect(cardText).toContain("Raised at sea.");

    // This same legacy document now has a corresponding story scene.
    for (const command of [
      { type: "addScene", id: "deck", title: "Deck", summary: "" },
      { type: "setSceneDocument", id: "deck", documentId: "old-scene" },
      {
        type: "setEntityState",
        id: "new",
        subject: { kind: "actor", id: "aldric" },
        attribute: " RANK ",
        value: "admiral",
      },
    ] as const)
      (await executeStoryCommand(storage, command))._unsafeUnwrap();
    (
      await world.execute({
        name: "setField",
        payload: { documentId: "doc-aldric", field: "coat", value: "green" },
      })
    )._unsafeUnwrap();
    const merged = (
      await gatherWorldContext(world, timeline, "old-scene", storage)
    )._unsafeUnwrap();
    const updated = buildContext({
      ...merged,
      documentId: "old-scene",
      content: [p("op1", { text: "Aldric waited." })],
      cursor: null,
      pins: [],
      instruction: null,
      profile: PROFILE,
      layout: "chat",
      stream: true,
      budget: { limit: 16000 },
    })._unsafeUnwrap();
    const sent = JSON.stringify(updated.request.body);
    expect(sent).toContain("rank: admiral");
    expect(sent).not.toContain("rank: captain");
    expect(sent).toContain("coat: green");
  });
});

test("outgoing slips separate a retelling from a reveal, a loose scene and a transfer", async () => {
  const subject = { kind: "actor", id: "juno" } as const;
  const secret = { kind: "fact", id: "mask" } as const;
  const scene = (id: string, depicts: string[]) => ({
    id,
    documentId: `doc-${id}`,
    title: id,
    summary: "",
    actors: [subject.id],
    depicts,
    pressures: [],
    implies: [],
    reveals: id === "reveal" ? [secret] : [],
    withholds: id === "early" ? [secret] : [],
    plants: [],
    paysOff: [],
  });
  const scenes = [
    scene("early", ["start"]),
    scene("loose", []),
    scene("crossing", ["finish", "start"]),
    scene("reveal", ["finish"]),
    scene("retold", ["start"]),
  ];
  const story: Story = {
    ...newStory(""),
    scenes,
    actors: [{ id: subject.id, name: "Juno", kind: "person", notes: "" }],
    timeline: {
      ...emptyTimeline,
      events: ["start", "pass", "finish"].map((id) => ({
        id,
        label: id,
        summary: "",
      })),
      constraints: [
        ["start", "pass"],
        ["pass", "finish"],
      ].map(([a, b], i) => ({
        id: String(i),
        a: a ?? "",
        b: b ?? "",
        relation: "before",
        duration: null,
        authority: { level: "asserted" },
      })),
    },
    facts: [
      { id: secret.id, text: "Aliases: The Drowned Heir", about: [subject] },
    ],
    knowledge: [
      { id: "secret", actor: subject.id, what: secret, how: "knows" },
    ],
    etudes: [
      { id: "flight", scope: "story", title: "The escape", summary: "" },
    ],
    etudeLinks: ["reveal", "retold"].map((id) => ({
      etudeId: "flight",
      target: { kind: "scene", id },
    })),
    entityStates: [
      { id: "west", subject, attribute: "location", value: "West Quay" },
      {
        id: "east",
        subject,
        attribute: "location",
        event: "pass",
        value: "East Citadel",
      },
    ],
    counts: [
      {
        id: "coins",
        label: "Tokens",
        about: [subject],
        notes: "",
        values: [{ at: "pass", value: 9876, note: "" }],
      },
    ],
    relationships: [
      {
        id: "bond",
        from: subject,
        to: { kind: "actor", id: "other" },
        kind: "sworn ally",
        note: "",
        since: "pass",
      },
    ],
  };
  story.actors.push({ id: "other", name: "Iris", notes: "", kind: "person" });
  for (const s of scenes)
    (
      await storage.documents.save({
        id: s.documentId,
        title: s.id,
        content: [p("first", { text: "Juno waited." })],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  (await saveStory(storage, story))._unsafeUnwrap();
  const slip = async (id: string) => {
    const documentId = `doc-${id}`;
    const gathered = (
      await gatherWorldContext(world, timeline, documentId, storage)
    )._unsafeUnwrap();
    const packet = (
      await gatherBibleContext(storage, documentId)
    )._unsafeUnwrap();
    if (!packet) throw Error("missing scene packet");
    const assembled = buildContext({
      ...gathered,
      documentId,
      content: [p("first", { text: "Juno waited." })],
      cursor: null,
      pins: [],
      bible: { packet, selection: { pinned: [], excluded: [] } },
      profile: PROFILE,
      instruction: null,
      layout: "chat",
      stream: true,
      budget: { limit: 16000 },
    })._unsafeUnwrap();
    expect(
      assembled.breakdown.cards.some((c) => c.included && c.title === "Juno"),
    ).toBe(true);
    return JSON.stringify(assembled.request.body);
  };
  const early = await slip("early"),
    loose = await slip("loose"),
    crossing = await slip("crossing"),
    retold = await slip("retold");
  expect(early).toContain("West Quay");
  expect(retold).toContain("West Quay");
  expect(retold).toContain("The Drowned Heir");
  expect(retold).toContain("The escape");
  for (const text of [early, loose, crossing])
    expect(text).not.toMatch(/Drowned Heir|The escape/);
  for (const text of [early, loose, crossing, retold])
    expect(text).not.toMatch(/East Citadel|sworn ally|9876/);
  expect(loose).toContain("no known opening");
  expect(crossing).toContain("several events");
  for (const text of [loose, crossing]) expect(text).not.toContain("West Quay");
  expect(await slip("reveal")).toContain("East Citadel");
});

test("what a beat relies on is linked while that beat is written, not another", async () => {
  const beat = { sceneId: "s", id: "one" };
  const story = applyStoryCommands(newStory("", 1), [
    { type: "addObject", id: "lamp", name: "Brass Lamp", notes: "" },
    { type: "addScene", id: "s", title: "S", summary: "" },
    { type: "addBeat", ...beat, name: "One", summary: "", purpose: "" },
    { type: "addBeat", ...beat, id: "two", name: "", summary: "", purpose: "" },
    {
      type: "setBeatLinks",
      ...beat,
      how: "reliesOn",
      refs: [{ kind: "object", id: "lamp" }],
    },
    { type: "setSceneDocument", id: "s", documentId: "s" },
  ])._unsafeUnwrap().story;
  (
    await storage.documents.save({
      id: "s",
      title: "S",
      content: [],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  const linked = async (id: string) =>
    (await gatherWorldContext(world, timeline, "s", storage, id))
      ._unsafeUnwrap()
      .entries.find((entry) => entry.wiki?.ref === "object:lamp")?.wiki
      ?.linkedToScene;
  expect(await linked("one")).toBe(true);
  expect(await linked("two")).toBe(false);
});
