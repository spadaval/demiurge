/**
 * Simulate on a scene's page, over a stub model: what a run writes and what
 * Undo takes back, what is sent to whom, and what the Director's second answer
 * replaces.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile, Fetch } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommands,
  loadStory,
} from "~/story/store";
import { beatsOfScene } from "~/story/story";
import { activeStory } from "~/story/trash";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { getPassagesController } from "./passages-controller";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { preventDeparture, protectBrowserUnload } from "./work-guards";
import { writingSlot } from "./writing-work";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: "https://stub.invalid/v1",
  model: "stub-model",
  sampler: {},
};
const SITUATION = "The boat is half under water.";
const NOTES = "Joen sold the bell himself.";

type Answer = string | null | { status: number };
interface Sent {
  readonly player: string | null;
  readonly body: string;
}
let sent: Sent[];
/** What each character answers, by name. Null waits to be stopped. */
let moves: Record<string, Answer>;
/** What the Director answers, in turn; the last one again after that. */
let directions: Answer[];
/** How long after Stop a call that waits is over, as a real one is. */
let settles: number;

const move = (action: string) =>
  JSON.stringify({
    intent: `wants ${action}`,
    action,
    spokenOrInternal: "Hold the line.",
    reasoning: "The water is rising.",
    wouldChangeMindIf: "the tide turned",
  });
const direct = (beats: readonly unknown[], more: object = {}) =>
  JSON.stringify({
    summary: "They cut the bell loose. The boat rights itself.",
    beats,
    retconSuggestions: [],
    ...more,
  });
const THREE = direct([
  {
    name: "Mara cuts the rope",
    summary: "One stroke.",
    depicts: ["event:storm"],
  },
  { name: "Joen dives" },
  { name: "The bell sinks" },
]);

const stub: Fetch = async (_url, init) => {
  const body = String(init.body);
  const { messages } = JSON.parse(body) as {
    messages: { content: string }[];
  };
  const [system, user] = messages.map(({ content }) => content);
  const player = system?.startsWith("You play one character")
    ? (Object.keys(moves).find((name) => user?.startsWith(`You are ${name}`)) ??
      "nobody")
    : null;
  sent.push({ player, body });
  const answer =
    player === null
      ? directions.length > 1
        ? directions.shift()
        : directions[0]
      : moves[player];
  if (answer === null || answer === undefined)
    return new Promise((_, reject) =>
      init.signal?.addEventListener("abort", () =>
        setTimeout(
          () => reject(new DOMException("stopped", "AbortError")),
          settles,
        ),
      ),
    );
  if (typeof answer !== "string")
    return new Response("no", { status: answer.status });
  return Response.json({
    choices: [{ message: { content: answer }, finish_reason: "stop" }],
  });
};

let root: Root | undefined;
let view: HTMLElement;
let storage: StorageAdapter;
let workspace: Workspace;
let services: AppServices;
let data: Map<string, string>;

const run = async (commands: readonly StoryCommand[]) =>
  (await executeStoryCommands(storage, commands))._unsafeUnwrap();

beforeEach(async () => {
  sent = [];
  moves = { Mara: move("cuts the rope"), Joen: move("dives after the bell") };
  directions = [THREE];
  settles = 5;
  data = new Map([
    ["worldcrafter:w1:backend-profile", JSON.stringify(PROFILE)],
  ]);
  storage = createMemoryStorage();
  for (const [id, title] of [
    ["one", "The bell"],
    ["two", "The flats"],
  ] as const)
    (
      await addSceneWithDocument(
        storage,
        {
          id,
          title,
          content: [
            { type: "p", id: `${id}-p`, children: [{ text: `${title}.` }] },
          ],
          updatedAt: 1,
        },
        1,
      )
    )._unsafeUnwrap();
  await run([
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
    { type: "addActor", id: "joen", name: "Joen", kind: "person", notes: "" },
    { type: "addEvent", id: "storm", label: "The storm", summary: "" },
    { type: "setSceneEvents", id: "one", depicts: ["storm"] },
    { type: "setSceneActors", id: "one", actors: ["mara", "joen"] },
    { type: "setSceneActors", id: "two", actors: ["mara", "joen"] },
  ]);
});

const close = () => {
  act(() => root?.unmount());
  view?.remove();
};
afterEach(close);

async function render(path: string): Promise<void> {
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
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    fetch: stub,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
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
  for (let i = 0; i < 600 && !condition(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!condition())
    throw new Error(`timed out waiting for ${what}: ${strip()?.textContent}`);
}

const strip = () => view.querySelector<HTMLElement>(".simulate");
const button = (label: string, within: ParentNode | null = strip()) =>
  [...(within?.querySelectorAll("button") ?? [])].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === label,
  );
const press = async (label: string, within?: ParentNode | null) => {
  const found = button(label, within);
  if (!found) throw new Error(`no button ${label}: ${strip()?.textContent}`);
  await act(async () => found.click());
};
const type = (label: string, value: string) =>
  act(async () => {
    const field = [...(strip()?.querySelectorAll("label") ?? [])]
      .find((l) => l.textContent?.trim().startsWith(label))
      ?.querySelector("textarea");
    if (!field) throw new Error(`no field ${label}`);
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const choose = (label: string, value: string) =>
  act(async () => {
    const field = strip()?.querySelector<HTMLSelectElement>(
      `select[aria-label="${label}"]`,
    );
    if (!field) throw new Error(`no choice ${label}`);
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
const now = async () => activeStory((await loadStory(storage))._unsafeUnwrap());
const titles = async () => (await now()).scenes.map(({ title }) => title);
const beats = async (scene: string) =>
  beatsOfScene(await now(), scene).map(({ name }) => name);
const active = () => workspace.tabs.get().active ?? "";
const event = () =>
  strip()?.querySelector<HTMLSelectElement>('[aria-label="Event"]') ?? null;
const sims = () => services.simulations.all.get();
const ended = () =>
  until(
    () => sims().length > 0 && sims().every(({ running }) => !running),
    "the end of the run",
  );
/** Sets Simulate up at the end of the last scene, and runs it. */
async function simulateNext() {
  await press("Simulate", view.querySelector(".what-next"));
  await choose("Event", "storm");
  await type("What they all see and hear", SITUATION);
  await type("Secret from the characters", NOTES);
  await press("Run");
  await ended();
}
/** Gives the second scene its place, so that it can be played itself. */
const placed = () =>
  run([{ type: "setSceneEvents", id: "two", depicts: ["storm"] }]);
async function simulateScene() {
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await type("Secret from the characters", NOTES);
  await press("Run");
  await ended();
}

test("a run from What happens next adds the scene and its beats as one change, and Undo takes all of it back", async () => {
  await render("/doc/two");
  const before = await now();
  await simulateNext();
  const id = active();
  expect(id).not.toBe("two");
  expect(await titles()).toEqual([
    "The bell",
    "The flats",
    "They cut the bell loose",
  ]);
  expect(await beats(id)).toEqual([
    "Mara cuts the rope",
    "Joen dives",
    "The bell sinks",
  ]);
  // The scene opens after the event the writer chose, at one of its own.
  const story = await now();
  const scene = story.scenes.find((s) => s.id === id);
  expect(scene?.actors).toEqual(["mara", "joen"]);
  expect(story.timeline.events).toHaveLength(2);
  const [opens] = story.timeline.events.filter((e) => e.id !== "storm");
  expect(scene?.depicts).toEqual([opens?.id ?? ""]);
  expect(story.timeline.constraints).toMatchObject([
    { a: opens?.id, relation: "after", b: "storm" },
  ]);
  // They are unwritten beats, in the scene's own editor.
  await until(
    () => view.querySelectorAll(".beat").length === 3,
    "the beats on the page",
  );
  const controller = getPassagesController(workspace.session(id) as never);
  expect(controller.state.get().anchors).toEqual({});
  // Nobody is asked anything.
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(view.textContent).not.toMatch(/Accept|Discard|Are you sure/);
  expect(sims()[0]?.changes).toHaveLength(1);

  await until(() => button("Undo") !== undefined, "the Undo");
  await press("Undo");
  await until(() => active() === "two", "the scene it came from");
  const after = await now();
  expect(after.scenes).toEqual(before.scenes);
  expect(after.beats).toEqual([]);
  expect(after.timeline).toEqual(before.timeline);
  expect((await storage.documents.load(id)).isErr()).toBe(true);
  // What was set up, and what the run found, are still here.
  await until(() => strip() !== null, "the strip");
  expect(strip()?.textContent).toContain("cuts the rope");
  await press("Redo");
  await until(() => active() === id, "the scene again");
  expect(await beats(id)).toHaveLength(3);
});

test("what was typed for the next scene names it, and its beats come first", async () => {
  await render("/doc/two");
  await act(async () =>
    services.whatNext.type("two", "Joen goes under\nHe takes a breath"),
  );
  await simulateNext();
  const story = await now();
  expect(await titles()).toEqual(["The bell", "The flats", "Joen goes under"]);
  expect(await beats(active())).toEqual([
    "He takes a breath",
    "Mara cuts the rope",
    "Joen dives",
    "The bell sinks",
  ]);
  // Who the plan names is who is played.
  expect(story.scenes.at(-1)?.actors).toEqual(["joen"]);
  expect(sent.map(({ player }) => player)).toEqual(["Joen", null]);
});

test("a writer who went elsewhere stays there, with an Undo", async () => {
  moves.Joen = null;
  await render("/doc/two");
  await press("Simulate", view.querySelector(".what-next"));
  await choose("Event", "storm");
  await press("Run");
  await until(() => sent.length === 2, "the calls");
  await act(async () => workspace.commands.showTab("one"));
  await until(() => strip() === null, "the other page");
  expect(services.simulations.isBusy()).toBe(true);
  await act(async () => services.simulations.stop(sims()[0]?.id ?? ""));
  await ended();
  moves.Joen = move("dives");
  await act(async () => {
    void services.simulations.run("two", "next");
    workspace.commands.showTab("one");
  });
  await ended();
  expect(active()).toBe("one");
  expect(await titles()).toHaveLength(3);
  const last = services.objects.undos.get().at(-1);
  expect(last?.text).toBe("Added “They cut the bell loose” with 3 beats.");
  await act(async () => {
    expect(await last?.undo()).toBeNull();
  });
  expect(await titles()).toEqual(["The bell", "The flats"]);
  expect(active()).toBe("one");
});

test("the Director's notes go to the Director alone, and the situation to everyone", async () => {
  await render("/doc/two");
  await simulateNext();
  const players = sent.filter(({ player }) => player !== null);
  const director = sent.filter(({ player }) => player === null);
  expect(players.map(({ player }) => player).sort()).toEqual(["Joen", "Mara"]);
  expect(director).toHaveLength(1);
  for (const { body } of sent) expect(body).toContain(SITUATION);
  for (const { body } of players) expect(body).not.toContain(NOTES);
  expect(director[0]?.body).toContain(NOTES);
});

test("only the requests are stored beside the story change", async () => {
  await render("/doc/two");
  await simulateNext();
  const dump = (await storage.dump())._unsafeUnwrap();
  expect(dump.requests).toHaveLength(3);
  // Each story record's identity is kept there, whoever adds it.
  for (const empty of ["agentRecords", "talkRecords", "treeRecords"] as const)
    expect(
      (dump[empty] ?? []).filter(({ kind }) => kind !== "story-identity"),
    ).toEqual([]);
  const stored = JSON.stringify({ ...dump, requests: [] });
  expect(stored).not.toContain(NOTES);
  expect(stored).not.toContain("Hold the line.");
});

test("every move is there in full, with the request it came from", async () => {
  await simulateScene();
  const mara = strip()?.querySelector<HTMLDetailsElement>(
    ".simulate-moves details",
  );
  expect(mara?.textContent).toContain("Mara");
  for (const words of [
    "wants cuts the rope",
    "Hold the line.",
    "The water is rising.",
    "the tide turned",
  ])
    expect(mara?.textContent).toContain(words);
  expect(strip()?.textContent).toContain("They cut the bell loose.");
  await press("What was sent for Mara");
  await until(
    () =>
      document
        .querySelector("dialog")
        ?.textContent?.includes("You are Mara") === true,
    "the request",
  );
  expect(document.querySelector("dialog")?.textContent).not.toContain(NOTES);
});

test("what the Director got wrong and a call that failed are said", async () => {
  moves.Joen = { status: 400 };
  directions = [
    direct([{ name: "Mara cuts the rope", reveals: ["fact:nothing"] }]),
  ];
  await simulateScene();
  expect(await beats("two")).toEqual(["Mara cuts the rope"]);
  expect(strip()?.textContent).toContain("Failed.");
  expect(button("What was sent for Joen")).toBeDefined();
  expect(strip()?.textContent).toContain(
    "Beat 1, what it reveals: “fact:nothing”, because there is no such record",
  );
});

test("a run with nothing usable says so, and writes nothing", async () => {
  directions = [direct([]), { status: 400 }];
  await render("/doc/two");
  const before = await now();
  await simulateNext();
  expect(strip()?.textContent).toContain(
    "The Director gave no beats, so nothing was written.",
  );
  expect(await now()).toEqual(before);
  expect(active()).toBe("two");
  // Asked again, it fails, which is said too.
  await press("Regenerate Director");
  await ended();
  expect(strip()?.textContent).toContain("Failed.");
  expect(await now()).toEqual(before);
});

test("Stop keeps the moves that came, and nothing is written", async () => {
  moves.Joen = null;
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await press("Run");
  await until(() => sims()[0]?.answered === 1, "Mara's move");
  // Leaving would lose it, so it is asked to be stopped first.
  expect(preventDeparture(services, "leaving this world")).toBe(
    "Finish or stop generation before leaving this world.",
  );
  const target = new EventTarget();
  const release = protectBrowserUnload(services, target);
  const unload = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  release();

  await press("Stop");
  await ended();
  expect(services.simulations.isBusy()).toBe(false);
  expect(strip()?.textContent).toContain(
    "Stopped. 1 move came back, and nothing was written.",
  );
  expect(strip()?.textContent).toContain("cuts the rope");
  expect(sent.filter(({ player }) => player === null)).toEqual([]);
  expect(await beats("two")).toEqual([]);
  expect(preventDeparture(services, "leaving this world")).toBeNull();
  // With a move there is something to direct.
  await press("Ask the Director again");
  await ended();
  expect(await beats("two")).toHaveLength(3);
});

/** Longer than a stopped call takes to be over. */
const settled = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, settles + 40)));
const idle = () => {
  expect(sims().map(({ running }) => running)).toEqual([null]);
  expect(services.simulations.isBusy()).toBe(false);
  expect(button("Run")).toBeDefined();
  expect(button("Stop")).toBeUndefined();
  expect(preventDeparture(services, "leaving this world")).toBeNull();
};

test("a call that is over only after Stop changes nothing", async () => {
  moves.Joen = null;
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await press("Run");
  await until(() => sims()[0]?.answered === 1, "Mara's move");
  await press("Stop");
  await ended();
  const stopped = sims();
  await settled();
  expect(sims()).toEqual(stopped);
  idle();
});

test("a second Run waits for the first to stop, and hears nothing of its calls", async () => {
  moves = { Mara: null, Joen: null };
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await press("Run");
  await until(() => sent.length === 2, "both to be asked");
  await act(async () => {
    const [first] = sims();
    services.simulations.stop(first?.id ?? "");
    // Still stopping, so this is no second one.
    void services.simulations.run("two", "scene");
    expect(sims()).toEqual(first ? [first] : []);
  });
  await ended();
  expect(sent).toHaveLength(2);
  settles = 60;
  await press("Run");
  await until(() => sent.length === 4, "both to be asked again");
  // The first run's calls are over by now, and this one's are not.
  await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
  expect(sims().map(({ answered, running }) => [answered, running])).toEqual([
    [0, "players"],
  ]);
  await press("Stop");
  await ended();
  await settled();
  idle();
});

test("late calls of a stopped run don't reach the Director's second answer, nor do its own", async () => {
  moves.Joen = null;
  directions = [null];
  settles = 60;
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await press("Run");
  await until(() => sims()[0]?.answered === 1, "Mara's move");
  await press("Stop");
  await ended();
  await press("Ask the Director again");
  await until(() => sent.length === 3, "the Director to be asked");
  await settled();
  // Joen's call is over, and the Director still answers.
  expect(sims()[0]).toMatchObject({ running: "director", answered: 1 });
  await press("Stop");
  await ended();
  await settled();
  idle();
  expect(await beats("two")).toEqual([]);
});

test("a run goes on when its scene is left, and is stopped from there or on the way back", async () => {
  moves.Joen = null;
  await placed();
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  await press("Run");
  await until(() => sims()[0]?.answered === 1, "Mara's move");
  await act(async () => workspace.commands.showTab("one"));
  await until(() => strip() === null, "the other page");
  expect(services.simulations.isBusy()).toBe(true);
  await act(async () => workspace.commands.showTab("two"));
  await until(() => button("Stop") !== undefined, "Stop");
  await press("Stop");
  await act(async () => workspace.commands.showTab("one"));
  await settled();
  expect(services.simulations.isBusy()).toBe(false);
  await act(async () => workspace.commands.showTab("two"));
  await until(() => strip() !== null, "the strip");
  idle();
});

test("a scene with no place in story time is placed first, and not guessed", async () => {
  await render("/doc/two");
  await press("Simulate", view.querySelector(".document-ways"));
  // Run and Place go to what is missing, and mark it.
  for (const name of ["Run", "Place the scene"]) {
    button(name)?.focus();
    await press(name);
    expect(sims()).toEqual([]);
    expect(document.activeElement).toBe(event());
    expect(event()?.getAttribute("aria-invalid")).toBe("true");
  }
  expect(event()?.value).toBe("");
  await choose("Event", "storm");
  await press("Run");
  expect(sims()).toEqual([]);
  expect(document.activeElement).toBe(button("Place the scene") ?? null);
  await press("Place the scene");
  await until(() => event() === null, "the scene to be placed");
  expect((await now()).scenes[1]?.depicts).toEqual(["storm"]);
  await press("Run");
  await ended();
  expect(await beats("two")).toHaveLength(3);
});

test("Run goes to each thing the next scene still needs, and asks nobody", async () => {
  await render("/doc/two");
  await press("Simulate", view.querySelector(".what-next"));
  expect(strip()?.hasAttribute("data-asked")).toBe(false);
  await press("Run");
  expect(document.activeElement).toBe(event());
  expect(event()?.getAttribute("aria-invalid")).toBe("true");
  await choose("Event", "storm");
  expect(event()?.hasAttribute("aria-invalid")).toBe(false);
  for (const each of [
    ...(strip()?.querySelectorAll<HTMLElement>(".next-link") ?? []),
  ])
    await act(async () => each.click());
  await press("Run");
  expect(document.activeElement).toBe(button("Add a character") ?? null);
  expect(sent).toEqual([]);
});

test("without a model, Run goes to where one is set up", async () => {
  data.delete("worldcrafter:w1:backend-profile");
  await render("/doc/two");
  await press("Simulate", view.querySelector(".what-next"));
  await choose("Event", "storm");
  await press("Run");
  expect(document.activeElement?.textContent).toBe("Set up a model");
  expect(sent).toEqual([]);
});

const SECOND = direct([{ name: "Joen lets go" }, { name: "The boat drifts" }]);

test("Regenerate Director asks nobody else, and replaces the beats nobody touched, with one Undo", async () => {
  directions = [THREE, SECOND];
  await run([
    {
      type: "addBeat",
      sceneId: "two",
      id: "mine",
      name: "My own beat",
      summary: "",
      purpose: "",
    },
  ]);
  await simulateScene();
  await press("Regenerate Director");
  await ended();
  expect(await beats("two")).toEqual([
    "My own beat",
    "Joen lets go",
    "The boat drifts",
  ]);
  expect(sent.filter(({ player }) => player !== null)).toHaveLength(2);
  const [, again] = sent.filter(({ player }) => player === null);
  expect(again?.body).toContain("cuts the rope");
  // It isn't shown the beats it is to replace.
  expect(again?.body).not.toContain("The bell sinks");
  await until(() => button("Undo") !== undefined, "the Undo");
  await press("Undo");
  await until(() => sims()[0]?.changes.length === 2, "two changes");
  await until(
    () => strip()?.textContent?.includes("undone") === true,
    "the Undo",
  );
  expect(await beats("two")).toEqual([
    "My own beat",
    "Mara cuts the rope",
    "Joen dives",
    "The bell sinks",
  ]);
  // The first change is uncovered, with its own Undo.
  await press("Undo");
  await until(() => button("Undo") === undefined, "the first one's Undo");
  expect(await beats("two")).toEqual(["My own beat"]);
});

test("Regenerate Director keeps what was reworded, moved or written under", async () => {
  directions = [
    direct([
      { name: "A" },
      { name: "B" },
      { name: "C" },
      { name: "D" },
      { name: "E" },
    ]),
    SECOND,
  ];
  await simulateScene();
  const session = workspace.session("two");
  if (!session) throw new Error("no session");
  const controller = getPassagesController(session);
  const [a, , , , e] = beatsOfScene(await now(), "two");
  await act(async () => {
    (
      await controller.updateBeat(a?.id ?? "", { name: "A, reworded" })
    )._unsafeUnwrap();
    // B gets the scene's paragraph.
    const b = controller.state.get().beats[1];
    (await controller.anchorBlocks(["two-p"], b?.id ?? ""))._unsafeUnwrap();
  });
  // E goes to the front.
  await run([{ type: "moveBeat", sceneId: "two", id: e?.id ?? "", index: 0 }]);
  await press("Regenerate Director");
  await ended();
  expect(await beats("two")).toEqual([
    "E",
    "A, reworded",
    "B",
    "Joen lets go",
    "The boat drifts",
  ]);
  expect(strip()?.textContent).toContain("Kept");
  expect(controller.state.get().anchors["two-p"]).toBeDefined();
});

test("a second answer that fails leaves the beats as they are", async () => {
  directions = [THREE, { status: 400 }, "not json", SECOND];
  await simulateScene();
  for (let i = 0; i < 2; i++) {
    await press(i === 0 ? "Regenerate Director" : "Ask the Director again");
    await ended();
    expect(strip()?.textContent).toContain("Failed.");
    expect(await beats("two")).toHaveLength(3);
  }
  await press("Ask the Director again");
  await ended();
  expect(await beats("two")).toEqual(["Joen lets go", "The boat drifts"]);
});

test("once the run is undone, Regenerate Director adds the scene again", async () => {
  directions = [THREE, SECOND];
  await render("/doc/two");
  await simulateNext();
  await until(() => button("Undo") !== undefined, "the Undo");
  await press("Undo");
  await until(() => active() === "two" && strip() !== null, "the way back");
  await press("Regenerate Director");
  await ended();
  expect(await titles()).toHaveLength(3);
  expect(await beats(active())).toEqual(["Joen lets go", "The boat drifts"]);
});

test("a change upstream is one press and one Undo, and one that wasn't checked has no button", async () => {
  directions = [
    direct([{ name: "Mara cuts the rope" }], {
      retconSuggestions: [
        {
          change: "Mara grew up on the boat",
          why: "She would know where to cut.",
          edit: {
            facts: [{ ref: "fact:raised", text: "Mara grew up on the boat" }],
          },
        },
        { change: "Something vague", why: "", edit: null },
      ],
    }),
  ];
  await simulateScene();
  const [first, second] =
    strip()?.querySelectorAll(".simulate-upstream > li") ?? [];
  expect(second?.textContent).toContain(
    "Not checked. No edit was given with it.",
  );
  expect(button("Make this change", second ?? null)).toBeUndefined();
  await press("Make this change", first);
  await until(() => button("Undo", first) !== undefined, "its Undo");
  expect((await now()).facts.map(({ text }) => text)).toEqual([
    "Mara grew up on the boat",
  ]);
  await press("Undo", first);
  await until(() => button("Redo", first) !== undefined, "it to be undone");
  expect((await now()).facts).toEqual([]);
  // The beats are another change, and stayed.
  expect(await beats("two")).toEqual(["Mara cuts the rope"]);
});

test("Regenerate Director and a second Run show their own changes upstream, moves and requests", async () => {
  const suggests = (change: string, edit: object | null) =>
    direct([{ name: change }], {
      retconSuggestions: [{ change, why: "", edit }],
    });
  const reveals = (id: string, text: string) => ({
    facts: [{ ref: `fact:${id}`, text }],
    scenes: [{ ref: "scene:one", reveals: [`fact:${id}`] }],
  });
  directions = [
    suggests("Vague", null),
    suggests("Bell", reveals("bell", "The bell is stolen.")),
    suggests("Rope", reveals("rope", "The rope is new.")),
  ];
  await simulateScene();
  const upstream = () =>
    strip()?.querySelector(".simulate-upstream")?.textContent ?? "";
  expect(upstream()).toContain("Not checked");
  await press("Regenerate Director");
  await ended();
  expect(upstream()).toContain("“The bell is stolen.” first reaches");
  // One checked edit after another, in the same place.
  await press("Regenerate Director");
  await ended();
  expect(upstream()).toContain("“The rope is new.” first reaches");
  expect(upstream()).not.toContain("stolen");

  const opened = strip()?.querySelector("details");
  await act(async () => opened?.setAttribute("open", ""));
  moves.Mara = move("lets the tiller go");
  directions = [suggests("Sail", reveals("sail", "The sail is torn."))];
  await press("Run");
  await ended();
  expect(upstream()).toContain("“The sail is torn.” first reaches");
  expect(upstream()).not.toContain("rope is new");
  const shown = strip()?.querySelector(".simulate-moves")?.textContent;
  expect(shown).toContain("lets the tiller go");
  expect(shown).not.toContain("cuts the rope");
  expect(strip()?.querySelector("details[open]")).toBeNull();
  await press("What was sent for the Director");
  await until(
    () =>
      document.querySelector("dialog")?.textContent?.includes("Answer") ===
      true,
    "the request",
  );
  for (const summary of document.querySelectorAll<HTMLElement>(
    "dialog summary",
  ))
    await act(async () => summary.click());
  expect(document.querySelector("dialog")?.textContent).toContain(
    "lets the tiller go",
  );
});

test("Regenerate Director keeps every beat while Write drafts one", async () => {
  directions = [THREE, SECOND];
  await simulateScene();
  const slot = writingSlot(services.documentWork, "two");
  let release = () => {};
  void slot.operate(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  expect(slot.busy()).toBe(true);
  await press("Regenerate Director");
  await ended();
  expect((await beats("two")).slice(0, 3)).toEqual([
    "Mara cuts the rope",
    "Joen dives",
    "The bell sinks",
  ]);
  release();
});

test("what was chosen and typed is there after a reload, and nowhere in the story", async () => {
  await render("/doc/two");
  await press("Simulate", view.querySelector(".what-next"));
  await choose("Event", "storm");
  await type("What they all see and hear", SITUATION);
  await type("Secret from the characters", NOTES);
  await press("Take out Joen");
  close();
  await render("/doc/two");
  await until(() => strip() !== null, "the strip");
  const fields = [...(strip()?.querySelectorAll("textarea") ?? [])];
  expect(fields.map(({ value }) => value)).toEqual([SITUATION, NOTES]);
  expect(button("Take out Joen")).toBeUndefined();
  expect(button("Take out Mara")).toBeDefined();
  expect(button("Run")?.getAttribute("aria-disabled")).toBeNull();
  expect(
    [...data.keys()].filter((key) => data.get(key)?.includes(NOTES)),
  ).toEqual(["worldcrafter:w1:simulate"]);
  expect(JSON.stringify((await storage.dump())._unsafeUnwrap())).not.toContain(
    NOTES,
  );
});
