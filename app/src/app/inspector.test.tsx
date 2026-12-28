import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import documentsFile from "~/story/fixtures/lighthouse.documents.json";
import { loadStory, saveStory } from "~/story/store";
import { parseStory, type Story } from "~/story/story";
import { pickMenu } from "~/test/menu";
import { showHalf } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { parseAt, recordTouches } from "./inspector-model";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { createAppWorldStore } from "./world";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** The committed fixture: every story record kind, with linked scene prose. */
const lighthouse: Story = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const documents: StoredDocument[] = documentsFile;

let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

/**
 * A world holding the fixture's bible and scene documents, and an entry
 * document for Mara, as an actor's entry.
 */
/** The storage the last `setup` made, for tests that change it behind the app. */
let storage: StorageAdapter = createMemoryStorage();

async function setup(story: Story = lighthouse, readOnly = false) {
  storage = createMemoryStorage();
  for (const document of documents) {
    (await storage.documents.save(document))._unsafeUnwrap();
  }
  (
    await storage.documents.save({
      id: "entry-mara",
      title: "Mara",
      content: [{ type: "p", id: "m1", children: [{ text: "Keeper." }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore: keyValue(),
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  if (readOnly) return workspace;
  (
    await createAppWorldStore(workspace).execute({
      name: "attachEntry",
      payload: { documentId: "entry-mara", kind: "person" },
    })
  )._unsafeUnwrap();
  return workspace;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 5)));

async function render(workspace: Workspace, path: string) {
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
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
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () => {
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
  });
  const view = container;
  await until(
    () =>
      view.querySelector(".inspector-sheet, .prose, .collection-page") !== null,
  );
  return { view, router, services };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 40 && !done(); i++) await settle();
  if (!done()) throw new Error("timed out waiting for the view");
}

/** The sheet's title: a heading, or an article's title field. */
const title = (view: HTMLElement) => {
  const found = view.querySelector(".sheet-title");
  return found instanceof HTMLInputElement ? found.value : found?.textContent;
};

/** The rows of one part of an article, under its text. */
const part = (view: HTMLElement, label: string) =>
  [
    ...([...view.querySelectorAll(".dossier-part")]
      .find((each) => each.querySelector("h2")?.textContent === label)
      ?.querySelectorAll(".record-row") ?? []),
  ].map((row) => row.textContent);

/** Clicks the first link under `scope` whose text is `text`, and waits. */
async function follow(view: HTMLElement, text: string, scope = ".page") {
  const link = [...view.querySelectorAll<HTMLAnchorElement>(`${scope} a`)].find(
    (a) => a.textContent === text,
  );
  if (!link) throw new Error(`no link "${text}" in ${scope}`);
  const before = view.querySelector(".page")?.innerHTML;
  await act(async () => link.click());
  await until(() => view.querySelector(".page")?.innerHTML !== before);
  await settle();
}

/** What each row under a heading, or a list's label, reads. */
const rows = (view: HTMLElement, group: string) => {
  const section = [...view.querySelectorAll(".page section, .page ol")].find(
    (s) =>
      s.getAttribute("aria-label") === group ||
      s.querySelector(":scope > h2")?.textContent === group,
  );
  return [...(section?.querySelectorAll(".record-row") ?? [])].map(
    (row) => row.textContent ?? "",
  );
};

/** Opens a row's or the page's `⋯`, and chooses from it. */
async function choose(view: HTMLElement, name: string, item: string) {
  const opener = [
    ...view.querySelectorAll<HTMLButtonElement>(".page button"),
  ].find((b) => b.getAttribute("aria-label") === `More actions for ${name}`);
  if (!opener) throw new Error(`no menu for ${name}`);
  await act(async () => opener.click());
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>(".menu [role=menuitem]"),
  ].find((b) => b.textContent === item);
  if (!found) throw new Error(`no "${item}" for ${name}`);
  await act(async () => found.click());
}

/** A record's field, by its name. */
const fieldOf = (view: HTMLElement, label: string) =>
  [...view.querySelectorAll(".record-field")]
    .find((f) => f.querySelector("dt")?.textContent === label)
    ?.querySelector("dd")?.textContent;

const touchList = (view: HTMLElement, heading: string) => {
  const section = [...view.querySelectorAll(".touch-section")].find(
    (s) => s.querySelector("h2")?.textContent === heading,
  );
  return [...(section?.querySelectorAll(".touch-group") ?? [])].map(
    (group) => ({
      kind: group.querySelector("dt")?.textContent,
      refs: [...group.querySelectorAll("a, .ref-removed")].map(
        (a) => a.textContent,
      ),
    }),
  );
};

describe("the World inspector", () => {
  test("each half of the sidebar lists its own lenses, and counts only what waits for an answer", async () => {
    const { view } = await render(await setup(), "/world?at=timeline");
    const planning = () =>
      [...view.querySelectorAll("#sidebar-plan .rail-place")].map((row) => [
        row.querySelector(".rail-title")?.textContent,
        row.querySelector(".rail-count")?.textContent,
      ]);
    // The timeline is the World's, so the sidebar shows that half.
    expect(planning()).toEqual([
      ["Timeline", undefined],
      ["Etudes", undefined],
      ["Continuity", "1"],
      ["World rules", undefined],
    ]);
    expect(
      view.querySelector("#sidebar-plan [aria-current='page']")?.textContent,
    ).toBe("Timeline");
    await showHalf(view, "Manuscript");
    expect(planning()).toEqual([
      ["Scene order", undefined],
      ["Open questions", undefined],
      ["Scratchpad", undefined],
    ]);
  });

  test("an inspector sheet shows in the World tab, without scene controls", async () => {
    const { view } = await render(await setup(), "/world?at=timeline");
    const tab = view.querySelector(".tab[data-active='true']");
    expect(tab?.textContent).toBe("Timeline");
    expect(view.querySelector(".layers-button")).toBeNull();
    expect(view.querySelector(".stamp")).toBeNull();
    expect(view.querySelector(".inline-generate")).toBeNull();
  });

  test("the old Cast page's address opens the People folder in its tab", async () => {
    const { view, router, services } = await render(
      await setup(),
      "/world?at=cast",
    );
    await until(() => view.querySelector(".folder-index") !== null);
    expect(router.state.location.pathname).toBe("/folder");
    expect(services.workspace.tabs.get().open).toEqual([
      "sheet:folder/starter-people",
    ]);
    // What its people want is with each of them, and what lies between them
    // or is nobody's is here.
    expect(rows(view, "Nobody’s motivations yet")).toEqual([
      expect.stringContaining("Leave the island"),
    ]);
    expect(rows(view, "Motivations at odds")).toEqual([
      "Keep the lamp litMaraopposesSell the light to the crownKestrel Guild",
    ]);
  });

  test("a person's article has what they want", async () => {
    const { view } = await render(await setup(), "/world?at=actor:mara");
    expect(part(view, "Motivations")).toEqual([
      "Keep the lamp litShips founder on the reef · Rations the oilbegan at The storm · opposes Sell the light to the crown · flips into Leave the island at The wreck",
    ]);
  });

  test("a record's detail splits its touches, and its references cross the bible", async () => {
    const { view, router } = await render(
      await setup(),
      "/world?at=actor:mara",
    );
    await follow(view, "Keep the lamp lit");
    expect(title(view)).toBe("Keep the lamp lit");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe(
      "Motivation",
    );
    expect(view.querySelector(".tab[data-active='true']")?.textContent).toBe(
      "Keep the lamp lit",
    );
    // What it names is in its fields, so it isn't listed again.
    expect(fieldOf(view, "Whose")).toBe("Mara");
    expect(fieldOf(view, "Opposes")).toBe("Sell the light to the crown");
    expect(fieldOf(view, "Turn")).toContain(
      "flips into Leave the island at The wreck",
    );
    expect(touchList(view, "Linked to")).toEqual([]);
    expect(touchList(view, "Linked from")).toEqual([
      {
        kind: "Scenes",
        refs: ["1.1 Arrival", "1.2 The night the light failed"],
      },
    ]);

    // To an event, and from it to a scene, which opens its prose tab.
    await follow(view, "The wreck", ".record-fields");
    expect(title(view)).toBe("The wreck");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe("Event");
    expect(fieldOf(view, "When")).toContain("during The storm");
    expect(fieldOf(view, "Because of")).toBe("The storm");
    expect(part(view, "What changes here")).toEqual([
      "Ivo left Kestrel Guild",
      "Ivo began to believe The guild says the keeper let the lamp go dark.",
      "Mara turned Keep the lamp lit into Leave the islandThe wreck breaks her faith in the light.",
      "Leave the island began",
      "Barrels of oil became 1 of 12, 1 short of 2Spent in one night.",
    ]);
    // What it changes isn't said again of what names it.
    expect(touchList(view, "Linked from")).toEqual([]);
    await follow(view, "1.2 The night the light failed", ".event-properties");
    expect(router.state.location.pathname).toBe("/doc/doc-storm-night");
    await until(() => view.querySelector(".prose") !== null);
    // The report, records and prose all use the same preview slot.
    expect(view.querySelectorAll(".tab")).toHaveLength(1);
    expect(view.querySelector(".tab[data-preview]")?.textContent).toContain(
      "The night the light failed",
    );

    // Back returns to the record the reference came from.
    await act(async () => router.history.back());
    await until(() => title(view) === "The wreck");
    expect(router.state.location.search).toEqual({ at: "event:wreck" });
    expect(view.querySelectorAll(".tab")).toHaveLength(1);
    expect(view.querySelector(".tab[data-preview]")?.textContent).toBe(
      "The wreck",
    );
  });

  test("an actor's article holds its prose, and links the groups it joins", async () => {
    const { view, router } = await render(await setup(), "/world?at=actor:ivo");
    expect(title(view)).toBe("Ivo");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe("Person");
    expect(part(view, "Belongs to")).toEqual([
      "Kestrel Guildjoined at The storm · left at The wreck",
    ]);
    await follow(view, "Kestrel Guild", ".dossier-part");
    expect(title(view)).toBe("Kestrel Guild");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe(
      "Organization",
    );
    await act(async () =>
      router.navigate({ to: "/world", search: { at: "actor:mara" } }),
    );
    await until(() => title(view) === "Mara");
    // Mara's legacy entry became her article's document: her prose shows,
    // found by her record's documentId, not her name.
    await until(() => view.textContent?.includes("Keeper.") ?? false);
  });

  test("Open questions shows candidates, rejections, history and questions left open", async () => {
    const { view } = await render(await setup(), "/world?at=questions");
    expect(title(view)).toBe("Open questions");
    expect(rows(view, "Questions")).toEqual([
      "Why did Ivo leave the guild?answered",
      "Chosen: He owes the guild a ship.",
      "Ruled out: His brother drowned on the reef.Too neat.",
      "He wanted adventure.",
    ]);
    expect(view.querySelector(".superseded")?.textContent).toBe(
      "1 earlier answerHe wanted adventure. replaced by He owes the guild a ship.",
    );
    expect(rows(view, "Left open")).toEqual([
      "Who relit the lamp on the last night?The reader decides.left open",
    ]);

    // An answer opens its page; from there, what it touches.
    await follow(view, "He owes the guild a ship.");
    expect(title(view)).toBe("He owes the guild a ship.");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe(
      "Possible answer",
    );
    expect(fieldOf(view, "Would change")).toBe("Sell the light to the crown");
    expect(touchList(view, "Linked from")).toContainEqual({
      kind: "Knowledge",
      refs: ["Mara knows: He owes the guild a ship."],
    });
    await follow(view, "Why did Ivo leave the guild?", ".record-fields");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe(
      "Open question",
    );
  });

  test("Timeline lists events in story order and quantities", async () => {
    const { view } = await render(await setup(), "/world?at=timeline");
    expect(title(view)).toBe("Timeline");
    expect(view.querySelector(".when")?.textContent).toBe("day 3 to 6");
    expect(rows(view, "Events in order")[0]).toContain("1.1 Arrival");
    expect(rows(view, "Unplaced")).toEqual([
      "Set dateThe wreckduring The storm · 1.2 The night the light failed · because of The storm",
      "Set dateThe spring tideafter The storm",
    ]);
    expect(rows(view, "Quantities")).toEqual([
      "Berths3 at The storm3",
      "Hands at the light2 of 3, reaching more than half (2) at The storm2 of 3",
      "Barrels of oil9 of 12, reaching 2 at The storm · 1 of 12, 1 short of 2 at The wreck1 of 12",
    ]);
    await follow(view, "Barrels of oil");
    expect(view.querySelector(".inspector-kind")?.textContent).toBe("Quantity");
  });

  test("Scene order lists scenes, their years and the reader questions", async () => {
    const { view } = await render(await setup(), "/world?at=reader-order");
    expect(title(view)).toBe("Scene order");
    const reading = () =>
      [...view.querySelectorAll(".scene-order-row")].map((row) =>
        [
          row.querySelector(".row-number"),
          row.querySelector(".row-link"),
          row.querySelector(".visually-hidden"),
        ].map((part) => part?.textContent),
      );
    expect(reading()).toEqual([
      ["1.1", "Arrival", "in 3"],
      ["1.2", "The night the light failed", undefined],
      ["1.1", "Confession", undefined],
    ]);
    expect(view.querySelectorAll(".chronology-point")).toHaveLength(1);
    expect(rows(view, "Reader questions")).toEqual([
      "Will the light go out?never asked · not answered",
      "Why does Ivo come back?asked in 1.1 Arrival · answered in 1.1 Confession",
    ]);
  });

  test("a question answered before it opens is a break", async () => {
    const story: Story = {
      ...lighthouse,
      readerQuestions: [
        {
          id: "early",
          question: "Who rows in?",
          opensAt: "confession",
          answeredAt: "arrival",
        },
      ],
    };
    const { view } = await render(await setup(story), "/world?at=reader-order");
    expect(rows(view, "Reader questions")).toEqual([
      "Who rows in?asked in 1.1 Confession · answered in 1.1 Arrival · answered before it is asked",
    ]);
  });

  test("Contradictions are kept as story material, linked to their records", async () => {
    const story: Story = {
      ...lighthouse,
      // The wreck caused the storm too: a circle of causes.
      causes: [...lighthouse.causes, { cause: "wreck", effect: "storm" }],
    };
    const { view } = await render(
      await setup(story),
      "/world?at=contradictions",
    );
    expect(title(view)).toBe("Continuity");
    const kept = [...view.querySelectorAll(".contradictions > li")].map(
      (row) => row.textContent,
    );
    expect(kept).toHaveLength(2);
    expect(kept[1]).toBe(
      `These events are recorded as causing each other, in a circle: "The storm"; "The wreck".Circle of causes · The storm and The wreck`,
    );
    expect(view.querySelector(".inspector-sheet .notice-error")).toBeNull();

    // An event in a kept contradiction says so, and links back here.
    await follow(view, "The storm");
    await follow(view, "Timeline", ".rail");
    expect(rows(view, "Events in order")[0]).toContain("1 contradiction");
    await follow(view, "1 contradiction");
    expect(title(view)).toBe("Continuity");
  });

  test("a removed record reads as removed, and the World tab closes", async () => {
    const { view, router } = await render(
      await setup(),
      "/world?at=drive:gone",
    );
    expect(title(view)).toBe("Removed record");
    const close = view.querySelector<HTMLButtonElement>(
      ".tab[data-active='true'] .tab-close",
    );
    await act(async () => close?.click());
    await until(() => router.state.location.pathname === "/");
    expect(view.querySelector(".tab")).toBeNull();
  });
});

describe("the World inspector, in review", () => {
  test("story time is said in the clock's own unit", async () => {
    // The fixture's world clock counts days.
    const { view } = await render(await setup(), "/world?at=event:storm");
    const field = (label: string) =>
      [...view.querySelectorAll(".record-field")]
        .find((f) => f.querySelector("dt")?.textContent === label)
        ?.querySelector("dd")?.textContent;
    expect(field("When")).toStartWith("day 3 to 6");
    act(() => root?.unmount());
    container?.remove();

    // A year clock is said in dates.
    const inYears: Story = {
      ...lighthouse,
      timeline: {
        ...lighthouse.timeline,
        worldUnit: "year",
        positions: lighthouse.timeline.positions.map((p) =>
          p.event === "storm"
            ? { ...p, start: 1203, end: 1204, precision: null }
            : p,
        ),
      },
    };
    const years = await render(await setup(inYears), "/world?at=event:storm");
    expect(
      [...years.view.querySelectorAll(".record-field")]
        .find((f) => f.querySelector("dt")?.textContent === "When")
        ?.querySelector("dd")?.textContent,
    ).toStartWith("1203");
  });

  test("memberships keep the events they hold from and to", async () => {
    const story: Story = {
      ...lighthouse,
      memberships: [
        ...lighthouse.memberships,
        // Mara joins the guild for good, from the start.
        { id: "mara-in-guild", member: "mara", group: "guild" },
      ],
    };
    const { view } = await render(await setup(story), "/world?at=actor:ivo");
    expect(part(view, "Belongs to")).toEqual([
      "Kestrel Guildjoined at The storm · left at The wreck",
    ]);
    await follow(view, "The storm", ".dossier-part");
    expect(title(view)).toBe("The storm");
    act(() => root?.unmount());
    container?.remove();

    const guild = await render(await setup(story), "/world?at=actor:guild");
    // In story order: from the start first.
    expect(part(guild.view, "Members")).toEqual([
      "Mara",
      "Ivojoined at The storm · left at The wreck",
    ]);
  });

  test("choosing a view in the rail drawer closes the drawer", async () => {
    const { view } = await render(await setup(), "/world?at=timeline");
    const workspace = () => view.querySelector(".workspace");
    await act(async () =>
      view.querySelector<HTMLButtonElement>(".rail-toggle")?.click(),
    );
    expect(workspace()?.hasAttribute("data-rail-open")).toBe(true);
    await showHalf(view, "Manuscript");
    await follow(view, "Open questions", ".rail");
    expect(title(view)).toBe("Open questions");
    expect(workspace()?.hasAttribute("data-rail-open")).toBe(false);
  });

  test("the open inspector follows the bible as a command changes it", async () => {
    const { view, services } = await render(
      await setup(),
      "/world?at=timeline",
    );
    expect(view.querySelector(".page")?.textContent).not.toContain("Brine");
    // Written through the app's bible storage, as an agent's tool calls are.
    (
      await services.bible.execute({
        type: "addEvent",
        id: "brine",
        label: "Brine",
        summary: "",
      })
    )._unsafeUnwrap();
    await until(
      () =>
        view.querySelector(".page")?.textContent?.includes("Brine") === true,
    );
  });

  test("a failed read of the bible is a notice, until a read succeeds", async () => {
    const { view, services } = await render(
      await setup(),
      "/world?at=timeline",
    );
    const notice = () => view.querySelector(".notices .notice-error");
    expect(notice()).toBeNull();
    const good = (await storage.storyRecords.load("story"))._unsafeUnwrap();
    // Something writes a bible this build can't read.
    (
      await storage.storyRecords.save({
        ...good,
        data: { version: 1, premise: 5 },
      })
    )._unsafeUnwrap();
    await act(() => services.bible.refresh());
    expect(notice()?.textContent).toContain("The world could not be read");
    expect(notice()?.textContent).toContain("Showing the world as last read.");
    // The last good read stays on the sheet.
    expect(title(view)).toBe("Timeline");

    (await storage.storyRecords.save(good))._unsafeUnwrap();
    await act(async () =>
      [...view.querySelectorAll<HTMLButtonElement>(".notices button")]
        .find((b) => b.textContent === "Try again")
        ?.click(),
    );
    await until(() => notice() === null);
  });
});

describe("record touches", () => {
  test("split by which record names which", () => {
    const touches = recordTouches(lighthouse, {
      kind: "drive",
      id: "sell-light",
    });
    const refs = (list: NonNullable<typeof touches>["touches"]) =>
      list.flatMap((g) => g.touches.map((t) => `${t.ref.kind}:${t.ref.id}`));
    if (!touches) throw new Error("expected the drive");
    // It names its actor; the drives related to it, the scene that
    // presses it and the candidate that would touch it name it.
    expect(refs(touches.touches)).toEqual(["actor:guild"]);
    expect(refs(touches.touchedBy)).toEqual([
      "drive:keep-light",
      "drive:leave-island",
      "scene:storm-night",
      "candidate:debt",
    ]);
  });

  test("the World tab's place parses views and refs", () => {
    expect(parseAt(undefined)).toEqual({ kind: "view", view: "timeline" });
    expect(parseAt("cast")).toEqual({ kind: "people" });
    expect(parseAt("timeline")).toEqual({ kind: "view", view: "timeline" });
    expect(parseAt("candidate:why-leave/debt")).toEqual({
      kind: "record",
      ref: { kind: "candidate", questionId: "why-leave", id: "debt" },
    });
    expect(parseAt("nonsense")).toEqual({ kind: "unknown", text: "nonsense" });
  });
});

describe("direct edits in the World inspector", () => {
  const stored = async () => (await loadStory(storage))._unsafeUnwrap();

  /** The button named `name` (its label, or else its text). */
  const button = (view: HTMLElement, name: string) => {
    const found = [
      ...view.querySelectorAll<HTMLButtonElement>(".page button"),
    ].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
    if (!found) throw new Error(`no button "${name}"`);
    return found;
  };

  const field = <T extends HTMLInputElement | HTMLSelectElement>(
    view: HTMLElement,
    label: string,
  ) => {
    const found = [
      ...view.querySelectorAll<T>(".page input, .page select"),
    ].find((f) => f.getAttribute("aria-label") === label);
    if (!found) throw new Error(`no field "${label}"`);
    return found;
  };

  /** Sets a field's value the way React notices. */
  async function type(
    target: HTMLInputElement | HTMLSelectElement,
    value: string,
  ) {
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(target),
      "value",
    )?.set;
    await act(async () => {
      setter?.call(target, value);
      target.dispatchEvent(
        new Event(target instanceof HTMLSelectElement ? "change" : "input", {
          bubbles: true,
        }),
      );
    });
  }

  const report = (view: HTMLElement) =>
    view.querySelector(".edit-report")?.textContent ?? "";

  /** Clicks, then waits for the edit's report and the bible to show it. */
  async function edit(view: HTMLElement, target: HTMLElement) {
    await act(async () => target.click());
    await until(() => report(view) !== "");
    await settle();
  }

  const rail = (view: HTMLElement, name: string) =>
    [...view.querySelectorAll("#sidebar-plan .rail-place")]
      .find((row) => row.querySelector(".rail-title")?.textContent === name)
      ?.querySelector(".rail-count")?.textContent;

  test("choosing a candidate answers the question, with what may now be stale", async () => {
    const { view } = await render(await setup(), "/world?at=questions");
    await edit(view, button(view, "Choose “He wanted adventure.”"));
    const question = (await stored()).openQuestions.find(
      (q) => q.id === "why-leave",
    );
    expect(question?.answer).toBe("wanderlust");
    expect(rows(view, "Questions")).toContain("Chosen: He wanted adventure.");
    expect(report(view)).toStartWith("Chose “He wanted adventure.”.");
    // The trace the agent gets: the prose that reveals the old answer,
    // linked to its document.
    expect(report(view)).toContain(
      "May still state the old “Why did Ivo leave the guild?”",
    );
    const prose = [...view.querySelectorAll(".edit-report a")].find(
      (a) => a.getAttribute("href") === "/doc/doc-confession",
    );
    expect(prose).toBeDefined();
  });

  test("rejecting asks why; reopening puts it back, or reopens the question", async () => {
    const { view } = await render(await setup(), "/world?at=questions");
    expect(rail(view, "Open questions")).toBeUndefined();
    await choose(view, "He wanted adventure.", "Rule out…");
    await type(field(view, "Why reject “He wanted adventure.”?"), "Not him.");
    await edit(view, button(view, "Rule out"));
    const candidate = () =>
      stored().then((story) =>
        story.openQuestions
          .find((q) => q.id === "why-leave")
          ?.candidates.find((c) => c.id === "wanderlust"),
      );
    expect((await candidate())?.rejected).toBe("Not him.");
    expect(rows(view, "Questions")).toContain(
      "Ruled out: He wanted adventure.Not him.",
    );
    expect(view.querySelector(".edit-form")).toBeNull();

    await choose(view, "He wanted adventure.", "Reopen");
    await until(() => report(view).startsWith("Put "));
    await settle();
    expect((await candidate())?.rejected).toBeUndefined();

    await choose(view, "He owes the guild a ship.", "Reopen");
    await until(() => report(view).startsWith("Reopened "));
    await settle();
    const story = await stored();
    const question = story.openQuestions.find((q) => q.id === "why-leave");
    expect(question?.answer).toBeUndefined();
    expect(rows(view, "Questions")[0]).toBe("Why did Ivo leave the guild?");
    // The rail counts it undecided again.
    expect(rail(view, "Open questions")).toBe("1");
  });

  /** Alt and an arrow on a scene's row. */
  async function step(view: HTMLElement, name: string, key: string) {
    const link = [...view.querySelectorAll(".scene-order-row a")].find(
      (a) => a.textContent === name,
    );
    await act(async () => {
      link?.dispatchEvent(
        new KeyboardEvent("keydown", { key, altKey: true, bubbles: true }),
      );
    });
    await until(() => document.querySelector(".toast") !== null);
    await settle();
  }

  test("a scene moves one place in its chapter", async () => {
    const { view } = await render(await setup(), "/world?at=reader-order");
    await step(view, "The night the light failed", "ArrowUp");
    expect((await stored()).scenes.map((s) => s.id)).toEqual([
      "storm-night",
      "arrival",
      "confession",
    ]);
    const toast = document.querySelector(".toast");
    expect(toast?.textContent).toContain("Moved “The night the light failed”");
    const undo = [...(toast?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Undo",
    );
    await act(async () => undo?.click());
    await until(() => document.querySelector(".toast") === null);
    expect((await stored()).scenes.map((s) => s.id)).toEqual([
      "arrival",
      "storm-night",
      "confession",
    ]);
  });

  test("a scene at its chapter's edge joins the next chapter, and carries no chapter with it", async () => {
    const { view } = await render(await setup(), "/world?at=reader-order");
    const before = await stored();
    const night = before.scenes.find((s) => s.id === "storm-night");
    await step(view, "Confession", "ArrowUp");
    const after = await stored();
    expect(after.scenes.map((s) => s.id)).toEqual([
      "arrival",
      "storm-night",
      "confession",
    ]);
    const moved = after.scenes.find((s) => s.id === "confession");
    expect([moved?.bookId, moved?.chapterId]).toEqual([
      night?.bookId,
      night?.chapterId,
    ]);
    // The chapters themselves stay, and in their order.
    expect(after.chapters.map((c) => c.id)).toEqual(
      before.chapters.map((c) => c.id),
    );
  });

  test("text on a record saves when the writer leaves it, and a refused save keeps the words", async () => {
    const { view, services } = await render(
      await setup(),
      "/world?at=event:storm",
    );
    const summary = () =>
      view.querySelector<HTMLTextAreaElement>(
        "textarea[aria-label='Summary']",
      ) as HTMLTextAreaElement;
    const write = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        )?.set?.call(summary(), value);
        summary().dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const leave = () =>
      act(async () => {
        summary().focus();
        summary().blur();
      });
    const saved = async () =>
      (await stored()).timeline.events.find((e) => e.id === "storm")?.summary;
    await write("Three days of wind.");
    await leave();
    await until(() => report(view).startsWith("Saved summary"));
    expect(await saved()).toBe("Three days of wind.");

    const edit = services.bible.edit;
    Object.assign(services.bible, {
      edit: () =>
        errAsync({
          kind: "failure",
          operation: "save",
          message: "disk full",
          cause: null,
        }),
    });
    await write("Four days.");
    await leave();
    await until(() => view.querySelector(".record-problem") !== null);
    // The words outlive the page.
    await follow(view, "Timeline", ".rail");
    Object.assign(services.bible, { edit });
    await follow(view, "The storm");
    expect(summary().value).toBe("Four days.");
    await act(async () => button(view, "Try again").click());
    await until(() => view.querySelector(".record-problem") === null);
    expect(await saved()).toBe("Four days.");
  });

  test("the scene inspector distinguishes unnamed and unavailable containers", async () => {
    const { view } = await render(
      await setup({
        ...lighthouse,
        books: lighthouse.books.map((b) => ({ ...b, title: " " })),
        chapters: [],
        // Only a scene with no text has a page of its own.
        scenes: lighthouse.scenes.map(({ documentId: _, ...s }) => s),
      }),
      "/world?at=scene:storm-night",
    );
    expect(view.textContent).toContain("Untitled book › Chapter unavailable");
  });

  test("a written scene's record opens beside its text, with what it touches", async () => {
    const { view, router } = await render(
      await setup(),
      "/world?at=scene:confession",
    );
    await until(() => view.querySelector(".scene-details select") !== null);
    const [scene] = lighthouse.scenes.filter((s) => s.id === "confession");
    expect(router.state.location.pathname).toBe(`/doc/${scene?.documentId}`);
    expect(view.querySelectorAll(".tab")).toHaveLength(1);
    const part = (title: string) =>
      [
        ...(view
          .querySelector(`.scene-details [aria-label="${title}"]`)
          ?.querySelectorAll(".tool-row-main > a") ?? []),
      ].map((a) => a.textContent);
    // Its articles are with the world, and aren't listed again.
    expect(part("World")).toContain("The lamp");
    expect(part("Objects")).toEqual([]);
    expect(part("Reader questions")).toEqual(["Why does Ivo come back?"]);
  });

  test("a summary that wasn't saved as Details closed is still unfinished, and is there again", async () => {
    const { view, services } = await render(
      await setup(),
      "/world?at=scene:confession",
    );
    const summary = () =>
      view.querySelector<HTMLTextAreaElement>(
        ".scene-details textarea[aria-label='Summary']",
      );
    await until(() => summary() !== null);
    Object.assign(services.bible, {
      edit: () =>
        errAsync({
          kind: "failure",
          operation: "save",
          message: "disk full",
          cause: null,
        }),
    });
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(summary(), "He tells her.");
      summary()?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const details = [
      ...view.querySelectorAll<HTMLElement>(".document-ways button"),
    ].find((b) => b.textContent === "Details");
    await act(async () => details?.click());
    await settle();
    expect(summary()).toBeNull();
    expect([...services.records.pending.get().values()]).toEqual([
      { tab: "sheet:world/scene:confession", name: "Summary for Confession" },
    ]);
    await act(async () => details?.click());
    expect(summary()?.value).toBe("He tells her.");
  });

  test("a half written reason for a gap moves from a planned scene's page to its Details", async () => {
    const { view, router, services } = await render(
      await setup({
        ...lighthouse,
        drives: [],
        scenes: lighthouse.scenes.map(({ documentId, ...s }) =>
          s.id === "confession"
            ? { ...s, pressures: [] }
            : { ...s, ...(documentId && { documentId }) },
        ),
      }),
      "/world?at=scene:confession",
    );
    const reason = () =>
      view.querySelector<HTMLInputElement>("[aria-label$='Why is that fine?']");
    await pickMenu(
      view,
      "More actions for No motivation is tested in this scene yet.",
      "Leave it on purpose…",
    );
    await until(() => reason() !== null);
    await type(reason() as HTMLInputElement, "A breather");
    await act(async () => button(view, "Start writing").click());
    await until(() => view.querySelector(".prose") !== null);
    const [kept] = [...services.forms.all.get().values()];
    expect(kept?.tab).toBe("sheet:world/scene:confession");
    await act(() =>
      router.navigate({ to: "/world", search: { at: "scene:confession" } }),
    );
    await until(() => view.querySelector(".scene-details") !== null);
    expect(reason()?.value).toBe("A breather");
  });

  test("starting a planned scene turns its page into its text, with nothing open beside it", async () => {
    const { view, router } = await render(
      await setup({
        ...lighthouse,
        scenes: lighthouse.scenes.map(({ documentId, ...s }) =>
          s.id === "confession"
            ? s
            : { ...s, ...(documentId && { documentId }) },
        ),
      }),
      "/world?at=scene:confession",
    );
    await act(async () => button(view, "Start writing").click());
    await until(() => view.querySelector(".prose") !== null);
    await settle();
    expect(router.state.location.pathname).toStartWith("/doc/");
    expect(view.querySelectorAll(".tab")).toHaveLength(1);
    expect(view.querySelector(".scene-details")).toBeNull();
  });

  test("a scene's viewpoint is chosen from the cast", async () => {
    const { view } = await render(await setup(), "/world?at=scene:storm-night");
    await until(() => view.querySelector(".scene-details select") !== null);
    const select = view.querySelector<HTMLSelectElement>(
      "[aria-label='Viewpoint of “The night the light failed”']",
    );
    if (!select) throw new Error("no viewpoint control");
    await type(select, "ivo");
    await until(() => report(view) !== "");
    await settle();
    const scene = (await stored()).scenes.find((s) => s.id === "storm-night");
    expect(scene?.viewpoint).toBe("ivo");
    expect(select.value).toBe("ivo");
    expect(report(view)).toStartWith(
      "Told “The night the light failed” through “Ivo”.",
    );
  });

  test("a count's value is set at an event, and a contradiction it makes is kept and said", async () => {
    const { view } = await render(await setup(), "/world?at=count:oil");
    await type(field(view, "Value"), "5");
    await type(field<HTMLSelectElement>(view, "At event"), "tide");
    await edit(view, button(view, "Set"));
    const oil = (await stored()).counts.find((c) => c.id === "oil");
    expect(oil?.values.find((v) => v.at === "tide")?.value).toBe(5);
    expect(report(view)).toContain(
      'Count: "Barrels of oil" rises from 1 at "The wreck" to 5 at "The spring tide", though it only falls.',
    );
    expect(rail(view, "Continuity")).toBe("2");
    // The field is cleared for the next value.
    expect(field<HTMLInputElement>(view, "Value").value).toBe("");
  });

  test("a gap is marked deliberate with a reason, and unmarked", async () => {
    const { view } = await render(
      await setup(),
      "/world?at=drive:leave-island",
    );
    const gaps = () =>
      [...view.querySelectorAll(".record-gaps li .gap")].map(
        (g) => g.textContent,
      );
    expect(gaps()).toEqual([
      "Nobody has this motivation yet.",
      "Nothing opposes it yet.",
    ]);
    await choose(view, "Nothing opposes it yet.", "Leave it on purpose…");
    await type(
      field(view, "Nothing opposes it yet. Why is that fine?"),
      "Only the sea is against it.",
    );
    await edit(view, button(view, "Keep"));
    expect(gaps()).toEqual([
      "Nobody has this motivation yet.",
      "Left on purpose: Only the sea is against it.",
    ]);
    const marked = (await stored()).deliberateGaps;
    expect(JSON.stringify(marked)).toContain("Only the sea is against it.");

    await choose(
      view,
      "Left on purpose: Only the sea is against it.",
      "List it again",
    );
    await until(() => report(view).startsWith("Listed"));
    await settle();
    expect(gaps()).toEqual([
      "Nobody has this motivation yet.",
      "Nothing opposes it yet.",
    ]);
  });

  test("an edit says which scenes' prose its trace couldn't read", async () => {
    const workspace = await setup();
    // Confession's document is gone, and the storm's isn't valid content.
    (await storage.documents.delete("doc-confession"))._unsafeUnwrap();
    (
      await storage.documents.save({
        id: "doc-storm-night",
        title: "The night the light failed",
        content: [{ type: "p" }],
        updatedAt: 2,
      })
    )._unsafeUnwrap();
    const { view } = await render(workspace, "/world?at=questions");
    await edit(view, button(view, "Choose “He wanted adventure.”"));
    const unread = [...view.querySelectorAll(".edit-report-unread li")].map(
      (li) => [
        li.querySelector("a")?.textContent,
        li.querySelector(".touch-how")?.textContent,
      ],
    );
    expect(unread[0]).toEqual([
      "1.2 The night the light failed",
      expect.stringMatching(/^document doc-storm-night is not valid content: /),
    ]);
    expect(unread[1]).toEqual([
      "1.1 Confession",
      "document doc-confession does not exist",
    ]);
  });

  test("an edit that saved reads as saved when its prose can't be read after", async () => {
    const { view } = await render(await setup(), "/world?at=questions");
    // Reads of documents fail from here, and the workspace's reconnect
    // after the failure doesn't close the adapter, so what was saved can be
    // read. Its fields are read-only in its type, not in memory.
    const documents = storage.documents;
    Object.assign(storage, {
      close: () => {},
      documents: {
        ...documents,
        load: () =>
          errAsync({
            kind: "failure",
            operation: "load",
            message: "disk gone",
            cause: null,
          }),
      },
    });
    await edit(view, button(view, "Choose “He wanted adventure.”"));
    Object.assign(storage, { documents });
    expect(report(view)).toStartWith("Chose “He wanted adventure.”.");
    expect(view.querySelector(".edit-report")?.hasAttribute("data-error")).toBe(
      false,
    );
    expect(view.querySelector(".edit-report-unread")?.textContent).toContain(
      // The workspace's reconnect after the failure is what fails last.
      "1.1 Confessiondocument doc-confession could not be read: no reopen",
    );
    const question = (await stored()).openQuestions.find(
      (q) => q.id === "why-leave",
    );
    expect(question?.answer).toBe("wanderlust");
  });

  test("a refused edit says why, and changes nothing", async () => {
    const { view } = await render(await setup(), "/world?at=questions");
    // Removed behind the app's back, so the sheet still offers it.
    const { applyStoryCommand } = await import("~/story/commands");
    const removed = applyStoryCommand(await stored(), {
      type: "removeCandidate",
      questionId: "why-leave",
      id: "wanderlust",
    })._unsafeUnwrap().story;
    (await saveStory(storage, removed, 2))._unsafeUnwrap();
    await edit(view, button(view, "Choose “He wanted adventure.”"));
    expect(report(view)).toStartWith(
      "Not changed: candidate wanderlust does not exist.",
    );
    expect(view.querySelector(".edit-report")?.hasAttribute("data-error")).toBe(
      true,
    );
  });

  test("a read-only tab shows no controls", async () => {
    const { view } = await render(
      await setup(lighthouse, true),
      "/world?at=questions",
    );
    expect(view.querySelector("button.candidate-mark")).toBeNull();
    expect(view.querySelector(".page-head button")).toBeNull();
    await follow(view, "Scene order", ".rail");
    expect(view.querySelector(".page [draggable='true']")).toBeNull();
  });
});
