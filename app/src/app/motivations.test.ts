import { expect, test } from "bun:test";
import { type Drive, newStory, type Story } from "~/story/story";
import { clashes, peopleTab } from "./motivations";
import { folderTab, OVERVIEW_TAB } from "./tab-routes";

const drive = (id: string, relations: Drive["relations"] = []): Drive => ({
  id,
  actorId: null,
  want: id,
  method: "",
  stakes: "",
  origins: [],
  relations,
  turns: [],
});

test("two motivations at odds are one pair, whichever of them says so", () => {
  const story: Story = {
    ...newStory(""),
    drives: [
      drive("light", [
        { to: "sell", type: "opposes" },
        { to: "leave", type: "allies" },
        { to: "gone", type: "opposes" },
      ]),
      drive("sell", [{ to: "light", type: "opposes" }]),
      drive("leave", [{ to: "sell", type: "competes" }]),
    ],
  };
  expect(
    clashes(story).map(({ from, to, how }) => [from.id, how, to.id]),
  ).toEqual([
    ["light", "opposes", "sell"],
    ["leave", "competes", "sell"],
  ]);
});

test("the world's people are in their folder, or on Home once it is gone", () => {
  const story = newStory("");
  expect(peopleTab({ ...story, folders: [] })).toBe(OVERVIEW_TAB);
  expect(
    peopleTab({
      ...story,
      folders: [
        { id: "starter-people", name: "People", parentId: null, order: 0 },
      ],
    }),
  ).toBe(folderTab("starter-people"));
});
