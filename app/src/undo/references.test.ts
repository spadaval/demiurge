import { expect, test } from "bun:test";
import type { JsonValue } from "~/storage/types";
import { idKinds, namesOf, referencesOf } from "./references";

const named = (kind: string, data: JsonValue, id = `${kind}/x`) => {
  const { records, documents } = referencesOf({ id, kind, data });
  return [...records, ...[...documents].map((name) => `document ${name}`)];
};

// That every field of every record is classified is checked by its type.

test("finds the IDs that other fields hold inside them", () => {
  const duration = { amount: 2, frame: "lunar" };
  expect(named("count", { id: "awake", of: "crew", values: [] })).toEqual([
    "count/crew",
  ]);
  expect(
    named("constraint", { id: "x", a: "e", b: "scene:s", duration }),
  ).toEqual(["event/e", "scene/s", "frame/lunar"]);
  expect(
    named("placement", {
      scene: "s",
      constraints: [{ relation: "after", event: "e", duration }],
    }),
  ).toEqual(["scene/s", "event/e", "frame/lunar"]);
  expect(
    named("constraint", { a: "e", b: "e", duration: { frame: "world" } }),
  ).toEqual(["event/e"]);
  expect(named("chapter", { bookId: "b", beforeSceneId: "s" }).sort()).toEqual([
    "book/b",
    "scene/s",
  ]);
});

test("finds where an event happens and what a scene relies on", () => {
  expect(
    named("event", {
      id: "e",
      tags: ["quay"],
      location: { kind: "entity", id: "quay" },
      canon: true,
    }),
  ).toEqual(["entity/quay"]);
  expect(
    named("scene", {
      id: "s",
      reliesOn: [
        { kind: "fact", id: "lamp" },
        { kind: "event", id: "e" },
      ],
    }),
  ).toEqual(["fact/lamp", "event/e"]);
  expect(named("etude", { id: "rot", trajectory: "event/e" })).toEqual([]);
});

test("finds documents and world entries", () => {
  expect(named("follow", { entity: "tam", frame: "lunar" })).toEqual([
    "frame/lunar",
    "document tam",
  ]);
  expect(
    named("reveal", {
      scene: "s",
      entry: "tam",
      fact: { kind: "relation", type: "knows", target: "osk" },
      since: null,
    }),
  ).toEqual(["scene/s", "document tam", "document osk"]);
});

test("a question's answers can be named, by it and by others", () => {
  const data = { id: "why", candidates: [{ id: "a b", touches: [] }] };
  const row = { id: "openQuestion/why", kind: "openQuestion", data };
  const [, answer] = namesOf(row) as [string, string];
  expect(namesOf(row)).toHaveLength(2);
  expect(
    named("fact", {
      text: "",
      about: [{ kind: "candidate", questionId: "why", id: "a b" }],
    }),
  ).toEqual(["openQuestion/why", answer]);
  expect(
    named("openQuestion", { ...data, answer: "a b" }, "openQuestion/why"),
  ).toEqual([answer]);
});

test("finds the event another is part of, and nothing in eras", () => {
  expect(
    named("event", { id: "e", label: "war", summary: "", parentEventId: "p" }),
  ).toEqual(["event/p"]);
  expect(idKinds("event", "parentEventId")).toEqual({ parentEventId: "event" });
  expect(
    named("eraConfig", {
      eras: [{ id: "bt", label: "BT", name: "e", epoch: 0 }],
    }),
  ).toEqual([]);
});

test("what a record is and what it says are not references", () => {
  expect(
    named("entity", { id: "actor", kind: "place", name: "actor/mara" }),
  ).toEqual([]);
  expect(named("alias", { kind: "actor", from: "a", to: "b" })).toEqual([
    "actor/b",
  ]);
  expect(named("trash", { kind: "document", id: "d" })).toEqual([]);
  expect(named("wikiSeeded", true)).toEqual([]);
  expect(named("sceneOrder", ["s"])).toEqual([]);
});

test("gives each field's kind, for showing names", () => {
  expect(idKinds("drive", "turns")).toEqual({ at: "event", into: "drive" });
  expect(idKinds("scene", "actors")).toEqual({ actors: "actor" });
  expect(idKinds("cause")).toEqual({ cause: "event", effect: "event" });
});

test("state text is not a reference, while subjects, values, spans and links are", () => {
  const from = { kind: "actor", id: "a" },
    to = { kind: "object", id: "b" };
  expect(
    named("relationship", { from, to, since: "s", until: "u" }).sort(),
  ).toEqual(["actor/a", "event/s", "event/u", "object/b"]);
  expect(
    named("entityState", { subject: to, value: from, event: "e" }).sort(),
  ).toEqual(["actor/a", "event/e", "object/b"]);
  expect(named("entityState", { subject: to, value: "actor:a" })).toEqual([
    "object/b",
  ]);
  expect(named("etude", { since: "s", until: "u" })).toEqual([
    "event/s",
    "event/u",
  ]);
  expect(named("etudeLink", { etudeId: "t", target: from })).toEqual([
    "etude/t",
    "actor/a",
  ]);
  expect(named("count", { about: [from, to] })).toEqual([
    "actor/a",
    "object/b",
  ]);
});
