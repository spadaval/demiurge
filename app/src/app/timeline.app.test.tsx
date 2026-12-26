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
const inside = (id: string, parentEventId: string): StoryCommand => ({
  type: "setEventParent",
  event: id,
  parentEventId,
});
const date = (id: string, start: number, end = start + 1): StoryCommand => ({
  type: "setPosition",
  event: id,
  frame: WORLD_FRAME,
  position: { start, end },
});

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
  event("truce", "The truce"),
  event("lamps", "The lamps are lit"),
  event("flood", "The flood"),
  event("letter", "The letter"),
  event("plate", "The plate"),
  inside("day", "war"),
  inside("gate", "day"),
  inside("truce", "war"),
  date("war", -14, -10),
  date("day", -12),
  date("truce", -11),
  date("lamps", 3),
])._unsafeUnwrap().story;

const show = (story: Story = base, readOnly = false) =>
  showWorld(story, { readOnly });

/** Every event showing, under its era, stepped in by its depth. */
const outline = (view: HTMLElement) =>
  [...view.querySelectorAll(".era-title, .spine-item")].map((e) => {
    if (e.matches(".era-title")) return e.textContent;
    const depth = e
      .closest<HTMLElement>(".spine")
      ?.style.getPropertyValue("--depth");
    return `${"  ".repeat(Number(depth) + 1)}${e.querySelector(".row-link")?.textContent}`;
  });
const undated = (view: HTMLElement) => {
  const all = outline(view);
  return all.slice(all.indexOf("Unplaced") + 1).map((each) => each?.trim());
};
const item = (view: HTMLElement, name: string) => {
  const link = [...view.querySelectorAll(".spine-item .row-link")].find(
    (a) => a.textContent === name,
  );
  const row = link?.closest<HTMLElement>(".spine-item");
  if (!row) throw new Error(`no row ${name}`);
  return row;
};

describe("the spine", () => {
  test("groups events by era with their dates, and opens to what is inside one", async () => {
    const { view, kept } = await show();
    expect(outline(view)).toEqual([
      "Before Tide 14 to 11 BT",
      "  The war",
      "After Tide 3 AT",
      "  The lamps are lit",
      "Unplaced",
      "  The flood",
      "  The letter",
      "  The plate",
    ]);
    expect(item(view, "The war").querySelector(".when")?.textContent).toBe(
      "14 to 11 BT",
    );
    const fold = button(view, "2 nested in The war");
    expect(fold.textContent).toBe("2 nested");
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await click(fold);
    await click(button(view, "1 nested in The long day"));
    expect(outline(view).slice(0, 5)).toEqual([
      "Before Tide 14 to 11 BT",
      "  The war",
      "    The long day",
      "      The gate falls",
      "    The truce",
    ]);
    // What is open is still open the next time.
    expect(kept.get("worldcrafter:w1:timeline")).toContain('"war"');
    await click(button(view, "2 nested in The war"));
    expect(outline(view)).toHaveLength(8);
  });

  test("an event of another era than what it is inside of is found from its own", async () => {
    const story = applyStoryCommands(base, [
      event("exile", "The exile"),
      event("return", "The return"),
      inside("return", "exile"),
      date("return", 7),
      date("war", -14, 6),
      date("truce", 2),
    ])._unsafeUnwrap().story;
    const { view } = await show(story);
    const references = () =>
      [...view.querySelectorAll(".spine-reference")].map((e) => e.textContent);
    expect(references()).toEqual([
      "2 ATThe truce inside The war",
      "7 ATThe return inside The exile",
      "The gate falls inside The long day",
    ]);
    const under = (name: string) =>
      [...view.querySelectorAll(".spine-era")].find((e) =>
        e.querySelector(".era-title")?.textContent?.startsWith(name),
      );
    expect(
      under("After Tide")?.querySelectorAll(".spine-reference"),
    ).toHaveLength(2);
    expect(under("After Tide")?.querySelector(".era-title")?.textContent).toBe(
      "After Tide 2 to 7 AT",
    );
    for (const [name, within] of [
      ["The truce", "The war"],
      ["The return", "The exile"],
    ] as const) {
      await click(button(view, `${name} inside ${within}`));
      expect(document.activeElement).toBe(
        item(view, name).querySelector(".row-link"),
      );
      expect(item(view, within).contains(document.activeElement)).toBe(true);
      // One row to change it on, and the reference stays.
      expect(
        buttons(view).filter((b) =>
          b.getAttribute("aria-label")?.endsWith(`when “${name}” happens`),
        ),
      ).toHaveLength(1);
      expect(references()).toHaveLength(3);
    }
    // Pressed again with everything open, it still goes there.
    await click(button(view, "The truce inside The war"));
    expect(document.activeElement?.textContent).toBe("The truce");
  });

  test("an undated event of a dated one is under Unplaced, with the way to its row", async () => {
    const { view } = await show();
    expect(view.querySelector(".timeline-table")).toBeNull();
    const unplaced = [...view.querySelectorAll<HTMLElement>(".spine-era")].at(
      -1,
    ) as HTMLElement;
    expect(unplaced.querySelector(".era-title")?.textContent).toBe("Unplaced");
    expect(
      [...unplaced.querySelectorAll(".spine-reference")].map(
        (e) => e.textContent,
      ),
    ).toEqual(["The gate falls inside The long day"]);
    const dates = () =>
      buttons(view).filter(
        (b) => b.getAttribute("aria-label") === "Set date of “The gate falls”",
      );
    expect(dates()).toHaveLength(0);
    await click(button(unplaced, "The gate falls inside The long day"));
    const row = item(view, "The gate falls");
    expect(document.activeElement).toBe(row.querySelector(".row-link"));
    expect(item(view, "The war").contains(row)).toBe(true);
    // One row to change it on. Once it has a date its era has it.
    expect(dates()).toHaveLength(1);
    await click(dates()[0] as HTMLElement);
    const form = row.querySelector(".when-form") as HTMLElement;
    await fill(field(form, "Year or date"), "12");
    await click(button(form, "Set date"));
    await until(() => view.querySelector(".spine-reference") === null);
  });

  test("events two devices put inside each other are all shown, with a way out", async () => {
    const looped: Story = {
      ...base,
      timeline: {
        ...base.timeline,
        events: base.timeline.events.map((e) =>
          e.id === "letter"
            ? { ...e, parentEventId: "plate" }
            : e.id === "plate"
              ? { ...e, parentEventId: "letter" }
              : e,
        ),
      },
    };
    const { view } = await show(looped);
    const notice = view.querySelector(".timeline-loop");
    expect(notice?.textContent).toStartWith(
      "The plate and The letter are recorded as part of each other, so “The plate” stands on its own here.",
    );
    expect(undated(view)).toEqual(["The flood", "The plate"]);
    await click(button(view, "Keep it on its own"));
    await until(() => !view.querySelector(".timeline-loop"));
    const { events } = (await saved()).timeline;
    expect(events.find((e) => e.id === "plate")).not.toHaveProperty(
      "parentEventId",
    );
    expect(events.find((e) => e.id === "letter")?.parentEventId).toBe("plate");
  });

  test("a read-only tab reads it, and changes nothing", async () => {
    const { view } = await show(base, true);
    expect(outline(view)).toHaveLength(8);
    expect(view.querySelector(".when, .spine [draggable=true]")).toBeNull();
    expect(buttons(view).some((b) => b.textContent === "Eras…")).toBe(false);
    await click(button(view, "2 nested in The war"));
    expect(outline(view)).toContain("    The truce");
  });
});

describe("narrowed to an Etude", () => {
  const story = applyStoryCommands(base, [
    {
      type: "setEtude",
      id: "fog",
      title: "The long fog",
      summary: "",
      scope: "world",
      until: "lamps",
    },
    {
      type: "setEtude",
      id: "rot",
      title: "Rot",
      summary: "",
      scope: "story",
    },
    ...["gate", "truce"].map(
      (id): StoryCommand => ({
        type: "setEtudeLink",
        etudeId: "fog",
        target: { kind: "event", id },
      }),
    ),
  ])._unsafeUnwrap().story;
  const filter = (view: HTMLElement) => {
    const found = view.querySelector<HTMLSelectElement>(
      'select[aria-label="Etude"]',
    );
    if (!found) throw new Error("no filter");
    return found;
  };

  test("lists its events alone, each by its own era, and all of them again", async () => {
    const { view, kept } = await show(story);
    const all = outline(view);
    await fill(filter(view), "fog");
    expect(outline(view)).toEqual([
      "Before Tide 11 BT",
      "  The truce",
      "After Tide 3 AT",
      "  The lamps are lit",
      "Unplaced",
      "  The gate falls",
    ]);
    expect(view.querySelector(".page-meta")?.textContent).toBe("3 of 8 events");
    expect(item(view, "The truce").textContent).toContain("part of The war");
    // Beside rows it can't see, a row isn't moved and none is added.
    expect(
      item(view, "The truce").querySelector('[draggable="true"]'),
    ).toBeNull();
    expect(buttons(view).map((b) => b.textContent)).not.toContain("Add event");
    expect(kept.get("worldcrafter:w1:timeline")).toContain('"fog"');

    await fill(filter(view), "rot");
    expect(outline(view)).toEqual([]);
    expect(view.textContent).toContain("No events in this Etude yet.");
    await fill(filter(view), "");
    expect(outline(view)).toEqual(all);
  });

  test("narrows the table too, and one that is gone narrows nothing", async () => {
    const { view, services } = await show(story);
    await resize(1400);
    const table = [...view.querySelectorAll("label")].find(
      (l) => l.textContent === "Table",
    );
    if (!table) throw new Error("no table");
    await click(table.querySelector("input") ?? table);
    await fill(filter(view), "fog");
    const listed = () =>
      [...view.querySelectorAll(".table-event .row-link")].map(
        (a) => a.textContent,
      );
    expect(listed()).toEqual([
      "The truce",
      "The lamps are lit",
      "The gate falls",
    ]);
    await act(async () => {
      await services.bible.edit({ type: "removeEtude", id: "fog" });
    });
    await until(() => listed().length === 8);
  });

  describe("in a world with no events", () => {
    const none = applyStoryCommands(newStory("", 1), [
      {
        type: "setEtude",
        id: "fog",
        title: "The long fog",
        summary: "",
        scope: "world",
      },
    ])._unsafeUnwrap().story;
    const narrowedTo = (kept: Map<string, string>) =>
      JSON.parse(kept.get("worldcrafter:w1:timeline") ?? "{}").etude ?? null;
    /** The first event is asked for, and shows once it is made. */
    const addsOne = async (view: HTMLElement) => {
      await click(button(view, "Add event"));
      const name = view.querySelector<HTMLInputElement>(
        '[aria-label="Event name"]',
      );
      if (!name) throw new Error("no field for the event's name");
      await fill(name, "The first bell");
      await click(button(view, "Add"));
      await until(() => outline(view).includes("  The first bell"));
      expect(filter(view).value).toBe("");
      expect(button(view, "Add event")).toBeDefined();
    };

    test("“Show on the Timeline” still offers the first", async () => {
      const { view, kept } = await showWorld(none, { at: "etudes" });
      await pickMenu(
        view,
        "More actions for The long fog",
        "Show on the Timeline",
      );
      await until(
        () => view.querySelector(".page-title")?.textContent === "Timeline",
      );
      expect(narrowedTo(kept)).toBeNull();
      await addsOne(view);
    });

    test("an Etude chosen on an earlier visit doesn't hide the first", async () => {
      const { view, kept } = await showWorld(none, {
        kept: { "worldcrafter:w1:timeline": JSON.stringify({ etude: "fog" }) },
      });
      expect(narrowedTo(kept)).toBeNull();
      await addsOne(view);
    });

    test("nor does one chosen before the last event was removed", async () => {
      const { view, services, kept } = await showWorld(
        applyStoryCommands(none, [event("bell", "The bell")])._unsafeUnwrap()
          .story,
      );
      await fill(filter(view), "fog");
      expect(buttons(view).map((b) => b.textContent)).not.toContain(
        "Add event",
      );
      await act(async () => {
        await services.bible.edit({ type: "removeEvent", id: "bell" });
      });
      await until(() => view.querySelector(".empty-sky") !== null);
      expect(narrowedTo(kept)).toBeNull();
      await addsOne(view);
    });

    test("nor in one that has only quantities, which still show", async () => {
      const { view } = await showWorld(
        applyStoryCommands(none, [
          { type: "addCount", id: "ships", label: "Ships", notes: "" },
        ])._unsafeUnwrap().story,
        {
          kept: {
            "worldcrafter:w1:timeline": JSON.stringify({ etude: "fog" }),
          },
        },
      );
      expect(view.textContent).toContain("Quantities");
      expect(view.textContent).toContain("Ships");
      await addsOne(view);
    });
  });

  test("leaves out the events a Story one named as a World one", async () => {
    const { view } = await show(
      applyStoryCommands(story, [
        {
          type: "setEtude",
          id: "fog",
          title: "The long fog",
          summary: "",
          scope: "story",
          until: "lamps",
        },
      ])._unsafeUnwrap().story,
    );
    await fill(filter(view), "fog");
    expect(outline(view).filter((each) => each?.startsWith("  "))).toEqual([
      "  The truce",
      "  The gate falls",
    ]);
  });

  test("a world without any has no filter", async () => {
    const { view } = await show();
    expect(view.querySelector('select[aria-label="Etude"]')).toBeNull();
  });
});

describe("the table", () => {
  test("is offered from 1080px, and a narrower page has the spine", async () => {
    await resize(1079);
    const { view } = await show();
    const views = () => view.querySelector(".timeline-tools .segmented");
    expect(views()).toBeNull();
    await resize(1080);
    expect(views()).not.toBeNull();
    const table = view.querySelector<HTMLInputElement>("input[value=table]");
    await click(table as HTMLInputElement);
    expect(view.querySelector(".spine")).toBeNull();
    expect(
      [...view.querySelectorAll(".table-event .row-link")].map(
        (a) => a.textContent,
      ),
    ).toEqual([
      "The war",
      "The long day",
      "The truce",
      "The lamps are lit",
      "The gate falls",
      "The flood",
      "The letter",
      "The plate",
    ]);
    // Only the columns that say something.
    expect(
      [...view.querySelectorAll("thead th")].map((th) => th.textContent),
    ).toEqual(["When", "Event", "Part of", "Actions"]);

    await resize(875);
    expect(view.querySelector(".timeline-table")).toBeNull();
    expect(views()).toBeNull();
    expect(view.querySelector(".spine")).not.toBeNull();
    // The one asked for comes back with the room for it.
    await resize(1600);
    expect(view.querySelector(".timeline-table")).not.toBeNull();
  });

  test("dates an event on its row", async () => {
    await resize(1600);
    const { view } = await show();
    await click(
      view.querySelector<HTMLInputElement>(
        "input[value=table]",
      ) as HTMLInputElement,
    );
    await click(button(view, "Set date of “The flood”"));
    const form = view.querySelector(".when-form") as HTMLElement;
    await fill(field(form, "Year or date"), "9");
    await fill(field(form, "Era"), "a");
    await click(button(form, "Set date"));
    await until(() => !view.querySelector(".when-form"));
    expect(
      (await saved()).timeline.positions.find((p) => p.event === "flood"),
    ).toMatchObject({ start: 9, end: 10 });
  });
});

describe("when it happens", () => {
  const form = (view: HTMLElement) =>
    view.querySelector(".when-form") as HTMLElement;

  test("a year and an era put an event in its place", async () => {
    const { view } = await show();
    await click(button(view, "Set date of “The flood”"));
    expect(document.activeElement).toBe(field(form(view), "Year or date"));
    await fill(field(form(view), "Year or date"), "never");
    await fill(field(form(view), "Era"), "b");
    await click(button(form(view), "Set date"));
    expect(form(view).querySelector(".field-problem")).not.toBeNull();
    await fill(field(form(view), "Year or date"), "300");
    await click(button(form(view), "Set date"));
    await until(() => !form(view));
    expect(outline(view).slice(0, 3)).toEqual([
      "Before Tide 300 to 11 BT",
      "  The flood",
      "  The war",
    ]);
    expect(
      (await saved()).timeline.positions.find((p) => p.event === "flood"),
    ).toMatchObject({ start: -300, end: -299 });
  });

  test("a date can be taken away", async () => {
    const { view } = await show();
    await click(button(view, "3 AT, when “The lamps are lit” happens"));
    await click(button(form(view), "Remove date"));
    await until(() => undated(view).includes("The lamps are lit"));
  });

  /** Counts After Tide from another year, with whatever is open left so. */
  const countFrom = async (view: HTMLElement, year: string) => {
    await click(button(view, "Eras…"));
    const dialog = document.querySelector("dialog") as HTMLElement;
    await fill(
      field(dialog.querySelectorAll("fieldset")[1] as HTMLElement, "Year"),
      year,
    );
    await click(button(dialog, "Save"));
    await until(() => !document.querySelector("dialog"));
  };
  const lamps = async () =>
    (await saved()).timeline.positions.find((p) => p.event === "lamps");

  test("a form open while its era changes keeps the date it was opened on", async () => {
    const { view } = await show();
    await click(button(view, "3 AT, when “The lamps are lit” happens"));
    expect(field(form(view), "Year or date").value).toBe("3");
    await countFrom(view, "1");
    expect(
      item(view, "The lamps are lit").querySelector(".when")?.textContent,
    ).toBe("2 AT");
    expect(field(form(view), "Year or date").value).toBe("2");
    await click(button(form(view), "Set date"));
    await until(() => !form(view));
    expect(await lamps()).toMatchObject({ start: 3, end: 4, precision: null });
  });

  test("so does one with only how exact it is typed, wherever its row goes", async () => {
    const { view } = await show();
    await click(button(view, "3 AT, when “The lamps are lit” happens"));
    await fill(field(form(view), "How exact"), "about");
    await countFrom(view, "1");
    expect(field(form(view), "Year or date").value).toBe("2");
    expect(field(form(view), "How exact").value).toBe("about");
    // Its year is no longer in After Tide, so its row and form are made anew.
    await countFrom(view, "9");
    expect(field(form(view), "Year or date").value).toBe("3");
    expect(field(form(view), "Era").value).toBe("");
    expect(field(form(view), "How exact").value).toBe("about");
    await click(button(form(view), "Set date"));
    await until(() => !form(view));
    expect(await lamps()).toMatchObject({
      start: 3,
      end: 4,
      precision: "about",
    });
  });

  test("a date typed before its era changed is not saved as another unsaid", async () => {
    const { view } = await show();
    await click(button(view, "3 AT, when “The lamps are lit” happens"));
    await fill(field(form(view), "Year or date"), "5");
    await countFrom(view, "1");
    expect(field(form(view), "Year or date").value).toBe("5");
    await click(button(form(view), "Set date"));
    expect(form(view).querySelector(".field-problem")?.textContent).toBe(
      "Not saved. The eras have changed: “5” was 5 in your calendar and is now 6. Set the date again if that is right.",
    );
    expect(await lamps()).toMatchObject({ start: 3, end: 4 });
    // The number it had when it was opened is a year like any other now.
    await fill(field(form(view), "Year or date"), "3");
    expect(field(form(view), "Year or date").value).toBe("3");
    await click(button(form(view), "Set date"));
    await until(() => !form(view));
    expect(await lamps()).toMatchObject({ start: 4, end: 5 });
  });

  test("Escape puts the form away and goes back to the date", async () => {
    const { view } = await show();
    const opener = button(view, "Set date of “The flood”");
    await click(opener);
    await act(async () => {
      field(form(view), "Year or date").dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(form(view)).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  test("it can be set by another event, and that taken back", async () => {
    const { view } = await show();
    const place = () => item(view, "The flood").querySelector(".row-line");
    await click(button(view, "Set date of “The flood”"));
    const byEvent = () =>
      form(view).querySelector("input[value=event]") as HTMLInputElement;
    await click(byEvent());
    await fill(field(form(view), "Event"), "lamps");
    await click(button(form(view), "Add"));
    await until(() => !form(view));
    expect(place()?.textContent).toBe("after The lamps are lit");
    expect((await saved()).timeline.constraints).toMatchObject([
      { a: "flood", relation: "after", b: "lamps" },
    ]);
    // "Set date" still opens on the date, however it is placed.
    await click(button(view, "Set date of “The flood”"));
    expect(document.activeElement).toBe(field(form(view), "Year or date"));
    await click(byEvent());
    await click(button(form(view), "Remove “after The lamps are lit”"));
    await until(() => place() === null);
    expect((await saved()).timeline.constraints).toEqual([]);
  });
});

describe("the order", () => {
  const links = async () =>
    (await saved()).timeline.constraints.map(
      ({ a, relation, b }) => `${a} ${relation} ${b}`,
    );

  test("Alt and an arrow key move a row, and focus goes with it", async () => {
    const { view } = await show();
    const at = item(view, "The plate").querySelector<HTMLElement>(".row-link");
    act(() => at?.focus());
    await act(async () => {
      at?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await until(() => undated(view)[1] === "The plate");
    expect(undated(view)).toEqual(["The flood", "The plate", "The letter"]);
    expect(document.activeElement?.textContent).toBe("The plate");
    expect((await links()).sort()).toEqual([
      "plate after flood",
      "plate before letter",
    ]);
  });

  async function drag(source: HTMLElement, target: HTMLElement) {
    const dataTransfer = new DataTransfer();
    let offered = false;
    for (const kind of ["dragstart", "dragover", "drop", "dragend"]) {
      const own = kind === "dragstart" || kind === "dragend";
      const e = new MouseEvent(kind, { bubbles: true, cancelable: true });
      Object.defineProperty(e, "dataTransfer", { value: dataTransfer });
      await act(async () => {
        (own ? source : target).dispatchEvent(e);
      });
      if (kind === "dragover") offered = e.defaultPrevented;
    }
    return offered;
  }
  const handle = (view: HTMLElement, name: string) =>
    item(view, name).querySelector<HTMLElement>(".spine-row") as HTMLElement;

  test("a row is dragged among those it stands with, as one change", async () => {
    const { view } = await show();
    expect(await drag(handle(view, "The plate"), item(view, "The flood"))).toBe(
      true,
    );
    await until(() => undated(view)[0] === "The plate");
    expect(await links()).toEqual(["plate before flood"]);
  });

  test("a pair with a gap between them stays as it is, and says which gap", async () => {
    const story = applyStoryCommands(base, [
      {
        type: "constrain",
        id: "gap",
        a: "letter",
        relation: "before",
        b: "plate",
        duration: { amount: 3, frame: WORLD_FRAME },
      },
    ])._unsafeUnwrap().story;
    const { view } = await show(story);
    await drag(handle(view, "The plate"), item(view, "The flood"));
    const why =
      "“The plate” is set to happen 3 years after “The letter”. Remove that to move it past";
    await until(() => view.textContent?.includes(why) ?? false);
    expect(undated(view)).toEqual(["The flood", "The letter", "The plate"]);
    expect((await saved()).timeline.constraints).toEqual(
      story.timeline.constraints,
    );
  });

  test("an order set with a row further off stays as it is, and is named", async () => {
    const story = applyStoryCommands(base, [
      event("quay", "The quay"),
      {
        type: "constrain",
        id: "kept",
        a: "flood",
        relation: "before",
        b: "plate",
      },
    ])._unsafeUnwrap().story;
    const { view } = await show(story);
    const order = undated(view);
    expect(order).toEqual(["The flood", "The letter", "The plate", "The quay"]);
    await drag(handle(view, "The quay"), item(view, "The flood"));
    await until(() => undated(view)[0] === "The quay");
    await drag(handle(view, "The plate"), item(view, "The quay"));
    const why =
      "“The plate” is set to happen after “The flood”. Remove that to move it past";
    await until(() => view.textContent?.includes(why) ?? false);
    expect((await links()).sort()).toEqual([
      "flood before plate",
      "quay before flood",
    ]);
  });

  test("a row of another era takes no drop", async () => {
    const { view } = await show();
    expect(
      await drag(handle(view, "The plate"), item(view, "The lamps are lit")),
    ).toBe(false);
    expect(await links()).toEqual([]);
  });

  test("a place its date rules out is refused, with why", async () => {
    const { view } = await show();
    await click(button(view, "2 nested in The war"));
    await drag(handle(view, "The truce"), item(view, "The long day"));
    await until(() => view.textContent?.includes("is dated after") ?? false);
    expect(await links()).toEqual([]);
  });
});

describe("the eras", () => {
  const dialog = () => document.querySelector("dialog") as HTMLElement;

  test("a world without any is given two, and its events fall into them", async () => {
    const { eraConfig: _, ...plain } = base;
    const { view } = await show(plain);
    expect(outline(view)[0]).toBe("  The war");
    await click(button(view, "Eras…"));
    const fields = () => [...dialog().querySelectorAll("fieldset")];
    const [first, second] = fields();
    await fill(field(first as HTMLElement, "Short"), "BD");
    await fill(field(first as HTMLElement, "Name"), "Before the Dam");
    await fill(field(second as HTMLElement, "Short"), "BD");
    await fill(field(second as HTMLElement, "Name"), "After the Dam");
    await click(button(dialog(), "Save"));
    expect(second?.querySelector(".field-problem")?.textContent).toContain(
      "BD",
    );
    await fill(field(second as HTMLElement, "Short"), "AD");
    await click(button(dialog(), "Save"));
    await until(() => !dialog());
    expect(outline(view).filter((each) => !each?.startsWith(" "))).toEqual([
      "Before the Dam 14 to 11 BD",
      "After the Dam 3 AD",
      "Unplaced",
    ]);
  });

  test("changing one keeps every date, and removing all leaves years", async () => {
    const { view } = await show();
    const before = (await saved()).timeline.positions;
    await click(button(view, "Eras…"));
    await fill(
      field(dialog().querySelector("fieldset") as HTMLElement, "Year"),
      "10",
    );
    await click(button(dialog(), "Save"));
    await until(() => !dialog());
    expect((await saved()).eraConfig?.eras[0]).toMatchObject({
      id: "b",
      epoch: 10,
    });
    expect((await saved()).timeline.positions).toEqual(before);

    await click(button(view, "Eras…"));
    await click(button(dialog(), "Remove Before Tide"));
    await click(button(dialog(), "Remove After Tide"));
    await click(button(dialog(), "Save"));
    await until(() => !dialog());
    expect(item(view, "The war").querySelector(".when")?.textContent).toBe(
      "-14 to -11",
    );
  });
});
