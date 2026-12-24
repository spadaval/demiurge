/**
 * How the story's links and gaps read on a page. The story model's own
 * wording (`touches.ts`, `gaps.ts`) is what agents work with and names its
 * terms: a drive, an actor, pressure. A writer reads this instead.
 */
import type { Gap } from "~/story/gaps";
import type { SceneBacklinkKind } from "~/story/queries";

const LINKS: Readonly<Record<string, string>> = {
  "its actor": "whose it is",
  "its drive": "what it wants",
  "a scene that puts it under pressure": "a scene that tests it",
  "a drive it puts under pressure": "tested here",
  "an actor in it": "present",
  "an event it depicts": "happens here",
  "a scene that depicts it": "a scene it happens in",
  "whose eyes it is told through": "told through their eyes",
  "a scene told through its eyes": "a scene told through their eyes",
  "what it reveals": "revealed here",
  "what it implies": "hinted at here",
  "what it withholds": "held back here",
  "what it plants": "planted here",
  "what it pays off": "paid off here",
  "a scene that implies it": "a scene that hints at it",
  "a scene that withholds it": "a scene that holds it back",
  "a version it tells": "an account they give",
  "a version of it": "an account of it",
  "a reader question it opens": "asked here",
  "a reader question it answers": "answered here",
  "the scene that opens it": "the scene that asks it",
  "a candidate answer": "a possible answer",
  "a candidate answer that would touch it":
    "a possible answer that involves it",
  "what it would touch": "what it involves",
};

/** One way two records are linked, from `whatThisTouches`. */
export function linkWords(how: string): string {
  const plain = LINKS[how];
  if (plain !== undefined) return plain;
  // An ordering between two events, which names them by ID.
  if (how.startsWith("constraint ")) return "set before or after it";
  // The drive between the two is named by ID as well.
  if (how.endsWith(", a drive it created, under pressure"))
    return "a scene that tests a motivation it created";
  return how
    .replace("a scene its actor ", "a scene ")
    .replace(/\bdrive\b/g, "motivation")
    .replace(/\bversion\b/g, "account");
}

/** What an article is to a scene that links it. */
export const SCENE_ROLES: Record<SceneBacklinkKind, string> = {
  actor: "present",
  viewpoint: "viewpoint",
  depicts: "happens here",
  pressures: "tested here",
  reveals: "revealed here",
  implies: "hinted at here",
  withholds: "held back here",
  plants: "planted here",
  paysOff: "paid off here",
};

/** A gap on the page of the record it is about, which needn't name it. */
export function gapWords(gap: Gap): string {
  switch (gap.kind) {
    case "drive_without_actor":
      return "Nobody has this motivation yet.";
    case "drive_without_origin":
      return "No event gave rise to it yet.";
    case "drive_unopposed":
      return "Nothing opposes it yet.";
    case "scene_without_pressure":
      return "No motivation is tested in this scene yet.";
    case "drive_without_scene":
      return "No scene tests it yet.";
    case "event_unreferenced":
      return "Nothing in the story is linked to it yet.";
    case "no_reader_question":
      return "The reader has no question to wait on yet.";
    case "reader_question_never_opens":
      return "No scene asks it yet.";
    case "open_question_without_candidates":
      return "It has no possible answers yet.";
    case "open_question_one_candidate":
      return "It has only one possible answer so far.";
  }
}

const HELD: Readonly<Record<string, string>> = {
  Known: "known",
  Believed: "believed",
  "Known and Believed": "known and believed",
  "Believed and Known": "known and believed",
  "Holds a competing account": "another account of it is held",
  "No current holding recorded": "not known at this point",
  "Held by recorded participation or disclosure": "was there, or was told",
  "No holding established at opening": "not known yet",
  "Opening knowledge uncertain": "may be known by now",
  "No viewpoint recorded": "no viewpoint is set",
};

/**
 * Whether a scene's viewpoint knows something, from `sceneCheck`. Empty when
 * the story says nothing either way.
 */
export const heldWords = (status: string): string => HELD[status] ?? "";

/** What a review of proposed records puts its rows under, in this order. */
export const REVIEW_HEADINGS = {
  people: "People and groups",
  things: "Places, things and ideas",
  motivations: "Motivations",
  memberships: "Memberships",
  facts: "Facts",
  events: "Events",
  folders: "Folders",
} as const;

const FIELDS: Readonly<Record<string, string>> = {
  want: "Motivation",
  actorId: "Whose it is",
  folderId: "Folder",
  parentId: "Outer folder",
  since: "Start",
  until: "End",
  about: "What it is about",
};

/** What a record's field is called. `kind` is the record's own. */
export function fieldWords(kind: string, field: string): string {
  if (field === "text" && kind === "fact") return "Fact";
  if (field === "label") return "Name";
  return FIELDS[field] ?? field.replace(/^./, (first) => first.toUpperCase());
}
