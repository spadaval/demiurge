/**
 * The versions of a passage that no beat steps through, in the running app:
 * reading them, putting one back, removing one, and letting them all go.
 */
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryStorage } from "~/storage/memory";
import { executeStoryCommand } from "~/story/store";
import { pickMenu } from "~/test/menu";
import {
  DOC,
  openWritingPage,
  paragraph,
  type WritingPage,
} from "~/test/writing-page";
import { branchesAnnotationId, PASSAGE_BRANCHES_KIND } from "./passages-model";

const TEXT = [
  paragraph("p1", "Mara crossed the flats."),
  paragraph("p2", "Night fell."),
];
const pages: WritingPage[] = [];
afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
});

async function open(options: Parameters<typeof openWritingPage>[0] = {}) {
  const page = await openWritingPage({
    ...(options.storage ? {} : { content: TEXT }),
    ...options,
  });
  pages.push(page);
  const listed = () => page.buttons().includes("Earlier versions");
  return {
    ...page,
    /** Whether the bar has a way to them. */
    listed,
    show: async () => {
      await page.click("Earlier versions");
      await page.until(
        () => page.query(".earlier-versions") !== null,
        "the versions",
      );
    },
    /** A rewrite of the last paragraph, as Write puts it in. */
    rewrite: (text: string, activate = true) =>
      act(async () => {
        const { liveBlocks } = page.controller.state.get();
        (
          await page.controller.offerRewrite({
            target: {
              kind: "blocks",
              blockIds: [liveBlocks.at(-1)?.id ?? ""],
            },
            text,
            model: "prose-v2",
            prompt: "Sharper",
            activate,
          })
        )._unsafeUnwrap();
      }),
    versions: () =>
      [...page.view.querySelectorAll("[data-version-id]")].map(
        (v) => v.querySelector(".earlier-text")?.textContent,
      ),
    current: () =>
      page.query('[data-version-id][data-active="true"] .earlier-text')
        ?.textContent,
  };
}

test("a rewrite's earlier text can be read with its formatting, and put back", async () => {
  const p = await open();
  expect(p.listed()).toBe(false);
  await p.rewrite("No one dared mention **the dark**.");
  expect(p.listed()).toBe(true);
  await p.show();
  expect(p.query(".earlier-passage")?.getAttribute("aria-label")).toBe(
    "One paragraph",
  );
  expect(p.versions()).toEqual([
    "Night fell.",
    "No one dared mention the dark.",
  ]);
  expect(p.query(".earlier-text strong")?.textContent).toBe("the dark");
  expect(p.query(".earlier-versions")?.textContent).toContain(
    "AI · prose-v2: Sharper",
  );
  expect(p.current()).toBe("No one dared mention the dark.");

  await p.click("Put back");
  await p.until(() => p.text()[1] === "Night fell.", "the text back");
  expect(p.current()).toBe("Night fell.");
  // One Undo takes the page and the list back together.
  await act(async () => p.session().editor.undo());
  await p.until(
    () => p.current() === "No one dared mention the dark.",
    "the undo",
  );
  expect(p.text()[1]).toBe("No one dared mention the dark.");

  // Typing in the text is typing in the version it is.
  await act(async () =>
    p.session().editor.tf.insertText("Yet ", {
      at: { path: [1, 0], offset: 0 },
    }),
  );
  await act(async () => void (await p.session().flush()));
  await p.until(
    () => p.current() === "Yet No one dared mention the dark.",
    "the typing",
  );
});

test("a removed version comes back with Undo, and the first text can't be removed", async () => {
  const p = await open();
  await p.rewrite("The dark came down.", false);
  await p.show();
  const before = p.controller.state.get().branches;
  expect(p.buttons()).not.toContain("Actions for Original");
  await pickMenu(p.view, "Actions for AI rewrite · prose-v2", "Remove");
  await p.until(() => p.query(".tool-undo") !== null, "the notice");
  expect(p.versions()).toEqual(["Night fell."]);
  // It was open, so it stays, with the way back in it.
  expect(p.listed()).toBe(true);
  expect(document.activeElement).toBe(p.query(".earlier-versions"));
  await p.click("Undo", p.query(".tool-undo") ?? undefined);
  await p.until(() => p.query(".tool-undo") === null, "the version");
  expect(p.controller.state.get().branches[0]?.versions).toEqual(
    before[0]?.versions ?? [],
  );
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);

  // With the one version left, there is nothing to go to.
  await pickMenu(p.view, "Actions for AI rewrite · prose-v2", "Remove");
  await p.until(() => p.versions().length === 1, "it to go again");
  await p.click("Close");
  expect(p.listed()).toBe(false);
});

test("letting the other versions go asks first, and leaves the text as it is", async () => {
  const p = await open();
  await p.rewrite("The dark came down.");
  await p.show();
  const ask = () =>
    pickMenu(
      p.view,
      "Actions for One paragraph",
      "Keep the current version only",
    );
  await ask();
  expect(document.activeElement).toBe(p.button("Let them go"));
  await p.click("Cancel");
  expect(p.query(".tool-confirm")).toBeNull();
  expect(p.versions()).toHaveLength(2);
  await ask();
  await p.click("Let them go");
  await p.until(() => p.versions().length === 0, "them to go");
  expect(p.text()[1]).toBe("The dark came down.");
  expect(p.query(".earlier-versions")?.textContent).toContain("None.");
  await p.click("Close");
  expect(p.listed()).toBe(false);
});

test("versions with a beat of their own are in the margin, and listed with its name once others are", async () => {
  const p = await open();
  await act(async () => {
    (
      await p.controller.createBeat({ name: "It ends" }, ["p2"])
    )._unsafeUnwrap();
  });
  await p.rewrite("The dark came down.");
  expect(p.query(".beat-drafts > span")?.textContent).toBe("2 of 2");
  expect(p.listed()).toBe(false);
  // Part of a paragraph has no beat of its own.
  await act(async () => {
    (
      await p.controller.offerRewrite({
        target: {
          kind: "inline",
          blockId: "p1",
          startOffset: 0,
          endOffset: 4,
        },
        text: "Ada",
        activate: true,
      })
    )._unsafeUnwrap();
  });
  await p.until(() => p.listed(), "the way to them");
  await p.show();
  expect(
    [...p.view.querySelectorAll(".earlier-passage")].map((a) =>
      a.getAttribute("aria-label"),
    ),
  ).toEqual(["It ends", "Part of a paragraph"]);
  expect(p.versions().slice(2)).toEqual(["Mara", "Ada"]);
});

test("a version the storage refused to put back says so, and is saved once by the next try", async () => {
  const p = await open();
  await p.rewrite("The dark came down.");
  await p.show();
  p.refuse(true);
  await p.click("Put back");
  await p.until(() => p.query(".tool-problem") !== null, "the refusal");
  p.refuse(false);
  await act(async () => void (await p.session().flush()));
  const stored = (await p.storage.documents.load(DOC))._unsafeUnwrap();
  expect(JSON.stringify(stored.content)).toContain("Night fell.");
  const branches = JSON.stringify(
    (
      await p.storage.annotations.load(branchesAnnotationId(DOC))
    )._unsafeUnwrap(),
  );
  expect(branches.match(/The dark came down\./g)).toHaveLength(1);
  await p.click("Put back");
  await p.until(() => p.query(".tool-problem") === null, "the notice to go");
  expect(p.text()[1]).toBe("The dark came down.");
});

for (const article of [false, true])
  test(`stored versions that can't be read are said to be, and can be discarded, in ${article ? "an article" : "a scene"}`, async () => {
    const storage = createMemoryStorage();
    (
      await storage.documents.save({
        id: DOC,
        title: "The Mill",
        content: TEXT,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    if (article) {
      for (const command of [
        {
          type: "addActor",
          id: "mara",
          name: "Mara",
          kind: "person",
          notes: "",
        },
        {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "mara" },
          documentId: DOC,
        },
      ] as const)
        (await executeStoryCommand(storage, command))._unsafeUnwrap();
    }
    (
      await storage.annotations.save({
        id: branchesAnnotationId(DOC),
        documentId: DOC,
        kind: PASSAGE_BRANCHES_KIND,
        data: { version: 1, branches: "?" },
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const p = await open({
      storage,
      ...(article ? { path: "/world?at=actor:mara" } : {}),
    });
    await p.show();
    const panel = p.query(".earlier-versions");
    expect(panel?.textContent).toContain("could not be read");
    expect(panel?.textContent).toContain("The text is safe.");
    // Not "None": there are some.
    expect(panel?.textContent).not.toContain("None.");
    await p.click("Discard what can’t be read", panel ?? undefined);
    await p.until(() => p.query(".tool-problem") === null, "it to go");
    await p.rewrite("The dark came down.");
    expect(p.versions()).toHaveLength(2);
  });

for (const where of [
  "an article",
  "a tab that can only read",
  "the text alone",
])
  test(`a beat's versions are listed in ${where}, which has no arrows for them`, async () => {
    const storage = createMemoryStorage();
    const writer = await openWritingPage({ content: TEXT, storage });
    await act(async () => {
      (
        await writer.controller.createBeat({ name: "It ends" }, ["p2"])
      )._unsafeUnwrap();
      (
        await writer.controller.offerRewrite({
          target: { kind: "blocks", blockIds: ["p2"] },
          text: "The dark came down.",
        })
      )._unsafeUnwrap();
    });
    await writer.close();
    if (where === "an article")
      for (const command of [
        {
          type: "addActor",
          id: "mara",
          name: "Mara",
          kind: "person",
          notes: "",
        },
        {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "mara" },
          documentId: DOC,
        },
      ] as const)
        (await executeStoryCommand(storage, command))._unsafeUnwrap();
    const p = await open({
      storage,
      ...(where === "an article" ? { path: "/world?at=actor:mara" } : {}),
      readOnly: where === "a tab that can only read",
    });
    if (where === "the text alone")
      await act(async () => p.services.pageView.show("text"));
    await p.until(() => p.listed(), "the way to them");
    await p.show();
    expect(p.versions()).toEqual(["Night fell.", "The dark came down."]);
  });

test("a tab that can only read shows the versions, with nothing to change them by", async () => {
  const storage = createMemoryStorage();
  const writer = await openWritingPage({ content: TEXT, storage });
  await act(async () => {
    (
      await writer.controller.offerRewrite({
        target: { kind: "blocks", blockIds: ["p2"] },
        text: "The dark came down.",
      })
    )._unsafeUnwrap();
  });
  await writer.close();
  const p = await open({ storage, readOnly: true });
  // It has no work waiting, and still can be opened to read.
  expect(p.listed()).toBe(true);
  await p.show();
  expect(p.versions()).toEqual(["Night fell.", "The dark came down."]);
  expect(p.buttons(p.query(".earlier-versions") ?? undefined)).toEqual([]);
});
