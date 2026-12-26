import { expect, test } from "bun:test";
import { validateDocument } from "../content/schema";
import { articleDocumentId, notesDocument } from "./article-text";

test("each line of the notes that says something is a paragraph, as it was typed", () => {
  const id = articleDocumentId({ kind: "actor", id: "mara" });
  expect(id).toBe("doc:article:actor:mara");
  expect(
    notesDocument(id, "- Keeps *the* light\r\n\n   \nCounts boats."),
  ).toEqual([
    {
      type: "p",
      id: "blk:doc:article:actor:mara:0",
      children: [{ text: "- Keeps *the* light" }],
    },
    {
      type: "p",
      id: "blk:doc:article:actor:mara:1",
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
