/** The end of a scene: the scene after it, or what could come next. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { NodeApi } from "platejs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile, Fetch } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { activeStory } from "~/story/trash";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { draftingSlot } from "./beat-drafting";
import { AppProviders, type AppServices } from "./hooks";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { peopleNamed, sceneNamed } from "./what-next";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: "https://stub.invalid/v1",
  model: "stub-model",
  sampler: { temperature: 0.8 },
};
const PROSE = "Mara crossed the flats before the tide turned.";

let sent: string[];
/** What the model says next; null keeps the answer open until it is stopped. */
let replies: (string | null)[];
const stub: Fetch = async (_url, init) => {
  sent.push(String(init.body));
  const reply = replies.shift();
  const line = (data: unknown) =>
    new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        const say = (content: string) =>
          controller.enqueue(
            line({ choices: [{ index: 0, delta: { content } }] }),
          );
        if (reply == null) {
          say("Half a sentence");
          init.signal?.addEventListener("abort", () => controller.close());
          return;
        }
        say(reply);
        controller.enqueue(
          line({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
        );
        controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
};

let root: Root | undefined;
let view: HTMLElement;
let storage: StorageAdapter;
let workspace: Workspace;
let services: AppServices;

beforeEach(async () => {
  sent = [];
  replies = [];
  storage = createMemoryStorage();
  for (const [id, title, text] of [
    ["one", "The bell", "The bell had not rung for a year."],
    ["two", "The flats", PROSE],
  ] as const)
    (
      await addSceneWithDocument(
        storage,
        {
          id,
          title,
          content: [{ type: "p", id: `${id}-p`, children: [{ text }] }],
          updatedAt: 1,
        },
        1,
      )
    )._unsafeUnwrap();
});

afterEach(() => {
  act(() => root?.unmount());
  view?.remove();
});

async function render(
  path: string,
  { readOnly = false, model = true } = {},
): Promise<void> {
  const data = new Map<string, string>(
    model ? [["worldcrafter:w1:backend-profile", JSON.stringify(PROFILE)]] : [],
  );
  const keyValue = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore: keyValue,
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    fetch: stub,
    layerSource: (await import("./layers")).createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
  );
  view = document.createElement("div");
  document.body.append(view);
  root = createRoot(view);
  await act(async () =>
    root?.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => view.querySelector(".prose") !== null, "the page");
}

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400 && !condition(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

const foot = () => view.querySelector<HTMLElement>(".what-next");
const ideas = () =>
  [...(foot()?.querySelectorAll("li") ?? [])].map((li) => li.textContent);
const press = async (label: string, within: HTMLElement | null = foot()) => {
  const found = [...(within?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  await act(async () => found.click());
};
const titles = async () =>
  activeStory((await loadStory(storage))._unsafeUnwrap()).scenes.map(
    (s) => s.title,
  );
const heading = () =>
  view.querySelector<HTMLTextAreaElement>(".title-field")?.value;

test("a scene with one after it ends with a way on to it", async () => {
  await render("/doc/one");
  expect(foot()?.textContent).toBe("NextThe flats");
  expect(foot()?.querySelector("textarea")).toBeNull();
  await act(async () => foot()?.querySelector("button")?.click());
  await until(() => heading() === "The flats", "the next scene");
});

test("the last scene offers ideas, and pressing one adds and writes it", async () => {
  await render("/doc/two");
  replies.push(
    "1. The tide brings back a boat\n2. Mara lies to the warden\n",
    "The tide keeps the boat\nThe bell rings under the water\n",
    "The boat came in with nobody at the oars.",
  );
  await press("Suggest");
  await until(() => ideas().length === 2, "the ideas");
  expect(ideas()).toEqual([
    "The tide brings back a boat",
    "Mara lies to the warden",
  ]);
  expect(sent[0]).toContain("- The bell\\n- The flats");
  expect(sent[0]).toContain(PROSE);

  await press("Suggest others");
  await until(
    () => ideas().includes("The bell rings under the water"),
    "other ideas",
  );
  expect(sent[1]).toContain("passed over");
  expect(sent[1]).toContain("- Mara lies to the warden");

  await press("The bell rings under the water");
  await until(
    () =>
      view.querySelector("[data-ai-segment]")?.textContent?.includes("oars") ===
      true,
    "the text",
  );
  expect(heading()).toBe("The bell rings under the water");
  expect(await titles()).toEqual([
    "The bell",
    "The flats",
    "The bell rings under the water",
  ]);
  // It is written from the scenes before it, and from its name.
  expect(sent[2]).toContain("The bell had not rung for a year.");
  expect(sent[2]).toContain(PROSE);
  expect(sent[2]).toContain("“The bell rings under the water”");
  // The text starts the page, with no empty line above it.
  const added = workspace.tabs.get().active;
  const first = workspace.session(added ?? "")?.editor.children[0];
  expect(first?.type).toBe("ai_segment");
  // This is the last scene now, so it goes on from here.
  await until(() => foot()?.querySelector("textarea") !== null, "its own end");
  expect(ideas()).toEqual([]);
});

test("Undo stops the writing, takes the scene out and goes back", async () => {
  await render("/doc/two");
  replies.push("The tide brings back a boat\n", null);
  await press("Suggest");
  await until(() => ideas().length === 1, "an idea");
  const field = foot()?.querySelector("textarea");
  if (!field) throw new Error("no field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(field, "Mara lies to the warden.");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Write");
  await until(
    () => view.querySelector("[data-ai-segment]") !== null,
    "the writing",
  );
  expect(heading()).toBe("Mara lies to the warden");
  // Nothing comes after text that is still arriving.
  expect(foot()).toBeNull();
  await press("Undo", document.body);
  await until(() => heading() === "The flats", "the scene before");
  expect(await titles()).toEqual(["The bell", "The flats"]);
  // Another way on is still there to choose.
  expect(ideas()).toEqual(["The tide brings back a boat"]);
  expect(services.generation.isBusy()).toBe(false);
  expect(services.generation.notice.get()).toBeNull();
});

test("a scene added while the writer looks elsewhere is still written", async () => {
  await render("/doc/two");
  replies.push("The boat came in with nobody at the oars.");
  const { creation } = services.manuscript;
  const adding = creation.subscribe(() => {
    if (!creation.get().pending) return;
    adding();
    queueMicrotask(() =>
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
  });
  await act(() => services.whatNext.write("two", "The boat comes in"));
  expect(heading()).toBe("The flats");
  const story = (await loadStory(storage))._unsafeUnwrap();
  const id = story.scenes.at(-1)?.documentId ?? "";
  expect(JSON.stringify(workspace.session(id)?.editor.children)).toContain(
    "nobody at the oars",
  );
});

test("a want met by then is nowhere in the request that writes a scene", async () => {
  const run = async (command: StoryCommand) =>
    (await executeStoryCommand(storage, command, 2))._unsafeUnwrap();
  await run({
    type: "addActor",
    id: "mara",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  await run({ type: "addEvent", id: "told", label: "Told", summary: "" });
  await run({ type: "setSceneEvents", id: "one", depicts: ["told"] });
  for (const [id, want] of [
    ["met", "Learn who rang the bell"],
    ["live", "Leave the island"],
  ] as const)
    await run({
      type: "addDrive",
      id,
      actorId: "mara",
      want,
      stakes: "",
      method: "",
    });
  await run({
    type: "addDriveTurn",
    drive: "met",
    how: "satisfied",
    at: "told",
    note: "",
  });
  await run({ type: "setSceneActors", id: "two", actors: ["mara"] });
  await render("/doc/two");
  replies.push("She went on.");
  await act(() => services.generation.generateNext("two"));
  expect(sent[0]).toContain("## People in it");
  expect(sent[0]).toContain("Leave the island");
  expect(sent[0]).not.toContain("Learn who rang the bell");
});

const type = async (text: string) => {
  const field = foot()?.querySelector("textarea");
  if (!field) throw new Error("no field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const linked = () =>
  [...(foot()?.querySelectorAll(".next-link") ?? [])].map((b) => b.textContent);
/** Mara Vale and Ivo, and a lamp that the first scene sets up. */
const withPeople = async () => {
  const commands: StoryCommand[] = [
    ...(["Mara Vale", "Ivo", "Al"] as const).map((name) => ({
      type: "addActor" as const,
      id: name.toLowerCase().replace(" ", "-"),
      name,
      kind: "person" as const,
      notes: "",
    })),
    { type: "addObject", id: "lamp", name: "The lamp", notes: "" },
    {
      type: "setSceneLinks",
      id: "one",
      how: "plants",
      refs: [{ kind: "object", id: "lamp" }],
    },
  ];
  for (const command of commands)
    (await executeStoryCommand(storage, command, 2))._unsafeUnwrap();
};

test("lines are beats and names are people, and each beat is written", async () => {
  await withPeople();
  await render("/doc/two");
  await type("Mara lies to the warden\n- She hides the lamp\n\nIvo sees it");
  expect(linked()).toEqual(["Ivo", "Mara Vale"]);
  expect(foot()?.querySelector(".next-hint")?.textContent).toBe("2 beats");
  await act(async () =>
    foot()?.querySelector<HTMLElement>('[aria-label="Take out Ivo"]')?.click(),
  );
  expect(linked()).toEqual(["Mara Vale"]);
  await act(async () =>
    services.whatNext.link(
      "two",
      { how: "paysOff", ref: { kind: "object", id: "lamp" } },
      true,
    ),
  );
  expect(linked()).toEqual(["Mara Vale", "Pays off The lamp"]);

  replies.push("She put it under the coat.", "He said nothing.");
  await press("Write");
  await until(
    () =>
      view.querySelector(".prose")?.textContent?.includes("nothing") === true,
    "both beats",
  );
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.scenes.at(-1)).toMatchObject({
    title: "Mara lies to the warden",
    actors: ["mara-vale"],
    paysOff: [{ kind: "object", id: "lamp" }],
  });
  const added = workspace.tabs.get().active ?? "";
  const session = workspace.session(added);
  expect(session?.editor.children.map((node) => NodeApi.string(node))).toEqual([
    "She put it under the coat.",
    "He said nothing.",
  ]);
  expect(sent[0]).toContain("She hides the lamp");
  expect(sent[0]).toContain(PROSE);
  expect(sent[1]).toContain("She put it under the coat.");
});

test("Only add keeps the plan for the writer to go on with, without a model", async () => {
  await withPeople();
  await render("/doc/two", { model: false });
  await type("The storm comes in\nIvo bars the door");
  await press("Only add");
  await until(() => heading() === "The storm comes in", "the scene");
  await until(
    () => view.querySelector(".beats")?.textContent?.includes("bars") === true,
    "its beat",
  );
  expect(sent).toEqual([]);
});

test("Undo stops the beats still to be written", async () => {
  await render("/doc/two");
  replies.push(null, "Never asked for.");
  await type("The storm comes in\nThe door goes\nThe lamp goes out");
  await press("Write");
  await until(() => sent.length === 1, "the first beat");
  await press("Undo", document.body);
  await until(() => heading() === "The flats", "the scene before");
  expect(sent).toHaveLength(1);
  expect(await titles()).toEqual(["The bell", "The flats"]);
});

test("Undo between two beats stops the ones after", async () => {
  await render("/doc/two");
  replies.push("It broke.", "Never asked for.", "Nor this.");
  await type("The storm comes in\nThe door goes\nThe lamp goes out\nIt rains");
  const { undos, undo } = services.objects;
  // As the first beat's finished text is being put in the page.
  let undone: Promise<unknown> | undefined;
  undos.subscribe(() => {
    const [added] = undos.get();
    if (added?.target.kind !== "scene" || undone) return;
    const { state } = draftingSlot(services.documentWork, added.target.id);
    state.subscribe(() => {
      const { pending, drafts } = state.get();
      if (!undone && drafts.length > 0 && pending === null)
        undone = undo(added.id);
    });
  });
  await press("Write");
  await until(() => undone !== undefined, "the first draft");
  await until(() => heading() === "The flats", "the scene before");
  expect(sent).toHaveLength(1);
  expect(await titles()).toEqual(["The bell", "The flats"]);
});

test("two presses add the scene and its beats once", async () => {
  await render("/doc/two");
  replies.push("It broke.", "It went out.");
  await type("The storm comes in\nThe door goes\nThe lamp goes out");
  await act(async () => {
    await Promise.all([
      services.whatNext.add("two", "write"),
      services.whatNext.add("two", "write"),
    ]);
  });
  expect(sent).toHaveLength(2);
  expect(await titles()).toHaveLength(3);
});

test("someone taken out is back in the next plan that names them", async () => {
  await withPeople();
  await render("/doc/two");
  const takeOutIvo = () =>
    act(async () =>
      foot()
        ?.querySelector<HTMLElement>('[aria-label="Take out Ivo"]')
        ?.click(),
    );
  await type("Ivo hides");
  await takeOutIvo();
  await type("Ivo hides from the storm\nThe door goes\nThe lamp goes out");
  expect(linked()).toEqual([]);
  // Cutting its beats leaves it the same plan.
  await type("Ivo hides from the storm");
  expect(linked()).toEqual([]);
  await type("");
  await type("The tide takes Ivo");
  expect(linked()).toEqual(["Ivo"]);
  await takeOutIvo();
  await type("The bell rings for Ivo");
  expect(linked()).toEqual(["Ivo"]);
});

test("a person can be paid off, and is not put in the scene by it", async () => {
  await withPeople();
  await render("/doc/two", { model: false });
  await type("The boat comes in");
  const ivo = { kind: "actor", id: "ivo" } as const;
  await act(async () =>
    services.whatNext.link("two", { how: "paysOff", ref: ivo }, true),
  );
  await press("Only add");
  await until(() => heading() === "The boat comes in", "the scene");
  expect(
    (await loadStory(storage))._unsafeUnwrap().scenes.at(-1),
  ).toMatchObject({ actors: [], paysOff: [ivo] });
});

test("an idea can be changed before it is written", async () => {
  await render("/doc/two");
  replies.push("The tide brings back a boat\n");
  await press("Suggest");
  await until(() => ideas().length === 1, "an idea");
  await act(async () =>
    foot()?.querySelector<HTMLElement>('[aria-label^="Change first"]')?.click(),
  );
  expect(foot()?.querySelector("textarea")?.value).toBe(
    "The tide brings back a boat",
  );
  expect(await titles()).toHaveLength(2);
  // Over a plan of the writer's own it would lose it.
  await type("The storm comes in\nIvo bars the door");
  expect(foot()?.querySelector('[aria-label^="Change first"]')).toBeNull();
});

test("a name is found whole, and a short one only as it is", async () => {
  await withPeople();
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(peopleNamed(story, "Mara’s boat, and Ivo.")).toEqual([
    "ivo",
    "mara-vale",
  ]);
  expect(peopleNamed(story, "Marauders also call.")).toEqual([]);
});

test("without a model, nothing is added and the page says why", async () => {
  await render("/doc/two", { model: false });
  await act(() => services.whatNext.write("two", "The bell rings"));
  expect(foot()?.querySelector("[role=alert]")?.textContent).toContain(
    "Settings",
  );
  expect(await titles()).toEqual(["The bell", "The flats"]);
});

test("a tab that only reads has no field", async () => {
  await render("/doc/two", { readOnly: true });
  expect(foot()).toBeNull();
});

test("a long idea is the synopsis, and its start the title", () => {
  expect(sceneNamed(" Mara lies. ")).toEqual({
    title: "Mara lies",
    summary: "",
  });
  const long =
    "Mara tells the warden she never saw the boat, and he writes it down, because he is the one who burned it.";
  const { title, summary } = sceneNamed(long);
  expect(summary).toBe(long);
  expect(title.length).toBeLessThanOrEqual(81);
  expect(title).toEndWith("…");
  expect(long).toStartWith(title.slice(0, -1));
});
