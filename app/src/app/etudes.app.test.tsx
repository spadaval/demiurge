import { describe, expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { newStory, type Story } from "~/story/story";
import { pickMenu } from "~/test/menu";
import {
  button,
  buttons,
  click,
  field,
  fill,
  saved,
  settle,
  showWorld,
  until,
  worldPages,
} from "~/test/world-page";
import { WORLD_FRAME } from "~/time/timeline";

worldPages();

const event = (id: string, label: string, year: number): StoryCommand[] => [
  { type: "addEvent", id, label, summary: "" },
  {
    type: "setPosition",
    event: id,
    frame: WORLD_FRAME,
    position: { start: year, end: year + 1 },
  },
];

const base: Story = applyStoryCommands(newStory("", 1), [
  ...event("sluice", "The sluice cracks", 1),
  ...event("siege", "The siege", 12),
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addScene", id: "one", title: "Low water", summary: "" },
  { type: "setSceneEvents", id: "one", depicts: ["siege"] },
  {
    type: "addDrive",
    id: "bells",
    actorId: null,
    want: "Ring the bells",
    stakes: "",
    method: "",
  },
  {
    type: "setEtude",
    id: "rot",
    title: "The Quiet Subsidence",
    summary: "The city sinks.",
    scope: "world",
    since: "sluice",
  },
  {
    type: "setEtude",
    id: "doubt",
    title: "Mara’s doubt",
    summary: "",
    scope: "story",
  },
  {
    type: "setEtudeLink",
    etudeId: "rot",
    target: { kind: "actor", id: "mara" },
  },
])._unsafeUnwrap().story;

const titles = (view: HTMLElement) =>
  [...view.querySelectorAll(".etude-title")].map((e) => e.textContent);
const etude = (view: HTMLElement, title: string) => {
  const found = [...view.querySelectorAll<HTMLElement>(".etude")].find(
    (e) => e.querySelector(".etude-title")?.textContent === title,
  );
  if (!found) throw new Error(`no Etude ${title}`);
  return found;
};
const choose = async (view: HTMLElement, group: string, name: string) => {
  const option = [
    ...view.querySelectorAll<HTMLLabelElement>(
      `[role="radiogroup"][aria-label="${group}"] label`,
    ),
  ].find((l) => l.textContent === name);
  if (!option) throw new Error(`no ${name} in ${group}`);
  await click(option.querySelector("input") ?? option);
};
async function stored(done: (story: Story) => boolean) {
  for (let i = 0; i < 60; i++) {
    const story = await saved();
    if (done(story)) return story;
    await settle();
  }
  throw new Error("it was never saved");
}

describe("the Etudes page", () => {
  test("lists each with how it stands, its time and its links", async () => {
    const { view } = await showWorld(base, { at: "etudes" });
    expect(titles(view)).toEqual(["The Quiet Subsidence", "Mara’s doubt"]);
    const rot = etude(view, "The Quiet Subsidence");
    expect(rot.dataset.status).toBe("active");
    expect(rot.querySelector(".row-line")?.textContent).toBe(
      "Active · World · The sluice cracks 1 → still to end",
    );
    expect(rot.querySelector("dl")?.textContent).toBe("InvolvedMara");
    expect(
      etude(view, "Mara’s doubt").querySelector(".row-line")?.textContent,
    ).toBe("Dormant · Story · in no scene yet");
    // What belongs to nobody yet is here to be taken up.
    expect(view.textContent).toContain("Nobody’s motivations yet");
    expect(view.textContent).toContain("Ring the bells");
  });

  test("shows those of one scope, in one state, as of a scene", async () => {
    const { view } = await showWorld(base, { at: "etudes" });
    await choose(view, "Scope", "Story");
    expect(titles(view)).toEqual(["Mara’s doubt"]);
    await choose(view, "State", "Active");
    expect(titles(view)).toEqual([]);
    expect(view.textContent).toContain("No active story Etudes.");
    await choose(view, "Scope", "All");
    expect(titles(view)).toEqual(["The Quiet Subsidence"]);
  });

  test("one is added, linked, ended and removed", async () => {
    const { view } = await showWorld(base, { at: "etudes" });
    await click(button(view, "Add Etude"));
    await fill(field(view, "Title"), "The long fog");
    await fill(field(view, "Begins at"), "siege");
    await click(button(view, "Add"));
    await until(() => titles(view).includes("The long fog"));
    const fog = (await saved()).etudes.find((e) => e.title === "The long fog");
    expect(fog).toMatchObject({
      title: "The long fog",
      scope: "world",
      since: "siege",
    });

    await pickMenu(view, "Add to the Etude in The long fog", "Event");
    await fill(field(view, "Event"), "event:siege");
    await click(button(view, "Add"));
    await stored(({ etudeLinks }) => etudeLinks.length === 2);
    await click(button(view, "Remove “The siege” from “The long fog”"));
    await stored(({ etudeLinks }) => etudeLinks.length === 1);

    await pickMenu(view, "More actions for The Quiet Subsidence", "Edit");
    await fill(field(view, "Ends at"), "siege");
    await fill(field(view, "It is"), "abandoned");
    await click(button(view, "Save"));
    const { etudes } = await stored(({ etudes }) =>
      etudes.some((e) => e.outcome !== undefined),
    );
    expect(etudes.find(({ id }) => id === "rot")).toEqual({
      id: "rot",
      title: "The Quiet Subsidence",
      summary: "The city sinks.",
      scope: "world",
      since: "sluice",
      until: "siege",
      outcome: "abandoned",
    });

    await until(() => titles(view).includes("The Quiet Subsidence"));
    await pickMenu(
      view,
      "More actions for The Quiet Subsidence",
      "Remove Etude",
    );
    const after = await stored(({ etudes }) => etudes.length === 2);
    expect(after.etudeLinks).toEqual([]);
  });

  const line = (view: HTMLElement, title: string) =>
    etude(view, title).querySelector(".row-line")?.textContent;
  const change = async (view: HTMLElement, title: string, scope: string) => {
    await pickMenu(view, `More actions for ${title}`, "Edit");
    await choose(
      view.querySelector<HTMLElement>(".etude-form") ?? view,
      "Scope",
      scope,
    );
    // Only a World one runs between events.
    expect(view.querySelector(".etude-ends") !== null).toBe(scope === "World");
    await click(button(view, "Save"));
    await until(() => titles(view).includes(title));
  };

  test("a World one made a Story one runs through its scenes, and back", async () => {
    const story = applyStoryCommands(base, [
      {
        type: "setEtudeLink",
        etudeId: "rot",
        target: { kind: "scene", id: "one" },
      },
    ])._unsafeUnwrap().story;
    const { view } = await showWorld(story, { at: "etudes" });
    const title = "The Quiet Subsidence";
    const world = "Active · World · The sluice cracks 1 → still to end";
    expect(line(view, title)).toBe(world);
    await change(view, title, "Story");
    expect(line(view, title)).toBe("Active · Story · 1 Low water");
    // The event it began at isn't lost to somebody who changes their mind.
    await change(view, title, "World");
    expect(line(view, title)).toBe(world);
  });

  test("a Story one made a World one isn't in its scenes' time", async () => {
    const story = applyStoryCommands(base, [
      {
        type: "setEtudeLink",
        etudeId: "doubt",
        target: { kind: "scene", id: "one" },
      },
    ])._unsafeUnwrap().story;
    const { view } = await showWorld(story, { at: "etudes" });
    expect(line(view, "Mara’s doubt")).toBe("Active · Story · 1 Low water");
    await change(view, "Mara’s doubt", "World");
    expect(line(view, "Mara’s doubt")).toBe("Active · World · all through");
  });

  test("a World one made a Story one is in no scene until one is linked", async () => {
    const { view } = await showWorld(base, { at: "etudes" });
    await change(view, "The Quiet Subsidence", "Story");
    expect(line(view, "The Quiet Subsidence")).toBe(
      "Dormant · Story · in no scene yet",
    );
  });

  test("a reader's tab has no controls that change it", async () => {
    const { view } = await showWorld(base, { at: "etudes", readOnly: true });
    expect(titles(view)).toHaveLength(2);
    const names = buttons(view).map(
      (b) => b.getAttribute("aria-label") ?? b.textContent ?? "",
    );
    expect(names.filter((name) => /^(Add|Remove)/.test(name))).toEqual([]);
  });

  test("an empty world is offered its first", async () => {
    const { view } = await showWorld(newStory("", 1), { at: "etudes" });
    expect(view.querySelector(".empty-sky")).not.toBeNull();
    await click(button(view, "Add Etude"));
    expect(field(view, "Title")).toBeDefined();
  });
});
