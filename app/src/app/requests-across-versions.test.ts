/** The request behind AI text is found in whatever version the text is in. */
import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { ChangeOrigin } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { brokenLinks } from "~/test/change-log";
import { makeMain, restoreWorld } from "~/undo/world";
import { type Behind, loadParagraph } from "./document-history";

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const REQUEST: Behind = { kind: "request", request: "r" };

test("accepted text leads to its request after a switch, a restore, a new version and Use as Main", async () => {
  const storage = (
    await openIndexedDbStorage({ name: "w", factory: new IDBFactory() })
  )._unsafeUnwrap();
  const write = async (text: string, origin: ChangeOrigin) =>
    (
      await storage.documents.save(
        { id: "d", title: "D", content: [p("a", text)], updatedAt: 1 },
        origin,
      )
    )._unsafeUnwrap();
  const place = async () => (await storage.sync.place())._unsafeUnwrap();
  const open = async (id: string) => {
    const { device, last, version } = await place();
    (
      await storage.versions.open(id, { device, seq: last, version })
    )._unsafeUnwrap();
  };
  const fork = async (id: string, seq?: number) =>
    (
      await storage.versions.create({
        id,
        name: id,
        from: { version: "main", ...(seq === undefined ? {} : { seq }) },
      })
    )._unsafeUnwrap();
  /** What the paragraph leads to now, as Paragraph history shows it. */
  const behind = async () => {
    const { wordings, earliest } = (
      await loadParagraph(storage, "d", "a")
    )._unsafeUnwrap();
    return (wordings[0] ?? earliest)?.behind;
  };

  await write("Mine.", { who: "writer" });
  await fork("asks");
  await open("asks");
  (
    await storage.requests.save({
      id: "r",
      documentId: "d",
      request: { prompt: "On." },
      createdAt: 1,
    })
  )._unsafeUnwrap();
  await write("The model's.", {
    who: "generation",
    change: "generation:s",
    why: { request: "r" },
  });
  expect(await behind()).toEqual(REQUEST);

  await open("main");
  expect(await behind()).toBeNull();
  const used = (await makeMain(storage, "asks"))._unsafeUnwrap();
  expect(used.outcome).toBe("undone");
  expect(await behind()).toEqual(REQUEST);
  const { last: moment } = await place();

  await write("Edited.", { who: "writer" });
  expect(await behind()).toBeNull();
  (
    await restoreWorld(storage, { version: "main", seq: moment })
  )._unsafeUnwrap();
  expect(await behind()).toEqual(REQUEST);

  // Begun from a moment, its own log has only how it began.
  await fork("later", moment);
  await open("later");
  expect(await behind()).toEqual(REQUEST);
  await write("Changed.", { who: "writer" });
  const { earliest } = (await loadParagraph(storage, "d", "a"))._unsafeUnwrap();
  expect(earliest).toMatchObject({ text: "The model's.", behind: REQUEST });

  expect((await storage.requests.load("r")).isOk()).toBe(true);
  expect(await brokenLinks(storage)).toEqual([]);
  storage.close();
});
