import { describe, expect, test } from "bun:test";
import { act } from "react";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { newStory, type Story } from "~/story/story";
import { pickMenu } from "~/test/menu";
import {
  button,
  buttons,
  click,
  field,
  fill,
  resize,
  saved,
  settle,
  showWorld,
  until,
  worldPages,
} from "~/test/world-page";
import { WORLD_FRAME } from "~/time/timeline";

worldPages();

const event = (id: string, label: string): StoryCommand => ({
  type: "addEvent",
  id,
  label,
  summary: "",
});
const person = (id: string, name: string): StoryCommand => ({
  type: "addActor",
  id,
  name,
  kind: "person",
  notes: "",
});
const inside = (id: string, parentEventId: string): StoryCommand => ({
  type: "setEventParent",
  event: id,
  parentEventId,
});

const takesPart = (id: string, role = ""): StoryCommand => ({
  type: "setParticipant",
  event: "flood",
  who: { kind: "actor", id },
  role,
});

/** A war with a day in it, and a gate that falls that day. */
const base: Story = applyStoryCommands(newStory("", 1), [
  {
    type: "setEraConfig",
    eras: [
      {
        id: "b",
        label: "BT",
        name: "Before Tide",
        direction: "backward",
        epoch: 0,
      },
      {
        id: "a",
        label: "AT",
        name: "After Tide",
        direction: "forward",
        epoch: 0,
      },
    ],
  },
  event("war", "The war"),
  event("day", "The long day"),
  event("gate", "The gate falls"),
  event("flood", "The flood"),
  inside("day", "war"),
  inside("gate", "day"),
  {
    type: "setPosition",
    event: "day",
    frame: WORLD_FRAME,
    position: { start: -12, end: -11 },
  },
  person("sena", "Sena"),
  person("oren", "Oren"),
  { type: "addScene", id: "wall", title: "On the wall", summary: "" },
])._unsafeUnwrap().story;

const show = (at = "timeline", story = base, readOnly = false) =>
  showWorld(story, { at, readOnly });
const panel = (view: HTMLElement) =>
  view.querySelector<HTMLElement>(".event-panel");
const editor = (view: HTMLElement) => {
  const found = view.querySelector<HTMLElement>(".event-editor");
  if (!found) throw new Error("no event editor");
  return found;
};
const link = (within: ParentNode, name: string) => {
  const found = [...within.querySelectorAll("a")].find(
    (a) => (a.getAttribute("aria-label") ?? a.textContent) === name,
  );
  if (!found) throw new Error(`no link ${name}`);
  return found;
};
/** A field written on the page, by its name. */
const text = (view: HTMLElement, label: string) => {
  const found = editor(view).querySelector<HTMLTextAreaElement>(
    `textarea[aria-label="${label}"]`,
  );
  if (!found) throw new Error(`no text ${label}`);
  return found;
};
const write = async (view: HTMLElement, label: string, words: string) => {
  const at = text(view, label);
  act(() => at.focus());
  await fill(at, words);
  await act(async () => at.blur());
};
const press = (at: Element, key: string) =>
  act(async () => {
    at.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
/** What a field holds, by its name in the list of them. */
const property = (view: HTMLElement, label: string) =>
  [...editor(view).querySelectorAll(".record-field")].find(
    (f) => f.querySelector("dt")?.textContent === label,
  );
const add = (view: HTMLElement, what: string, to = "The flood") =>
  pickMenu(view, `Add to the event in ${to}`, what);
const form = (view: HTMLElement) => {
  const found = editor(view).querySelector<HTMLElement>(".pick-form");
  if (!found) throw new Error("no form");
  return found;
};
const offered = (control: Element) =>
  [...control.querySelectorAll("option")].map((o) => o.textContent);

/** Waits until what is saved is as it should be. */
async function stored(done: (story: Story) => boolean) {
  for (let i = 0; i < 60; i++) {
    const story = await saved();
    if (done(story)) return story;
    await settle();
  }
  throw new Error("it was never saved");
}

describe("where an event opens", () => {
  test("beside the Timeline from 1080px, over the Timeline's own tab", async () => {
    await resize(1080);
    const { view, router, kept } = await show();
    expect(panel(view)).toBeNull();
    await click(link(view, "The flood"));
    expect(panel(view)?.getAttribute("aria-label")).toBe("Event: The flood");
    expect(document.activeElement).toBe(panel(view));
    expect(router.state.location.search).toEqual({ at: "timeline" });
    expect(view.querySelectorAll(".tab")).toHaveLength(1);
    expect(link(view, "The flood").getAttribute("aria-current")).toBe("true");

    // Another takes its place, from the list or from inside the panel.
    await click(link(view, "The war"));
    expect(text(view, "Title").value).toBe("The war");
    await click(link(editor(view), "The long day"));
    expect(text(view, "Title").value).toBe("The long day");
    expect(kept.get("worldcrafter:w1:timeline")).toContain('"beside":"day"');
  });

  test("closing it goes back to its row, by its button or by Escape", async () => {
    await resize(1600);
    const { view } = await show();
    for (const close of [
      () => click(button(editor(view), "Close event")),
      () => press(editor(view), "Escape"),
      // From a field with nothing typed in it.
      () => press(text(view, "Summary"), "Escape"),
    ]) {
      await click(link(view, "The flood"));
      await close();
      expect(panel(view)).toBeNull();
      expect(document.activeElement).toBe(link(view, "The flood"));
    }
    // Words typed are what Escape puts back first.
    await click(link(view, "The flood"));
    await fill(text(view, "Summary"), "Water");
    await press(text(view, "Summary"), "Escape");
    expect(text(view, "Summary").value).toBe("");
    expect(panel(view)).not.toBeNull();
  });

  test("its page is one click away, and a Ctrl-click opens it in a tab behind", async () => {
    await resize(1600);
    const { view, router } = await show();
    const onPage = () =>
      until(() => view.querySelector(".event-editor.page-sheet") !== null);
    await click(link(view, "The flood"));
    await click(link(editor(view), "Open as page"));
    await onPage();
    expect(router.state.location.search).toEqual({ at: "event:flood" });
    expect(panel(view)).toBeNull();
    expect(text(view, "Title").value).toBe("The flood");

    await act(async () => router.history.back());
    await until(() => panel(view) !== null);
    await act(async () => {
      link(view, "The war").dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
        }),
      );
    });
    // Behind the page, which stays as it is.
    await until(() => view.querySelectorAll(".tab").length === 2);
    expect(text(view, "Title").value).toBe("The flood");
    await click(link(view.querySelector(".page") as Element, "The war"));
    expect(text(view, "Title").value).toBe("The war");
    expect(panel(view)).not.toBeNull();
  });

  test("as a page below 1080px, and on its own address at any width", async () => {
    await resize(875);
    const { view, router } = await show();
    await click(link(view, "The flood"));
    await until(() => view.querySelector(".event-editor") !== null);
    expect(router.state.location.search).toEqual({ at: "event:flood" });
    expect(panel(view)).toBeNull();
    await resize(1600);
    expect(panel(view)).toBeNull();
    expect(editor(view).matches(".page-sheet")).toBe(true);
  });

  test("the panel waits while the page is too narrow for it, and goes with its event", async () => {
    await resize(1600);
    const { view, services } = await show();
    await click(link(view, "The flood"));
    await resize(900);
    expect(panel(view)).toBeNull();
    await resize(1600);
    expect(panel(view)).not.toBeNull();
    await act(async () => {
      await services.bible.edit({ type: "removeEvent", id: "flood" });
    });
    await until(() => panel(view) === null);
  });

  test("it opens beside the table too", async () => {
    await resize(1600);
    const { view } = await show();
    await click(
      view.querySelector<HTMLInputElement>(
        "input[value=table]",
      ) as HTMLInputElement,
    );
    await click(link(view, "The gate falls"));
    expect(panel(view)).not.toBeNull();
    await press(editor(view), "Escape");
    expect(document.activeElement).toBe(link(view, "The gate falls"));
  });
});

describe.each([
  ["in the panel", 1600, "timeline"],
  ["on its page", 875, "event:flood"],
])("an event's fields, %s", (_, width, at) => {
  const open = async (story = base) => {
    await resize(width);
    const shown = await show(at, story);
    if (at === "timeline") await click(link(shown.view, "The flood"));
    return shown;
  };

  test("the title and the summary save as they are left", async () => {
    const { view } = await open();
    await write(view, "Title", "The great\nflood");
    await write(view, "Summary", "The river takes the lower town.");
    const { timeline } = await stored(({ timeline }) =>
      timeline.events.some((e) => e.id === "flood" && e.summary !== ""),
    );
    expect(timeline.events.find((e) => e.id === "flood")).toMatchObject({
      label: "The great flood",
      summary: "The river takes the lower town.",
    });
    // A name is never empty.
    await write(view, "Title", "  ");
    expect(text(view, "Title").value).toBe("The great flood");
  });

  test("a year and an era date it, and another event places it", async () => {
    const { view } = await open();
    const when = () => property(view, "When") as HTMLElement;
    await click(button(when(), "Set date of “The flood”"));
    expect(document.activeElement).toBe(field(when(), "Year or date"));
    await fill(field(when(), "Year or date"), "312");
    await fill(field(when(), "Era"), "a");
    await fill(field(when(), "How exact"), "spring");
    await click(button(when(), "Set date"));
    await until(() => !when().querySelector("form"));
    expect(when().textContent).toBe("When312 ATspring");
    expect(
      (await saved()).timeline.positions.find((p) => p.event === "flood"),
    ).toMatchObject({ start: 312, end: 313, precision: "spring" });

    await click(button(when(), "312 AT, when “The flood” happens"));
    await click(when().querySelector("input[value=event]") as HTMLInputElement);
    await fill(field(when(), "Event"), "war");
    await click(button(when(), "Add"));
    await until(() => !when().querySelector("form"));
    expect(when().textContent).toContain("after The war");
  });

  test("it is put inside another event and taken out again", async () => {
    const { view } = await open();
    const select = () => partOf(view);
    expect(offered(select())).toEqual([
      "No other event",
      "The long day",
      "The gate falls",
      "The war",
    ]);
    await fill(select(), "day");
    await stored(({ timeline }) =>
      timeline.events.some(
        (e) => e.id === "flood" && e.parentEventId === "day",
      ),
    );
    await until(() => select().value === "day");
    // A first date starts in the era of what it is part of.
    await click(button(editor(view), "Set date of “The flood”"));
    expect(field(editor(view), "Era").value).toBe("b");
    await fill(select(), "");
    await stored(({ timeline }) =>
      timeline.events.some(
        (e) => e.id === "flood" && e.parentEventId === undefined,
      ),
    );
  });

  test("a participant is added, given another role and taken out", async () => {
    const { view } = await open();
    await add(view, "Participant");
    expect(document.activeElement).toBe(field(form(view), "Who"));
    await fill(field(form(view), "Who"), "actor:sena");
    await fill(field(form(view), "Role"), "opens the sluice");
    await click(button(form(view), "Add"));
    await until(() => view.querySelector(".participant") !== null);
    expect(text(view, "Role of Sena").value).toBe("opens the sluice");
    await click(button(editor(view), "Add a participant"));
    expect(offered(field(form(view), "Who"))).toEqual(["Choose one", "Oren"]);
    await fill(field(form(view), "Who"), "actor:oren");
    await click(button(form(view), "Add"));
    await until(() => view.querySelectorAll(".participant").length === 2);
    await write(view, "Role of Sena", "shuts the sluice");
    const { participants } = await stored(({ participants }) =>
      participants.some((p) => p.role === "shuts the sluice"),
    );
    expect(participants).toHaveLength(2);
    await pickMenu(view, "More actions for Sena", "Remove from the event");
    await until(() => view.querySelectorAll(".participant").length === 1);
  });

  test("causes and effects are linked both ways", async () => {
    const { view } = await open();
    await add(view, "Cause");
    await fill(field(form(view), "Cause"), "gate");
    await click(button(form(view), "Add"));
    await until(
      () => property(view, "Because of")?.querySelector("li") !== null,
    );
    await add(view, "Effect");
    await fill(field(form(view), "Effect"), "war");
    await click(button(form(view), "Add"));
    await until(() => !view.querySelector(".pick-form"));
    expect((await saved()).causes).toEqual([
      { cause: "flood", effect: "war" },
      { cause: "gate", effect: "flood" },
    ]);
    await click(button(editor(view), "Remove cause “The gate falls”"));
    await until(() => property(view, "Because of") === undefined);
    await click(button(editor(view), "Remove effect “The war”"));
    await until(() => property(view, "Leads to") === undefined);
    expect((await saved()).causes).toEqual([]);
  });

  test("an account is written, told by someone, rewritten and removed", async () => {
    const { view } = await open();
    await add(view, "Account");
    expect(document.activeElement).toBe(field(form(view), "Account"));
    await fill(field(form(view), "Account"), "The dam was cut.");
    await fill(field(form(view), "Told by"), "oren");
    await click(button(form(view), "Add"));
    await until(() => view.querySelector(".account") !== null);
    expect(view.querySelector(".account .row-line")?.textContent).toBe(
      "told by Oren",
    );
    await pickMenu(
      view,
      "More actions for The dam was cut.",
      "Add who tells it",
    );
    await fill(field(form(view), "Told by"), "sena");
    await click(button(form(view), "Add"));
    await stored(({ versions }) => versions[0]?.by.length === 2);
    await until(() => !view.querySelector(".pick-form"));
    await pickMenu(
      view,
      "More actions for The dam was cut.",
      "No longer told by Oren",
    );
    await stored(({ versions }) => versions[0]?.by.join() === "sena");
    await write(view, "Account", "The dam was opened.");
    await stored(({ versions }) => versions[0]?.text === "The dam was opened.");
    await until(
      () =>
        view.querySelector(
          "[aria-label='More actions for The dam was opened.']",
        ) !== null,
    );
    await pickMenu(
      view,
      "More actions for The dam was opened.",
      "Remove account",
    );
    await stored(({ versions }) => versions.length === 0);
  });

  test("a scene is linked and unlinked, beside the events it has", async () => {
    const story = applyStoryCommands(base, [
      { type: "setSceneEvents", id: "wall", depicts: ["gate"] },
    ])._unsafeUnwrap().story;
    const { view } = await open(story);
    await add(view, "Scene");
    await fill(field(form(view), "Scene"), "wall");
    await click(button(form(view), "Add"));
    await stored(({ scenes }) => scenes[0]?.depicts.join() === "gate,flood");
    await until(() => property(view, "Scenes")?.querySelector("li") !== null);
    const remove = buttons(editor(view)).find((b) =>
      b.getAttribute("aria-label")?.startsWith("Remove scene"),
    );
    await click(remove as HTMLButtonElement);
    await stored(({ scenes }) => scenes[0]?.depicts.join() === "gate");
  });

  test("a scene is linked and unlinked without taking its beats' events", async () => {
    const story = applyStoryCommands(base, [
      {
        type: "addBeat",
        sceneId: "wall",
        id: "watch",
        name: "The watch",
        summary: "",
        purpose: "",
      },
      {
        type: "setBeatEvents",
        sceneId: "wall",
        id: "watch",
        depicts: ["gate"],
      },
    ])._unsafeUnwrap().story;
    const { view } = await open(story);
    await add(view, "Scene");
    await fill(field(form(view), "Scene"), "wall");
    await click(button(form(view), "Add"));
    await stored(({ scenes }) => scenes[0]?.depicts.join() === "flood");
    await until(() => property(view, "Scenes")?.querySelector("li") !== null);
    const remove = buttons(editor(view)).find((b) =>
      b.getAttribute("aria-label")?.startsWith("Remove scene"),
    );
    await click(remove as HTMLButtonElement);
    const after = await stored(({ scenes }) => scenes[0]?.depicts.length === 0);
    expect(after.beats[0]?.depicts).toEqual(["gate"]);
  });
});

/** The one choice that is a field by itself. */
const partOf = (view: HTMLElement) =>
  editor(view).querySelector(
    "select[aria-label='Part of']",
  ) as HTMLSelectElement;

describe("the event editor", () => {
  test("an Etude is linked and unlinked", async () => {
    const story = applyStoryCommands(base, [
      {
        type: "setEtude",
        id: "fog",
        title: "The long fog",
        summary: "",
        scope: "world",
      },
    ])._unsafeUnwrap().story;
    const { view } = await show("event:flood", story);
    await add(view, "Etude");
    await fill(field(form(view), "Etude"), "fog");
    await click(button(form(view), "Add"));
    const { etudeLinks } = await stored(
      ({ etudeLinks }) => etudeLinks.length > 0,
    );
    expect(etudeLinks).toEqual([
      { etudeId: "fog", target: { kind: "event", id: "flood" } },
    ]);
    await until(() => property(view, "Etudes") !== undefined);
    expect(property(view, "Etudes")?.querySelector("a")?.textContent).toBe(
      "The long fog",
    );
    await click(button(view, "Remove Etude “The long fog”"));
    await stored(({ etudeLinks }) => etudeLinks.length === 0);
  });

  test("an event can't go inside itself or what is inside it", async () => {
    const { view } = await show("event:war");
    expect(offered(partOf(view))).toEqual(["No other event", "The flood"]);
  });

  test("a loop that sync made still shows, and can be undone here", async () => {
    const looped: Story = {
      ...base,
      timeline: {
        ...base.timeline,
        events: base.timeline.events.map((e) =>
          e.id === "war" ? { ...e, parentEventId: "gate" } : e,
        ),
      },
    };
    // Cut at the war, which sorts last, so the day is still in it.
    const { view } = await show("event:day", looped);
    expect(partOf(view).value).toBe("war");
    await fill(partOf(view), "");
    await stored(({ timeline }) =>
      timeline.events.some(
        (e) => e.id === "day" && e.parentEventId === undefined,
      ),
    );
  });

  test("words not saved go with the event from the panel to its page", async () => {
    await resize(1600);
    const { view } = await show();
    await click(link(view, "The flood"));
    await add(view, "Account");
    await fill(field(form(view), "Account"), "They say");
    await click(link(editor(view), "Open as page"));
    await until(() => view.querySelector(".event-editor.page-sheet") !== null);
    expect(field(form(view), "Account").value).toBe("They say");
  });

  test.each([
    ["is out", false],
    ["is being taken out", true],
  ])("a role typed for someone who %s doesn't bring them back", async (_, queued) => {
    const story = applyStoryCommands(base, [takesPart("sena")])._unsafeUnwrap()
      .story;
    const { view, services } = await show("event:flood", story);
    const role = text(view, "Role of Sena");
    act(() => role.focus());
    await fill(role, "opens the sluice");
    await act(async () => {
      const removing = services.bible.edit({
        type: "removeParticipant",
        event: "flood",
        who: { kind: "actor", id: "sena" },
      });
      // Left before the page, or the story, knows of it.
      if (queued) role.blur();
      await removing;
    });
    await until(() => view.querySelector(".participant") === null);
    await until(() => view.querySelector(".unfinished-summary") !== null);
    expect((await saved()).participants).toEqual([]);
    // The words are still there to copy, until they are let go.
    expect(view.querySelector(".unfinished-summary")?.textContent).toContain(
      "opens the sluice",
    );
    await click(button(editor(view), "Discard"));
    expect(view.querySelector(".unfinished-summary")).toBeNull();
  });

  test("adding someone just added elsewhere keeps the role they have", async () => {
    const { view, services } = await show("event:flood");
    await add(view, "Participant");
    await fill(field(form(view), "Who"), "actor:sena");
    await act(async () => {
      const adding = services.bible.edit(takesPart("sena", "drowns"));
      button(form(view), "Add").click();
      await adding;
    });
    await until(() => view.querySelector(".edit-report") !== null);
    expect(view.querySelector(".edit-report")?.textContent).toContain(
      "“Sena” is already in “The flood”.",
    );
    expect((await saved()).participants.map((p) => p.role)).toEqual(["drowns"]);
  });

  test("how exact a date is leaves a date set elsewhere as it is", async () => {
    const at = (start: number): StoryCommand => ({
      type: "setPosition",
      event: "flood",
      frame: WORLD_FRAME,
      position: { start, end: start + 1 },
    });
    const story = applyStoryCommands(base, [at(312)])._unsafeUnwrap().story;
    const { view, services } = await show("event:flood", story);
    await click(button(editor(view), "312 AT, when “The flood” happens"));
    await fill(field(editor(view), "How exact"), "spring");
    await act(async () => {
      const moving = services.bible.edit(at(400));
      button(editor(view), "Set date").click();
      await moving;
    });
    const { timeline } = await stored(({ timeline }) =>
      timeline.positions.some((p) => p.precision === "spring"),
    );
    expect(timeline.positions.find((p) => p.event === "flood")).toMatchObject({
      start: 400,
      end: 401,
    });
    const report = view.querySelector(".edit-report")?.textContent ?? "";
    expect(report).toContain("Saved the date of “The flood”.");
    expect(report).not.toContain("312 AT");
  });

  describe("who tells an account", () => {
    const told = applyStoryCommands(base, [
      person("mira", "Mira"),
      {
        type: "addVersion",
        id: "cut",
        event: "flood",
        text: "The dam was cut.",
        by: ["sena"],
      },
    ])._unsafeUnwrap().story;
    const menu = "More actions for The dam was cut.";
    const tellers = async () => (await saved()).versions.map((v) => v.by);
    const refused = async (view: HTMLElement, why: string) => {
      await until(() => view.querySelector(".edit-report") !== null);
      expect(view.querySelector(".edit-report")?.textContent).toContain(why);
    };

    test("taking one out keeps another added while the menu was open", async () => {
      const { view, services } = await show("event:flood", told);
      await pickMenu(view, menu, "No longer told by Sena", async () => {
        await act(async () => {
          await services.bible.edit({
            type: "updateVersion",
            id: "cut",
            by: ["sena", "oren"],
          });
        });
        await until(
          () =>
            view
              .querySelector(".account .row-line")
              ?.textContent?.includes("Oren") ?? false,
        );
      });
      await stored(({ versions }) => !versions[0]?.by.includes("sena"));
      expect(await tellers()).toEqual([["oren"]]);
    });

    test("adding one keeps those changed just ahead of it", async () => {
      const { view, services } = await show("event:flood", told);
      await pickMenu(view, menu, "Add who tells it");
      await fill(field(form(view), "Told by"), "oren");
      await act(async () => {
        const changing = services.bible.edit({
          type: "updateVersion",
          id: "cut",
          by: ["mira"],
        });
        button(form(view), "Add").click();
        await changing;
      });
      await stored(({ versions }) => versions[0]?.by.includes("oren") ?? false);
      expect(await tellers()).toEqual([["mira", "oren"]]);
    });

    test.each<[string, StoryCommand, string, string[][]]>([
      ["removed", { type: "removeVersion", id: "cut" }, "gone", []],
      [
        "given to another event",
        { type: "updateVersion", id: "cut", event: "war" },
        "about another event",
        [["sena"]],
      ],
    ])("an account just %s is left as it is", async (_, command, why, left) => {
      const { view, services } = await show("event:flood", told);
      await pickMenu(view, menu, "Add who tells it");
      await fill(field(form(view), "Told by"), "oren");
      await act(async () => {
        const changing = services.bible.edit(command);
        button(form(view), "Add").click();
        await changing;
      });
      await refused(view, `The account is ${why} now.`);
      expect(await tellers()).toEqual(left);
    });

    test("unmounting a focused account draft after the account moved refuses and keeps the new event intact", async () => {
      const { view, services } = await show("event:flood", told);
      const input = editor(view).querySelector<
        HTMLInputElement | HTMLTextAreaElement
      >('[aria-label="Account"]');
      if (!input) throw new Error("no Account field");
      await act(async () => {
        input.focus();
      });
      await fill(input, "Water spilled.");
      await act(async () => {
        await services.bible.edit({
          type: "updateVersion",
          id: "cut",
          event: "war",
          text: "Soldiers arrived.",
        });
      });
      await until(
        () =>
          view
            .querySelector(".edit-report")
            ?.textContent?.includes(
              "The account is about another event now.",
            ) ?? false,
      );
      const savedNow = await saved();
      expect(savedNow.versions).toHaveLength(1);
      expect(savedNow.versions[0]).toMatchObject({
        id: "cut",
        event: "war",
        text: "Soldiers arrived.",
      });
      expect(editor(view).textContent).toContain("Water spilled.");
    });

    test("removing an account queued behind moving it to another event refuses and leaves the moved account intact", async () => {
      const { view, services } = await show("event:flood", told);
      await pickMenu(view, menu, "Remove account", async () => {
        // Queue the move right before the click runs inside pickMenu.
        void services.bible.edit({
          type: "updateVersion",
          id: "cut",
          event: "war",
          text: "Soldiers arrived.",
        });
      });
      await refused(view, "The account is about another event now.");
      const savedNow = await saved();
      expect(savedNow.versions).toHaveLength(1);
      expect(savedNow.versions[0]).toMatchObject({
        id: "cut",
        event: "war",
        text: "Soldiers arrived.",
      });
    });
  });

  test("what changes at it is worked out, and what else names it is listed once", async () => {
    const flood = { kind: "event", id: "flood" } as const;
    const story = applyStoryCommands(base, [
      {
        type: "addKnowledge",
        id: "k",
        actor: "sena",
        how: "knows",
        what: flood,
        since: "flood",
      },
      { type: "addFact", id: "f", text: "It came at night.", about: [flood] },
    ])._unsafeUnwrap().story;
    const { view } = await show("event:flood", story);
    const under = (title: string) =>
      [...editor(view).querySelectorAll("section")].find(
        (s) => s.querySelector("h2")?.textContent === title,
      );
    expect(under("What changes here")?.querySelector("li")?.textContent).toBe(
      "Sena learned this",
    );
    expect(link(editor(view), "learned").getAttribute("href")).toContain(
      "knowledge",
    );
    expect(
      [...(under("Linked from")?.querySelectorAll("li a") ?? [])].map(
        (a) => a.textContent,
      ),
    ).toEqual(["It came at night."]);
    expect(view.textContent).not.toContain("Touched by");
  });

  test("what changes hands, fares worse or enters an Etude says so in its colour", async () => {
    const story = applyStoryCommands(base, [
      { type: "addObject", id: "lens", name: "Astrolabe", notes: "" },
      {
        type: "setEntityState",
        id: "held",
        subject: { kind: "object", id: "lens" },
        attribute: "heldBy",
        value: { kind: "actor", id: "oren" },
      },
      {
        type: "setEntityState",
        id: "taken",
        subject: { kind: "object", id: "lens" },
        attribute: "heldBy",
        event: "flood",
        value: { kind: "actor", id: "sena" },
      },
      {
        type: "setRelationship",
        id: "tie",
        from: { kind: "actor", id: "sena" },
        to: { kind: "actor", id: "oren" },
        kind: "mentors",
        inverseKind: "mentored by",
        note: "",
        until: "flood",
      },
      {
        type: "setEtude",
        id: "fog",
        title: "The long fog",
        summary: "",
        scope: "world",
        since: "flood",
      },
    ])._unsafeUnwrap().story;
    const { view } = await show("event:flood", story);
    const rows = [...editor(view).querySelectorAll(".event-changes > li")];
    expect(rows.map((li) => li.textContent)).toEqual([
      "Sena no longer mentors Oren",
      "Sena obtained Astrolabe",
      "Oren lost Astrolabe",
      "entered The long fog",
    ]);
    expect(
      rows.map((li) =>
        li.querySelector("[data-tone]")?.getAttribute("data-tone"),
      ),
    ).toEqual(["neutral", "good", "danger", "arc"]);
  });

  test("a reader's tab shows it without controls", async () => {
    const story = applyStoryCommands(base, [
      { type: "addCause", cause: "gate", effect: "flood" },
      {
        type: "setParticipant",
        event: "flood",
        who: { kind: "actor", id: "sena" },
        role: "opens the sluice",
      },
    ])._unsafeUnwrap().story;
    const { view } = await show("event:flood", story, true);
    expect(view.querySelector(".event-editor h1")?.textContent).toBe(
      "The flood",
    );
    expect(property(view, "Because of")?.textContent).toBe(
      "Because ofThe gate falls",
    );
    expect(
      editor(view).querySelectorAll(
        "textarea, select, .page-head button, .add-row",
      ),
    ).toHaveLength(0);
  });
});
