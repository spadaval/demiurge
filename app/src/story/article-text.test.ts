import { expect, test } from "bun:test";
import { BLOCK_ID_CHARS, validateDocument } from "../content/schema";
import {
  articleBlockId,
  articleDocumentId,
  notesDocument,
} from "./article-text";

test("each line of the notes that says something is a paragraph, as it was typed", () => {
  const id = articleDocumentId({ kind: "actor", id: "mara" });
  expect(id).toBe("doc:article:actor:mara");
  expect(
    notesDocument(id, "- Keeps *the* light\r\n\n   \nCounts boats."),
  ).toEqual([
    {
      type: "p",
      id: "blk-doc_3a_article_3a_actor_3a_mara-0",
      children: [{ text: "- Keeps *the* light" }],
    },
    {
      type: "p",
      id: "blk-doc_3a_article_3a_actor_3a_mara-1",
      children: [{ text: "Counts boats." }],
    },
  ]);
  expect(notesDocument(id, " \n")).toEqual([]);
});

test("a record ID a block's can't hold still names valid blocks", () => {
  const id = articleDocumentId({ kind: "entity", id: "fjörd / øst.1" });
  const made = notesDocument(id, "One.\nTwo.");
  expect(validateDocument(made)._unsafeUnwrap()).toEqual(made);
});

test("every block ID is one a build from before this could save", () => {
  // As `BLOCK_ID_CHARS` was then. Allowing more here would let an older build
  // open a text that it can't save.
  expect(BLOCK_ID_CHARS).toBe("[A-Za-z0-9_-]+");
  for (const id of ["mara", "V1St_GXR8-Z5", "fjörd / øst.1", "a:b", "🜂"])
    expect(articleBlockId(articleDocumentId({ kind: "actor", id }), 3)).toMatch(
      /^[A-Za-z0-9_-]+$/,
    );
});

test("no two articles or retries share a document ID or block ID", () => {
  const ids = [
    "a",
    "a:2",
    "2:a",
    "a-2",
    "a_2",
    "a_3a_2",
    "a.2",
    "a-2-0",
    "a_5f_2",
  ];
  const documents = ids.flatMap((id) => [
    articleDocumentId({ kind: "actor", id }, 1),
    articleDocumentId({ kind: "actor", id }, 2),
  ]);
  expect(new Set(documents).size).toBe(ids.length * 2);
  expect(articleDocumentId({ kind: "actor", id: "mara" }, 2)).toBe(
    "doc:article:2:actor:mara",
  );
  const blocks = documents.flatMap((document) =>
    [0, 1, 20].map((index) => articleBlockId(document, index)),
  );
  expect(new Set(blocks).size).toBe(documents.length * 3);
});
