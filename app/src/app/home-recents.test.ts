import { expect, test } from "bun:test";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { newStory, type Scene, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { homeRecents } from "./home-recents";

const document = (id: string, updatedAt = 1) => ({
  id,
  title: `Raw ${id}`,
  updatedAt,
});
const scene = (id: string, documentId?: string): Scene => ({
  id,
  title: id,
  summary: "",
  actors: [],
  pressures: [],
  depicts: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...(documentId ? { documentId } : {}),
});
const entity = (id: string, documentId?: string) => ({
  id,
  name: id,
  kind: "place" as const,
  notes: "",
  ...(documentId ? { documentId } : {}),
});
function recent(story: Story, ids: string[]) {
  return homeRecents(
    story,
    ids.map((id, i) => document(id, i)),
    new Map(),
  );
}

test("recents include only active owners and truly loose writing; hidden collisions stay hidden", () => {
  const story: Story = {
    ...newStory(""),
    scenes: [
      scene("visible", "scene"),
      scene("removed", "hidden"),
      scene("collision", "hidden"),
    ],
    entities: [entity("Harbor", "article"), entity("Also hidden", "hidden")],
    trash: [
      { kind: "scene", id: "removed", documentId: "older-link" },
      { kind: "document", id: "loose-hidden" },
    ],
  };
  const result = recent(activeStory(story), [
    "scene",
    "article",
    "loose",
    "hidden",
    "older-link",
    "loose-hidden",
    SCRATCHPAD_ID,
  ]);
  expect(result.writing.map((w) => [w.id, w.title, w.kind])).toEqual([
    ["loose", "Raw loose", "Draft"],
    ["article", "Harbor", "Article"],
    ["scene", "visible", "Scene"],
  ]);
  expect(result.articles.map((a) => a.record.name)).toEqual(["Harbor"]);
});

test("a Trash marker arriving before its owner reserves the document, including a changed link", () => {
  const story: Story = {
    ...newStory(""),
    entities: [entity("removed", "late-link")],
    trash: [
      { kind: "entity", id: "removed", documentId: "first-link" },
      { kind: "actor", id: "not-yet-synced", documentId: "reserved" },
    ],
  };
  expect(
    recent(story, [
      "late-link",
      "first-link",
      "reserved",
      "ordinary",
    ]).writing.map((w) => w.id),
  ).toEqual(["ordinary"]);
});

test("active cross-family and same-family ownership collisions never become loose drafts", () => {
  const story: Story = {
    ...newStory(""),
    scenes: [scene("Scene", "mixed")],
    entities: [
      entity("Article", "mixed"),
      entity("First", "shared"),
      entity("Second", "shared"),
    ],
  };
  expect(recent(story, ["mixed", "shared"]).writing).toEqual([]);
});

test("the reserved Scratchpad is excluded even before its owner arrives", () => {
  expect(recent(newStory(""), [SCRATCHPAD_ID]).writing).toEqual([]);
});

test("planned-only worlds show Wiki entries but cannot offer an unlinked scene to Continue", () => {
  const story = {
    ...newStory(""),
    scenes: [scene("Planned")],
    entities: [entity("The sea")],
  };
  expect(recent(story, []).writing).toEqual([]);
  expect(recent(story, []).articles.map((a) => a.record.name)).toEqual([
    "The sea",
  ]);
});

test("a temporary first link uses its article's identity and title without waiting for the bible", () => {
  const story = { ...newStory(""), entities: [entity("Harbor")] };
  const pending = new Map([
    ["new-prose", { kind: "entity" as const, id: "Harbor" }],
  ]);
  const result = homeRecents(story, [document("new-prose")], pending);
  expect(result.writing).toMatchObject([
    {
      id: "new-prose",
      title: "Harbor",
      kind: "Article",
      article: { kind: "entity", id: "Harbor" },
    },
  ]);
  expect(
    homeRecents({ ...story, entities: [] }, [document("new-prose")], pending)
      .writing,
  ).toEqual([]);
  expect(
    homeRecents(
      { ...story, entities: [entity("Harbor", "other")] },
      [document("new-prose")],
      pending,
    ).writing,
  ).toEqual([]);
});

test("a temporary first link colliding with an existing owner stays out of recents", () => {
  const story = {
    ...newStory(""),
    scenes: [scene("Scene", "new-prose")],
    entities: [entity("Harbor")],
  };
  expect(
    homeRecents(
      story,
      [document("new-prose")],
      new Map([["new-prose", { kind: "entity", id: "Harbor" }]]),
    ).writing,
  ).toEqual([]);
});

test("a first link and its confirmed owner count once and use the prose edit time", () => {
  const story = {
    ...newStory(""),
    entities: [
      entity("Above", "article"),
      { ...entity("Below"), updatedAt: 10 },
    ],
  };
  const result = homeRecents(
    story,
    [document("article", 20)],
    new Map([["article", { kind: "entity", id: "Above" }]]),
  );
  expect(result.writing.map((w) => w.title)).toEqual(["Above"]);
  expect(result.articles.map((a) => a.record.name)).toEqual(["Above", "Below"]);
});

test("pending scene links obey active ownership and collision rules", () => {
  const story = {
    ...newStory(""),
    scenes: [scene("Quiet"), scene("Other"), scene("Gone")],
    entities: [entity("Place", "shared")],
    trash: [{ kind: "scene" as const, id: "Gone", documentId: "removed" }],
  };
  const links = new Map([
    ["Quiet", "shared"],
    ["Other", "pending"],
    ["Gone", "removed"],
  ]);
  const storedProseId = (id: string) => links.get(id);
  const docs = ["shared", "pending", "removed"].map((id) => document(id));
  expect(
    homeRecents(story, docs, new Map(), storedProseId).writing,
  ).toMatchObject([{ kind: "Scene", title: "Other" }]);
  const firstArticle = new Map([
    ["pending", { kind: "entity" as const, id: "Place" }],
  ]);
  expect(homeRecents(story, docs, firstArticle, storedProseId).writing).toEqual(
    [],
  );
});

test("writing and Wiki follow both prose recency and authored edits with current owner titles", () => {
  const story = {
    ...newStory(""),
    scenes: [{ ...scene("Renamed scene", "scene"), updatedAt: 100 }],
    entities: [
      { ...entity("Renamed harbor", "article"), updatedAt: 200 },
      entity("New prose", "newest"),
    ],
  };
  const documents = [
    document("scene", 10),
    document("article", 20),
    document("newest", 300),
    document("loose", 50),
  ];
  const result = homeRecents(story, documents, new Map());
  expect(result.writing.map((w) => w.title)).toEqual([
    // By when the writing changed: a renamed or moved record isn't reopened.
    "New prose",
    "Raw loose",
    "Renamed harbor",
    "Renamed scene",
  ]);
  expect(result.articles.map((a) => a.record.name)).toEqual([
    "New prose",
    "Renamed harbor",
  ]);
});
