/**
 * A scene's beats in the running app: writing and arranging them, drafting
 * their text, stepping between drafts, and beats read off text that has none.
 */
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { pickMenu } from "~/test/menu";
import {
  answer,
  DOC,
  openWritingPage,
  paragraph,
  slowAnswer,
  type WritingPage,
} from "~/test/writing-page";
import { readBeats } from "./beat-suggestions";
import { readTold } from "./beat-telling";
import { beatHere } from "./beats";
import { loadMoment, loadRows } from "./document-history";
import { beatsAnnotationId, PASSAGE_BEATS_KIND } from "./passages-model";
import {
  applyWriting,
  captureWritingSelection,
  runWriting,
  updateWriting,
  writingSlot,
} from "./writing-work";

const TEXT = [
  paragraph("p1", "Mara crossed the flats."),
  paragraph("p2", "Night fell."),
];
const BLANK = [paragraph("p0", "")];

const pages: WritingPage[] = [];
afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
});
type Plan = readonly (readonly [name: string, blocks?: readonly string[]])[];
/** A page with these beats, on these paragraphs. */
async function open(
  options: Parameters<typeof openWritingPage>[0] = {},
  plan: Plan = [],
) {
  const page = await openWritingPage({
    ...(options.storage ? {} : { content: TEXT }),
    ...options,
  });
  pages.push(page);
  await act(async () => {
    for (const [name, blocks] of plan)
      (await page.controller.createBeat({ name }, blocks))._unsafeUnwrap();
  });
  const cards = () => [
    ...page.view.querySelectorAll<HTMLElement>(".beat[role=group]"),
  ];
  const card = (name: string) => {
    const found = cards().find((c) => c.getAttribute("aria-label") === name);
    if (!found)
      throw new Error(
        `No beat ${name} among ${cards().map((c) => c.getAttribute("aria-label"))}`,
      );
    return found;
  };
  return {
    ...page,
    card,
    /** Each beat's sentence, in the order of the page. */
    names: () => cards().map((c) => c.getAttribute("aria-label")),
    name: (beat: string) =>
      card(beat).querySelector<HTMLTextAreaElement>(".beat-name"),
    /** Asks for another draft of a beat that has text. */
    again: async (beat: string, note = "Another way") => {
      await act(async () =>
        card(beat).querySelector<HTMLElement>(".beat-name")?.focus(),
      );
      await page.type(
        card(beat).querySelector<HTMLTextAreaElement>(".beat-note"),
        note,
      );
      await page.click("Draft again", card(beat));
    },
    /** The sentence with the caret in it. */
    here: () => {
      const at = document.activeElement;
      return at instanceof HTMLTextAreaElement && at.matches(".beat-name")
        ? at
        : null;
    },
    beat: (name: string) => {
      const found = page.controller.state
        .get()
        .beats.find((b) => b.name === name);
      if (!found) throw new Error(`${name} isn't saved`);
      return found;
    },
    /** The beat each block of the page belongs to, by its sentence. */
    owners: () => {
      const { liveBlocks, anchors, beats } = page.controller.state.get();
      return liveBlocks.map(
        ({ id }) => beats.find((b) => b.id === anchors[id])?.name ?? null,
      );
    },
    idle: () =>
      page.until(
        () => !page.services.documentWork.busy(new Set([DOC])),
        "the work to end",
      ),
  };
}
const THREE: Plan = [
  ["She crosses", ["p1"]],
  ["She waits"],
  ["It ends", ["p2"]],
];

// ------------------------------------------------------------------ Drafting

test("drafting an unwritten beat streams into its place, and the text it puts there is the beat's", async () => {
  const p = await open({}, [...THREE, ["The sun rises"]]);
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.sent.length === 1, "the request");
  // The plan tells the model what this beat is and what not to give away.
  expect(p.sent[0]).toContain("The beat:\nShe waits");
  expect(p.sent[0]).toContain("What happens before it:\n- She crosses");
  expect(p.sent[0]).toMatch(/Don’t write any of it[^\n]*\n- It ends/);

  await slow.send("The reeds were still.\n\nNothing");
  await p.until(
    () => p.query("[data-ghost] p + p")?.textContent === "Nothing",
    "the words as they arrive",
  );
  expect(p.card("She waits").textContent).toContain("Drafting… 5 words");
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  // One at a time.
  expect(
    p.button("Draft", p.card("The sun rises")).getAttribute("aria-disabled"),
  ).toBe("true");
  await slow.send(" moved.");
  await slow.end();
  await p.until(() => p.text().length === 3, "the draft");
  await p.idle();

  expect(p.text()[1]).toContain("The reeds were still.");
  expect(p.session().editor.children[1]).toMatchObject({
    type: "ai_segment",
    status: "ready",
  });
  expect(p.owners()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.view.querySelectorAll("[data-ghost]")).toHaveLength(1);
  expect(p.services.documentWork.pending()).toBe(false);
  // Saved, with the request it came from.
  const stored = (await p.storage.documents.load(DOC))._unsafeUnwrap();
  expect(JSON.stringify(stored.content)).toContain("Nothing moved.");
  const records = (
    await p.storage.annotations.listForDocument(DOC)
  )._unsafeUnwrap();
  expect(records.some((r) => r.kind === "ai_provenance")).toBe(true);
});

test("a first beat's draft opens an empty scene, over its blank line", async () => {
  const p = await open({ content: BLANK }, [["She crosses"], ["It ends"]]);
  p.replies.push(answer("Night fell."), answer("Mara set out."));
  // The later one first: the other's text still goes before it.
  await p.click("Draft", p.card("It ends"));
  await p.until(() => p.text().includes("Night fell."), "the ending");
  await p.idle();
  await p.click("Draft", p.card("She crosses"));
  await p.until(() => p.text().length === 2, "the opening");
  await p.idle();
  expect(p.text()).toEqual(["Mara set out.", "Night fell."]);
  expect(p.owners()).toEqual(["She crosses", "It ends"]);
  expect(p.sent[1]).toContain("It opens the scene");
});

test("another draft takes the text's place, and the arrows step between every draft", async () => {
  const p = await open({}, THREE);
  const drafts = () =>
    p.query(".beat-drafts > span", p.card("It ends"))?.textContent;
  expect(drafts()).toBeUndefined();
  for (const [i, text] of ["The dark came down.", "It was night."].entries()) {
    p.replies.push(answer(text));
    await p.again("It ends");
    await p.until(() => p.text()[1] === text, text);
    await p.idle();
    expect(drafts()).toBe(`${i + 2} of ${i + 2}`);
    expect(p.owners()).toEqual(["She crosses", "It ends"]);
  }
  expect(p.sent[0]).toContain("The current draft:\nNight fell.");
  expect(p.sent[1]).toContain("The current draft:\nThe dark came down.");
  // The beat's header steps through them, so nothing else needs to list them.
  expect(p.buttons()).not.toContain("Earlier versions");

  const step = (name: string) => p.click(name, p.card("It ends"));
  expect(p.button("Next draft").getAttribute("aria-disabled")).toBe("true");
  await step("Next draft");
  expect(drafts()).toBe("3 of 3");
  await step("Previous draft");
  await p.until(() => p.text()[1] === "The dark came down.", "the second");
  await step("Previous draft");
  await p.until(() => p.text()[1] === "Night fell.", "the writer's own");
  expect(drafts()).toBe("1 of 3");
  expect(p.button("Previous draft").getAttribute("aria-disabled")).toBe("true");
  await step("Next draft");
  await p.until(
    () => p.text()[1] === "The dark came down.",
    "the second again",
  );
  // The page's own Undo steps back too.
  await act(async () => p.session().editor.undo());
  await p.until(() => drafts() === "1 of 3", "the undo");
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
});

test("an accepted draft stays the beat's, and the notice says the others are beside it", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("The dark came down.\n\nIt was cold."));
  await p.again("It ends");
  await p.until(
    () => p.query("section[data-ai-segment]") !== null,
    "the draft",
  );
  await p.idle();
  await pickMenu(p.view, "Actions for It ends", "Accept the AI text");
  await p.until(() => p.text().length === 3, "ordinary paragraphs");
  expect(p.view.textContent).toContain(
    "Accepted. The other version is beside the beat.",
  );
  expect(p.owners()).toEqual(["She crosses", "It ends", "It ends"]);
  expect(p.buttons()).not.toContain("Earlier versions");
  await p.click("Previous draft");
  await p.until(() => p.text()[1] === "Night fell.", "the writer's own");
  expect(p.text()).toHaveLength(2);
});

test("a note is in the request, is kept for the next try when it fails, and goes once it is used", async () => {
  const p = await open({}, THREE);
  await act(async () => p.name("It ends")?.focus());
  const note = () =>
    p.query<HTMLTextAreaElement>(".beat-note", p.card("It ends"));
  // Nothing to ask with nothing in it.
  await p.press(note(), "Enter");
  await act(async () => note()?.focus());
  await p.type(note(), "Colder, and no moon");
  await p.press(note(), "Enter", { isComposing: true });
  await p.press(note(), "Enter", { shiftKey: true });
  expect(p.sent).toEqual([]);

  await p.press(note(), "Enter");
  await p.until(() => p.query(".beat .beat-problem") !== null, "the refusal");
  await p.idle();
  expect(p.sent[0]).toContain(
    "What the new draft must do differently:\nColder, and no moon",
  );
  expect(note()?.value).toBe("Colder, and no moon");
  p.replies.push(answer("Black night fell."));
  await p.click("Try again", p.card("It ends"));
  await p.until(() => p.text()[1] === "Black night fell.", "the draft");
  await p.idle();
  expect(p.sent[1]).toBe(p.sent[0] ?? "");
  expect(note()?.value).toBe("");
  expect(p.services.documentWork.pending()).toBe(false);
});

for (const end of ["failed", "stopped"] as const)
  test(`a draft that ${end} leaves the text as it was, and Try again works`, async () => {
    const p = await open({}, THREE);
    const slow = slowAnswer();
    p.replies.push(
      end === "failed"
        ? async () => new Response("Overloaded", { status: 503 })
        : slow.reply,
    );
    const before = JSON.stringify(p.session().editor.children);
    await p.again("It ends");
    if (end === "stopped") {
      await p.until(() => p.sent.length === 1, "the request");
      await slow.send("Half a");
      await p.click("Stop", p.card("It ends"));
      expect(slow.stopped()).toBe(true);
    }
    await p.until(() => p.query(".beat .beat-problem") !== null, "the reason");
    await p.idle();
    expect(JSON.stringify(p.session().editor.children)).toBe(before);
    expect(p.controller.state.get().branches).toEqual([]);

    p.replies.push(answer("The dark came down."));
    await p.click("Try again", p.card("It ends"));
    await p.until(() => p.text()[1] === "The dark came down.", "the draft");
    await p.idle();
    expect(p.query(".beat .beat-problem")).toBeNull();
    expect(p.services.documentWork.pending()).toBe(false);
  });

test("a draft the storage refused is in the page once, and Try again saves it without asking the model", async () => {
  const p = await open({}, THREE);
  p.replies.push(async () => {
    p.refuse(true);
    return answer("The reeds were still.")();
  });
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.query(".beat .beat-problem") !== null, "the refusal");
  expect(p.text()).toHaveLength(3);
  p.refuse(false);
  await p.click("Try again", p.card("She waits"));
  await p.until(() => p.query(".beat .beat-problem") === null, "the save");
  await p.idle();
  expect(p.sent).toHaveLength(1);
  expect(p.text()).toHaveLength(3);
  expect(p.owners()).toEqual(["She crosses", "She waits", "It ends"]);
  const stored = (await p.storage.documents.load(DOC))._unsafeUnwrap();
  expect(JSON.stringify(stored.content)).toContain("The reeds were still.");
});

test("a draft whose beat's text changed meanwhile stays out of it, and is shown to copy", async () => {
  const p = await open({}, THREE);
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await p.again("It ends");
  await p.until(() => p.sent.length === 1, "the request");
  await act(async () =>
    p.session().editor.tf.insertText("Then ", {
      at: { path: [1, 0], offset: 0 },
    }),
  );
  await slow.send("The dark came down.");
  await slow.end();
  await p.until(() => p.query(".beat-kept") !== null, "the draft kept aside");
  await p.idle();
  expect(p.text()[1]).toBe("Then Night fell.");
  expect(p.query(".beat-kept")?.textContent).toBe("The dark came down.");
  await p.click("Dismiss", p.card("It ends"));
  expect(p.query(".beat-kept")).toBeNull();
  // What was asked for is still there to ask again.
  const note = p.query<HTMLTextAreaElement>(".beat-note", p.card("It ends"));
  expect(note?.value).toBe("Another way");
  await p.type(note, "");
  expect(p.services.documentWork.pending()).toBe(false);
});

test("drafting every unwritten beat goes in order, and stops at the first that fails", async () => {
  const p = await open({}, [
    ["She crosses", ["p1"]],
    ["She waits"],
    ["A light"],
    ["It ends"],
  ]);
  p.replies.push(
    answer("The reeds were still."),
    async () => new Response("Overloaded", { status: 503 }),
  );
  await p.click("Draft 3 unwritten beats");
  await p.until(() => p.query(".beat .beat-problem") !== null, "the failure");
  await p.idle();
  expect(p.sent.map((s) => /The beat:\n(.*)/.exec(s)?.[1])).toEqual([
    "She waits",
    "A light",
  ]);
  expect(p.query(".beat-problem", p.card("A light"))).not.toBeNull();
  // After the last of the text, which no beat owns.
  expect(p.owners()).toEqual(["She crosses", null, "She waits"]);

  // Pressed again, it goes on from there.
  p.replies.push(answer("A lamp moved."), answer("Then none."));
  await p.click("Draft 2 unwritten beats");
  await p.until(() => p.text().includes("Then none."), "the rest");
  await p.idle();
  expect(p.query(".beat .beat-problem")).toBeNull();
  expect(p.owners().filter(Boolean)).toEqual([
    "She crosses",
    "She waits",
    "A light",
    "It ends",
  ]);
});

test("a beat written by hand while an earlier one is drafted is left alone", async () => {
  const p = await open({}, [
    ["She crosses", ["p1"]],
    ["She waits"],
    ["It ends"],
  ]);
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await p.click("Draft 2 unwritten beats");
  await p.until(() => p.sent.length === 1, "the request");
  const { id } = p.beat("It ends");
  await act(async () => {
    const { editor } = p.session();
    editor.tf.insertNodes(
      { type: "p", id: "mine", children: [{ text: "My own words." }] },
      { at: [editor.children.length] },
    );
    (await p.controller.anchorBlocks(["mine"], id))._unsafeUnwrap();
  });
  await slow.send("The reeds were still.");
  await slow.end();
  await p.until(() => p.text().includes("The reeds were still."), "the draft");
  await p.idle();
  expect(p.sent).toHaveLength(1);
  expect(p.text().at(-1)).toBe("My own words.");
});

test("writing on in the paragraph before a beat doesn't keep its draft out", async () => {
  const p = await open({}, THREE);
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.sent.length === 1, "the request");
  await act(async () =>
    p.session().editor.tf.insertText("Then ", {
      at: { path: [0, 0], offset: 0 },
    }),
  );
  await slow.send("The reeds were still.");
  await slow.end();
  await p.until(() => p.text().includes("The reeds were still."), "the draft");
  await p.idle();
  expect(p.owners()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.text()[0]).toStartWith("Then ");
  expect(p.query(".beat-problem")).toBeNull();
});

test("a draft kept aside stays on its beat while others are drafted, and can still be used", async () => {
  const p = await open({}, THREE);
  const slow = slowAnswer();
  p.replies.push(slow.reply, answer("The reeds were still."));
  await p.again("It ends");
  await p.until(() => p.sent.length === 1, "the request");
  await act(async () =>
    p.session().editor.tf.insertText("Then ", {
      at: { path: [1, 0], offset: 0 },
    }),
  );
  await slow.send("The dark came down.");
  await slow.end();
  await p.until(() => p.query(".beat-kept") !== null, "the draft kept aside");
  await p.idle();
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.text().includes("The reeds were still."), "the other");
  await p.idle();
  expect(p.query(".beat-kept", p.card("It ends"))?.textContent).toBe(
    "The dark came down.",
  );
  // Asked for all the same, it goes in and the writer's text is a step away.
  await p.click("Use it", p.card("It ends"));
  await p.until(() => p.text().at(-1) === "The dark came down.", "it to go in");
  await p.idle();
  expect(p.sent).toHaveLength(2);
  expect(p.query(".beat-kept")).toBeNull();
  await p.click("Previous draft", p.card("It ends"));
  await p.until(
    () => p.text().at(-1) === "Then Night fell.",
    "the writer's text",
  );
  expect(p.services.documentWork.pending()).toBe(false);
});

test("clearing a beat's sentence puts it back, and saves what else was changed", async () => {
  const p = await open({}, THREE);
  await act(async () => p.name("It ends")?.focus());
  const field = p
    .card("It ends")
    .querySelector<HTMLTextAreaElement>(".beat-field textarea");
  await p.type(field, "the letter is forged");
  await p.type(p.name("It ends"), "");
  await act(async () => (document.activeElement as HTMLElement).blur());
  await p.until(
    () => p.beat("It ends").holdsBack === "the letter is forged",
    "the change",
  );
  expect(p.names()).toContain("It ends");
});

// ------------------------------------------------------- Plan and text apart

const stale = (p: { card: (name: string) => HTMLElement }, name: string) =>
  p.card(name).textContent?.includes("The text may not match this now.");

/** Changes a beat's sentence and leaves it. */
const change = async (
  p: Awaited<ReturnType<typeof open>>,
  name: string,
  to: string,
) => {
  await act(async () => p.name(name)?.focus());
  await p.type(p.name(name), to);
  await act(async () => p.here()?.blur());
};

test("changing a beat changes its text to match, and the old text can be put back", async () => {
  const p = await open(
    {
      content: [
        paragraph("p1", "Mara crossed the flats."),
        {
          type: "p",
          id: "p2",
          children: [
            { text: "Night " },
            { text: "fell", italic: true },
            { text: "." },
          ],
        },
        paragraph("p3", "She waited."),
      ],
    },
    [
      ["She crosses", ["p1"]],
      ["It ends", ["p2", "p3"]],
    ],
  );
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.sent.length === 1, "the request");
  expect(p.sent[0]).toContain("What the plan said:\nIt ends\n");
  expect(p.sent[0]).toContain("What it says now:\nIt ends at dawn\n");
  expect(p.sent[0]).toContain("The passage:\nNight *fell*.\n\nShe waited.");
  expect(p.card("It ends at dawn").textContent).toContain(
    "Changing the text to match…",
  );
  await slow.send("Dawn *came*.\n\nShe waited.");
  await slow.end();
  await p.until(() => p.text()[1]?.includes("Dawn") === true, "the change");
  await p.until(() => p.query(".beat-matched") !== null, "what was done");
  expect(p.owners()).toEqual(["She crosses", "It ends at dawn"]);
  expect(p.text()[0]).toBe("Mara crossed the flats.");
  expect(stale(p, "It ends at dawn")).toBe(false);
  expect(p.services.documentWork.pending()).toBe(false);

  expect(p.card("It ends at dawn").textContent).toContain(
    "The text was changed to match.",
  );
  await p.click("Put it back", p.card("It ends at dawn"));
  await p.until(() => p.text()[1] === "Night fell.", "the old text");
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
  expect(p.query(".beat-matched")).toBeNull();
  expect(p.sent).toHaveLength(1);
});

test("Put it back goes to the text the change replaced, and the model hears what that was written for", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Dawn came."), answer("Noon came."));
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-matched") !== null, "the first change");
  await p.click("Put it back", p.card("It ends at dawn"));
  await p.until(() => stale(p, "It ends at dawn") === true, "the old text");
  await change(p, "It ends at dawn", "It ends at noon");
  await p.until(() => p.text()[1] === "Noon came.", "the second change");
  await p.until(() => p.query(".beat-matched") !== null, "what was done");
  expect(p.sent[1]).toContain("What the plan said:\nIt ends\n");
  await p.click("Put it back", p.card("It ends at noon"));
  await p.until(() => p.text()[1] === "Night fell.", "the old text again");
});

test("the warning follows the text on the page through Undo and the arrows", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Dawn came."));
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-matched") !== null, "the change");
  expect(stale(p, "It ends at dawn")).toBe(false);
  await act(async () => p.session().editor.undo());
  await p.until(() => p.text()[1] === "Night fell.", "the undo");
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
  expect(p.beat("It ends at dawn").outdated).toBe(true);
  await p.click("Next draft", p.card("It ends at dawn"));
  await p.until(() => p.text()[1] === "Dawn came.", "the change again");
  await p.until(() => stale(p, "It ends at dawn") === false, "it to go");
  await p.click("Previous draft", p.card("It ends at dawn"));
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
  // Saying again what the text was written for settles it.
  await change(p, "It ends at dawn", "It ends");
  await p.until(() => stale(p, "It ends") === false, "it to fit");
  await p.idle();
  expect(p.sent).toHaveLength(1);
});

/** Changes a beat's text by hand, from its start, and leaves it. */
const rewrite = async (
  p: Awaited<ReturnType<typeof open>>,
  block: number,
  to: string,
  leaveFor = 0,
) => {
  const { tf, api } = p.session().editor;
  await act(async () => tf.select(api.start([block])));
  await act(async () => tf.insertText(to, { at: api.range([block]) ?? [] }));
  await act(async () => tf.select(api.start([leaveFor])));
};

test("changing a beat's text by hand changes the beat to match, and it can be put back", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("What happens: Dawn comes."));
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.names().includes("Dawn comes."), "the beat");
  expect(p.sent[0]).toContain("The plan:\nWhat happens: It ends\n");
  expect(p.sent[0]).toContain("The passage before:\nNight fell.");
  expect(p.sent[0]).toContain("The passage now:\nDawn came.");
  await p.idle();
  // The text is what the writer touched, and stays.
  expect(p.text()).toEqual(["Mara crossed the flats.", "Dawn came."]);
  expect(p.names()).toEqual(["She crosses", "She waits", "Dawn comes."]);
  expect(stale(p, "Dawn comes.")).toBe(false);

  await p.click("Put it back", p.card("Dawn comes."));
  await p.until(() => stale(p, "It ends") === true, "the old beat");
  expect(p.query(".beat-told")).toBeNull();
  await p.idle();
  expect(p.sent).toHaveLength(1);
});

test("a beat that still tells its text stands, and new commas ask nothing", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("SAME"));
  await rewrite(p, 1, "night, fell!");
  await p.idle();
  expect(p.sent).toEqual([]);
  await rewrite(p, 1, "Night fell fast.");
  await p.until(() => p.sent.length === 1, "the question");
  await p.idle();
  expect(p.names()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.query(".beat-told")).toBeNull();
  // Nothing changed since.
  await rewrite(p, 1, "Night fell fast.");
  await p.idle();
  expect(p.sent).toHaveLength(1);
});

test("a beat the model couldn't be asked about is asked about next time, with nothing to dismiss", async () => {
  const p = await open({}, THREE);
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.sent.length === 1, "the question");
  await p.idle();
  expect(p.services.documentWork.pending()).toBe(false);
  expect(p.query(".beat-problem")).toBeNull();
  p.replies.push(answer("What happens: Dawn comes."));
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.names().includes("Dawn comes."), "the beat");
  expect(p.sent[1]).toContain("The passage before:\nNight fell.");
});

test("a beat changed while the model reads its text keeps what the writer said", async () => {
  const p = await open({}, THREE);
  const slow = slowAnswer();
  p.replies.push(slow.reply, answer("Dawn came."));
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.sent.length === 1, "the question");
  await change(p, "It ends", "The sun rises");
  await slow.send("What happens: Dawn comes.");
  await slow.end();
  await p.idle();
  expect(p.names()).toEqual(["She crosses", "She waits", "The sun rises"]);
});

test("a draft put in under the caret is not taken for the writer's", async () => {
  const p = await open({}, THREE);
  const { tf, api } = p.session().editor;
  await act(async () => tf.select(api.start([1])));
  p.replies.push(answer("The dark came down."));
  await p.again("It ends");
  await p.until(() => p.text()[1] === "The dark came down.", "the draft");
  await p.idle();
  await act(async () => tf.select(api.start([0])));
  await p.idle();
  expect(p.sent).toHaveLength(1);
  // Nor is a first draft, wherever the caret is.
  p.replies.push(answer("The reeds were still."));
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.text().length === 3, "the first draft");
  await p.idle();
  await act(async () => tf.select(api.start([1])));
  await act(async () => tf.select(api.start([0])));
  await p.idle();
  expect(p.sent).toHaveLength(2);
});

test("Undo after leaving a beat's text, and a cut across two, are asked about too", async () => {
  const p = await open({}, THREE);
  const { tf, api } = p.session().editor;
  p.replies.push(
    answer("What happens: Dawn comes."),
    answer("What happens: It ends"),
  );
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.names().includes("Dawn comes."), "the beat");
  await p.idle();
  await act(async () => p.session().editor.undo());
  expect(p.text()[1]).toBe("Night fell.");
  await act(async () => tf.select(api.start([0])));
  await p.until(() => p.names().includes("It ends"), "the beat to go back");
  await p.idle();

  p.replies.push(answer("SAME"));
  await act(async () => {
    tf.select({
      anchor: { path: [0, 0], offset: 4 },
      focus: api.end([1]) ?? { path: [1, 0], offset: 0 },
    });
    tf.deleteFragment();
  });
  expect(p.text()).toEqual(["Mara"]);
  await act(async () => tf.deselect());
  await p.until(() => p.sent.length === 3, "the question");
  expect(p.sent[2]).toContain("The plan:\nWhat happens: She crosses\n");
  await p.idle();
  expect(p.sent).toHaveLength(3);
});

test("leaving the page asks too, and a failure then is asked about again on return", async () => {
  const p = await open({}, THREE);
  const { tf, api } = p.session().editor;
  await act(async () => tf.select(api.start([1])));
  await act(async () => tf.insertText("Then "));
  await act(async () => p.router.navigate({ to: "/world" }));
  await p.until(() => p.sent.length === 1, "the question");
  await p.idle();
  await act(async () => p.router.history.back());
  await p.until(() => p.query(".beat") !== null, "the scene");
  p.replies.push(answer("What happens: Then it ends."));
  const back = p.session().editor;
  await act(async () => back.tf.select(back.api.start([1])));
  await act(async () => back.tf.select(back.api.start([0])));
  await p.until(() => p.names().includes("Then it ends."), "the beat");
  expect(p.sent.at(-1)).toContain("The passage before:\nNight fell.");
});

test("a beat follows its text with the beats hidden", async () => {
  const p = await open({}, THREE);
  await act(async () => p.services.pageView.show("text"));
  expect(p.query(".beat")).toBeNull();
  p.replies.push(answer("What happens: Dawn comes."));
  await rewrite(p, 1, "Dawn came.");
  await p.until(
    () => p.controller.state.get().beats.some((b) => b.name === "Dawn comes."),
    "the beat",
  );
});

test("a beat whose change is saved on a second try can still be put back", async () => {
  const p = await open({}, THREE);
  p.replies.push(async () => {
    p.refuse(true);
    return answer("What happens: Dawn comes.")();
  });
  await rewrite(p, 1, "Dawn came.");
  await p.until(() => p.names().includes("Dawn comes."), "the beat");
  p.refuse(false);
  expect(p.query(".beat-told", p.card("Dawn comes."))).not.toBeNull();
  await p.click("Put it back", p.card("Dawn comes."));
  await p.until(() => p.names().includes("It ends"), "the old beat");
});

test("the model's changed plan is read by its labels, and adds no line", () => {
  const beat = {
    id: "b",
    name: "He lies",
    summary: "",
    purpose: "",
    learns: "",
    holdsBack: "The key",
  };
  expect(
    readTold(
      "**What happens:** He tells her.\nDetail: In tears.\nKeep hidden: The key",
      beat,
    ),
  ).toEqual({ ...beat, name: "He tells her." });
  expect(readTold("SAME", beat)).toBeNull();
  expect(readTold("What happens: He lies", beat)).toBeNull();
  expect(readTold("I can’t help with that.", beat)).toBeUndefined();
  // The text gave the secret away. What happens is never emptied.
  for (const none of [
    "Keep hidden: NONE",
    "Keep hidden:",
    "Keep hidden: nothing.",
  ])
    expect(readTold(`What happens:\n${none}`, beat)).toEqual({
      ...beat,
      holdsBack: "",
    });
});

test("a change saved on a second try can be put back, and says so", async () => {
  const p = await open({}, THREE);
  p.replies.push(async () => {
    p.refuse(true);
    return answer("Dawn came.")();
  });
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-problem") !== null, "the refusal");
  p.refuse(false);
  await p.click("Try again", p.card("It ends at dawn"));
  await p.until(() => p.query(".beat-problem") === null, "the save");
  await p.until(() => p.query(".beat-matched") !== null, "what was done");
  await p.click("Put it back", p.card("It ends at dawn"));
  await p.until(() => p.text()[1] === "Night fell.", "the old text");
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
});

test("after a reopen, the model isn't told what an older draft was written for", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Dawn came."));
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-matched") !== null, "the change");
  await p.idle();
  await p.close();
  pages.splice(pages.length - 1);
  const again = await open({ storage: p.storage });
  await again.click("Previous draft", again.card("It ends at dawn"));
  await again.until(() => again.text()[1] === "Night fell.", "the old text");
  again.replies.push(answer("Noon came."));
  await change(again, "It ends at dawn", "It ends at noon");
  await again.until(() => again.sent.length === 1, "the request");
  expect(again.sent[0]).not.toContain("What the plan said");
  await again.idle();
});

test("a changed beat whose text still fits leaves the text alone", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Night fell.\n"));
  await change(p, "It ends", "The day ends");
  await p.until(() => p.sent.length === 1, "the request");
  await p.until(() => stale(p, "The day ends") === false, "the answer");
  await p.idle();
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  expect(p.query("[data-ai-segment]")).toBeNull();
  expect(p.query(".beat-matched")).toBeNull();
});

test("beats changed one after another are matched in turn, and one changed again starts over", async () => {
  const p = await open({}, THREE);
  const slow = slowAnswer();
  p.replies.push(
    slow.reply,
    answer("Mara ran over the flats."),
    answer("It rained all night."),
  );
  await change(p, "It ends", "It rains");
  await p.until(() => p.sent.length === 1, "the first request");
  await change(p, "She crosses", "She runs");
  await change(p, "It rains", "It rains all night");
  await p.until(() => slow.stopped(), "the first to stop");
  await p.until(() => p.text()[1] === "It rained all night.", "the last");
  await p.idle();
  expect(p.sent).toHaveLength(3);
  expect(p.sent[1]).toContain("What it says now:\nShe runs");
  // Its text was written for what the beat said at first.
  expect(p.sent[2]).toContain("What the plan said:\nIt ends\n");
  expect(p.text()).toEqual([
    "Mara ran over the flats.",
    "It rained all night.",
  ]);
  expect(p.query(".beat-problem")).toBeNull();
});

test("text a model can't give back whole is changed only when asked", async () => {
  const p = await open(
    {
      content: [
        { type: "h2", id: "p1", children: [{ text: "Dusk" }] },
        paragraph("p2", "Night fell."),
      ],
    },
    [["It ends", ["p1", "p2"]]],
  );
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
  expect(p.sent).toEqual([]);
  p.replies.push(answer("Dawn came."));
  await p.click("Change it to match", p.card("It ends at dawn"));
  await p.until(() => p.text()[0] === "Dawn came.", "the change");
});

test("a change that fails or a moved beat says the text may not match, until the writer says it does", async () => {
  const p = await open({}, THREE);
  // The model has no answer. Nobody asked, so the beat says no more than this.
  await change(p, "It ends", "It ends badly");
  await p.until(() => p.sent.length === 1, "the request");
  await p.idle();
  await p.until(() => !p.services.documentWork.pending(), "it to be let go");
  expect(p.query(".beat .beat-problem")).toBeNull();
  expect(stale(p, "It ends badly")).toBe(true);
  // Pressed for, it says why not, and can be tried again.
  await p.click("Change it to match", p.card("It ends badly"));
  await p.until(() => p.query(".beat .beat-problem") !== null, "why not");
  await p.click("Try again", p.card("It ends badly"));
  await p.until(() => p.sent.length === 3, "the next try");
  expect(p.sent[2]).toContain("Change the passage to match the plan");
  expect(p.sent[2]).toContain("What the plan said:\nIt ends\n");
  await p.until(() => p.query(".beat .beat-problem") !== null, "why not");
  await p.click("Dismiss", p.card("It ends badly"));
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  await p.click("It’s fine", p.card("It ends badly"));
  await p.until(() => stale(p, "It ends badly") === false, "it to go");
  expect(p.beat("It ends badly").outdated).toBeUndefined();

  // One with nothing written has nothing to go out of date.
  await act(async () => p.name("She waits")?.focus());
  await p.type(p.name("She waits"), "She sleeps");
  await act(async () => p.here()?.blur());
  await p.until(() => p.beat("She sleeps") !== undefined, "the change");
  expect(p.beat("She sleeps").outdated).toBeUndefined();

  // A visit that changes nothing says nothing.
  await act(async () => p.name("She crosses")?.focus());
  await act(async () => p.here()?.blur());
  await pickMenu(p.view, "Actions for She crosses", "Move down");
  await p.until(() => stale(p, "She crosses") === true, "the move's warning");

  // A new draft is written to the plan as it is.
  p.replies.push(answer("She had crossed."));
  await p.again("She crosses");
  await p.until(() => p.text()[0] === "She had crossed.", "the draft");
  await p.idle();
  await p.until(() => stale(p, "She crosses") === false, "the warning to go");
});

test("text in another order than its beats is said, and moved on request", async () => {
  const p = await open({}, [
    ["It ends", ["p2"]],
    ["She crosses", ["p1"]],
  ]);
  expect(p.query(".beats-order")?.textContent).toContain(
    "The text isn’t in the order of the beats.",
  );
  await p.click("Move the text to match");
  await p.until(() => p.query(".beats-order") === null, "the order");
  expect(p.text()).toEqual(["Night fell.", "Mara crossed the flats."]);
  await act(async () => p.session().editor.undo());
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
});

// ------------------------------------------------------------- With the keys

test("a plan is typed line after line: Enter saves a beat and opens the next, Escape leaves off", async () => {
  const p = await open({ content: BLANK });
  await p.click("+ Add a beat");
  await p.until(() => p.here() !== null, "the caret in a new beat");
  await p.type(p.here(), "She crosses\nthe flats");
  expect(p.here()?.value).toBe("She crosses the flats");
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "the next");
  await p.type(p.here(), "It ends");
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "a third");
  await p.press(p.here(), "Escape");
  expect(p.names()).toEqual(["She crosses the flats", "It ends"]);
  expect(p.services.documentWork.pending()).toBe(false);

  // From one that is there, the new one comes after it.
  await act(async () => p.name("She crosses the flats")?.focus());
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "one between");
  await p.type(p.here(), "She waits");
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "one more");
  // Backspace on an empty one drops it and goes back to the one before.
  await p.press(p.here(), "Backspace");
  await p.until(() => p.here()?.value === "She waits", "the one before");
  expect(p.names()).toEqual(["She crosses the flats", "She waits", "It ends"]);
  expect(p.controller.state.get().beats.map((b) => b.name)).toEqual([
    "She crosses the flats",
    "She waits",
    "It ends",
  ]);
});

test("Enter that ends a word being composed does nothing else", async () => {
  const p = await open({ content: BLANK });
  await p.click("+ Add a beat");
  await p.until(() => p.here() !== null, "a new beat");
  await p.type(p.here(), "彼女は渡る");
  await p.press(p.here(), "Enter", { isComposing: true });
  await p.press(p.here(), "Escape", { isComposing: true });
  expect(p.here()?.value).toBe("彼女は渡る");
  expect(p.controller.state.get().beats).toEqual([]);
  await p.press(p.here(), "Enter");
  await p.until(() => p.controller.state.get().beats.length === 1, "the beat");
});

test("Ctrl+Enter drafts the beat, saving a new or changed one first", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("She slept."), answer("A bell rang."));
  await act(async () => p.name("She waits")?.focus());
  await p.type(p.here(), "She sleeps");
  await p.press(p.here(), "Enter", { ctrlKey: true });
  await p.until(() => p.text()[1] === "She slept.", "the draft");
  await p.idle();
  expect(p.sent[0]).toContain("The beat:\nShe sleeps");

  await p.click("+ Add a beat");
  await p.until(() => p.here()?.value === "", "a new beat");
  await p.type(p.here(), "A bell");
  await p.press(p.here(), "Enter", { metaKey: true });
  await p.until(() => p.text().at(-1) === "A bell rang.", "its draft");
  await p.idle();
  expect(p.owners()).toEqual([
    "She crosses",
    "She sleeps",
    "It ends",
    "A bell",
  ]);
});

test("a beat with text has no Draft button, and Ctrl+Enter only saves its sentence", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Dawn came."));
  await act(async () => p.name("It ends")?.focus());
  const offered = p.buttons();
  expect(p.card("She waits").textContent).toContain("Draft");
  expect(offered).not.toContain("Redraft");
  expect(p.card("It ends").textContent).not.toContain("Draft");
  await p.press(p.here(), "Enter", { ctrlKey: true });
  await p.idle();
  expect(p.sent).toEqual([]);
  // A changed one changes its text to match, as leaving it does.
  await p.type(p.here(), "It ends at dawn");
  await p.press(p.here(), "Enter", { ctrlKey: true });
  await p.until(() => p.text()[1] === "Dawn came.", "the change");
  await p.idle();
  expect(p.sent).toHaveLength(1);
  expect(p.sent[0]).toContain("What the plan said:\nIt ends\n");
});

test("Regenerate sends the same request while the beat is the same, and the beat as it is once it changed", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("The reeds were still."), answer("Nothing moved."));
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.text()[1] === "The reeds were still.", "the draft");
  await p.idle();
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "Nothing moved.", "another");
  await p.idle();
  expect(p.sent[1]).toBe(p.sent[0] ?? "");

  // The model fails to change the text to match, so it doesn't fit.
  await change(p, "She waits", "She sleeps");
  await p.until(() => stale(p, "She sleeps") === true, "the warning");
  await p.idle();
  const before = p.sent.length;
  p.replies.push(answer("She slept."));
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "She slept.", "the new plan's text");
  await p.idle();
  expect(p.sent).toHaveLength(before + 1);
  expect(p.sent.at(-1)).toContain("The beat:\nShe sleeps\n");
  expect(p.sent.at(-1)).toContain("What happens before it:\n- She crosses");
  expect(p.sent.at(-1)).not.toContain("She waits");
  await p.until(() => stale(p, "She sleeps") === false, "the warning to go");
  expect(p.beat("She sleeps").outdated).toBeUndefined();
  expect(p.owners()).toEqual(["She crosses", "She sleeps", "It ends"]);

  // The version it replaced was for the old plan, and still says so.
  await p.click("Previous draft", p.card("She sleeps"));
  await p.until(() => p.text()[1] === "Nothing moved.", "the one before");
  await p.until(() => stale(p, "She sleeps") === true, "the warning back");
});

test("Regenerate keeps what Write was asked for, until the beat changes", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("The light had flown."), answer("The sun was down."));
  const slot = writingSlot(p.services.documentWork, DOC);
  await act(async () => {
    updateWriting(slot, { job: "Rewrite", direction: "Make it rhyme" });
    captureWritingSelection(
      slot,
      p.session(),
      { kind: "blocks", blockIds: ["p2"] },
      "Night fell.",
    );
    await runWriting(slot, p.services.generation);
    const [draft] = slot.state.get().drafts;
    if (!draft) throw new Error(slot.state.get().problem);
    await applyWriting(slot, draft, "replace");
  });
  await p.until(() => p.text()[1] === "The light had flown.", "the rewrite");
  await p.idle();
  expect(p.owners()).toEqual(["She crosses", "It ends"]);
  expect(p.sent[0]).toContain("Make it rhyme");
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "The sun was down.", "another");
  await p.idle();
  expect(p.sent[1]).toBe(p.sent[0] ?? "");

  await change(p, "It ends", "It ends at dawn");
  await p.until(() => stale(p, "It ends at dawn") === true, "the warning");
  await p.idle();
  p.replies.push(answer("Dawn came."));
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "Dawn came.", "the new plan's text");
  await p.idle();
  expect(p.sent.at(-1)).toContain("The beat:\nIt ends at dawn\n");
});

test("Regenerate of text that was changed to match asks for that change again", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("Dawn came."), answer("Dawn broke."));
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-matched") !== null, "the change");
  await p.click("Keep", p.card("It ends at dawn"));
  await p.idle();
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "Dawn broke.", "another");
  await p.idle();
  expect(p.sent[1]).toBe(p.sent[0] ?? "");
  // It is a draft of its own by now, not a change to tell the writer of.
  expect(p.query(".beat-matched")).toBeNull();
});

test("a beat's new text is not said to be matched because another beat's was", async () => {
  const p = await open({}, THREE);
  p.replies.push(
    answer("The reeds were still."),
    answer("Dawn came."),
    answer("Nothing moved."),
  );
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.text()[1] === "The reeds were still.", "the draft");
  await p.idle();
  await change(p, "It ends", "It ends at dawn");
  await p.until(() => p.query(".beat-matched") !== null, "the change");
  await p.idle();
  const block = p.controller.state.get().liveBlocks[1]?.id;
  const [regenerate] = [
    ...p.view.querySelectorAll<HTMLElement>(
      `[data-block-id="${block}"] button`,
    ),
  ].filter((b) => b.textContent === "Regenerate");
  await act(async () => regenerate?.click());
  await p.until(() => p.text()[1] === "Nothing moved.", "another");
  await p.idle();
  expect(p.query(".beat-matched", p.card("She waits"))).toBeNull();
});

test("Regenerate of AI text that is only part of a beat's text replaces that part alone", async () => {
  const p = await open({}, THREE);
  p.replies.push(answer("The reeds were still."), answer("Nothing moved."));
  await p.click("Draft", p.card("She waits"));
  await p.until(() => p.text()[1] === "The reeds were still.", "the draft");
  await p.idle();
  await act(async () => {
    p.session().editor.tf.insertNodes(
      { type: "p", id: "mine", children: [{ text: "My own words." }] },
      { at: [2] },
    );
  });
  const id = p.beat("She waits").id;
  await act(async () => {
    await p.controller.anchorBlocks(["mine"], id);
  });
  await p.click("Regenerate");
  await p.until(() => p.text()[1] === "Nothing moved.", "another");
  await p.idle();
  expect(p.text()[2]).toBe("My own words.");
  expect(p.sent[1]).toBe(p.sent[0] ?? "");
});

test("Escape puts a changed beat back, and Alt with an arrow moves it with its text", async () => {
  const p = await open({}, THREE);
  await act(async () => p.name("It ends")?.focus());
  await p.type(p.here(), "It ends badly");
  await p.press(p.here(), "Escape");
  expect(p.name("It ends")?.value).toBe("It ends");
  expect(document.activeElement).not.toBe(p.name("It ends"));
  expect(p.beat("It ends").outdated).toBeUndefined();

  await act(async () => p.name("It ends")?.focus());
  for (const names of [
    ["She crosses", "It ends", "She waits"],
    ["It ends", "She crosses", "She waits"],
  ]) {
    await p.press(p.name("It ends"), "ArrowUp", { altKey: true });
    await p.until(() => p.names().join() === names.join(), names.join());
  }
  await p.until(() => p.text()[0] === "Night fell.", "its text");
  await p.until(() => p.here()?.value === "It ends", "the caret with it");
  await p.press(p.here(), "ArrowDown", { altKey: true });
  await p.until(() => p.names()[1] === "It ends", "it back down");
  await p.until(() => p.text()[1] === "Night fell.", "its text");
});

test("a removed beat keeps its text, and Undo puts it back in its place on it", async () => {
  const p = await open({}, THREE);
  const before = p.controller.state.get();
  await pickMenu(
    p.view,
    "Actions for She crosses",
    "Remove the beat, keep its text",
  );
  await p.until(() => p.query(".beats-notice") !== null, "the notice");
  expect(p.names()).toEqual(["She waits", "It ends"]);
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  await p.click("Undo", p.query(".beats-notice") ?? undefined);
  await p.until(() => p.names().length === 3, "the beat");
  expect(p.controller.state.get().beats).toEqual(before.beats);
  expect(p.controller.state.get().anchors).toEqual(before.anchors);
  expect(p.query(".beats-notice")).toBeNull();
});

test("typing where an unwritten beat's text goes makes it the beat's", async () => {
  const p = await open({}, THREE);
  await act(async () => p.query("[data-ghost]")?.click());
  await p.until(() => p.text().length === 3, "a line for it");
  await act(async () => p.session().editor.tf.insertText("The reeds."));
  await p.until(() => p.query("[data-ghost]") === null, "it to be written");
  expect(p.text()[1]).toBe("The reeds.");
  expect(p.owners()).toEqual(["She crosses", "She waits", "It ends"]);
});

// ------------------------------------------------------------------- Storage

for (const change of [false, true])
  test(`a ${change ? "change to a beat" : "new beat"} the storage refused says so, and is saved once by the next try`, async () => {
    const p = await open({}, change ? THREE : [["She crosses", ["p1"]]]);
    if (change) await act(async () => p.name("It ends")?.focus());
    else {
      await p.click("+ Add a beat");
      await p.until(() => p.here() !== null, "a new beat");
    }
    await p.type(p.here(), "The bells ring");
    p.refuse(true);
    await act(async () => p.here()?.blur());
    await p.until(
      () => p.query(".beat-problem", p.card("The bells ring")) !== null,
      "the refusal",
    );
    expect(p.services.documentWork.pending()).toBe(true);
    // What was typed is still there to be changed.
    await act(async () => p.name("The bells ring")?.focus());
    await p.type(p.here(), "The bells stop");
    p.refuse(false);
    await act(async () => p.here()?.blur());
    await p.until(() => !p.services.documentWork.pending(), "the save");
    expect(p.query(".beat-problem")).toBeNull();
    expect(p.names()).toEqual(
      change
        ? ["She crosses", "She waits", "The bells stop"]
        : ["She crosses", "The bells stop"],
    );
    const stored = (
      await p.storage.annotations.load(beatsAnnotationId(DOC))
    )._unsafeUnwrap();
    expect(JSON.stringify(stored).match(/The bells/g)).toHaveLength(1);
    expect(JSON.stringify(stored)).toContain("The bells stop");
  });

test("a beat being written outlasts Escape in the text and leaving the page", async () => {
  const p = await open({}, THREE);
  await act(async () => p.name("It ends")?.focus());
  await p.type(p.here(), "It ends badly");
  await p.press(p.query(".prose"), "Escape");
  expect(p.name("It ends badly")?.value).toBe("It ends badly");
  await act(async () => p.services.pageView.show("text"));
  expect(p.query(".beats")).toBeNull();
  await act(async () => p.services.pageView.show("beats"));
  expect(p.name("It ends badly")?.value).toBe("It ends badly");
});

test("stored beats that can't be read are said to be, and go only when the writer says so", async () => {
  const storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: DOC,
      title: "The Mill",
      content: TEXT,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (
    await storage.annotations.save({
      id: beatsAnnotationId(DOC),
      documentId: DOC,
      kind: PASSAGE_BEATS_KIND,
      data: { version: 1, beats: "?" },
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const p = await open({ storage });
  const said = () => p.query(".beats-head .beat-problem")?.textContent;
  expect(said()).toContain("could not be read");
  expect(said()).toContain("The text is safe.");
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  await p.click("Discard what can’t be read");
  await p.until(() => said() === undefined, "the notice to go");
  await act(async () => {
    (await p.controller.createBeat({ name: "She crosses" }))._unsafeUnwrap();
  });
  expect(p.names()).toEqual(["She crosses"]);
});

// --------------------------------------------------------- Beats off the text

test("the model's list is read however it is numbered, and never past the text", () => {
  const ids = ["a", "b", "c", "d"];
  expect(readBeats("1: She crosses.\n3: Night falls.", ids)).toEqual([
    { name: "She crosses.", blocks: ["a", "b"] },
    { name: "Night falls.", blocks: ["c", "d"] },
  ]);
  // What comes before the first is part of it; order and repeats are ours.
  expect(
    readBeats(
      "Here are the beats:\n- [4] She sleeps.\n**2.** She crosses.\n2: Again.\n9: Nowhere.\n0: None.",
      ids,
    ),
  ).toEqual([
    { name: "She crosses.", blocks: ["a", "b", "c"] },
    { name: "She sleeps.", blocks: ["d"] },
  ]);
  expect(readBeats("I can’t do that.", ids)).toEqual([]);
});

test("suggested beats are only shown until Keep, which puts each on its paragraphs", async () => {
  const p = await open({
    content: [
      paragraph("p1", "Mara crossed the flats."),
      paragraph("gap", ""),
      paragraph("p2", "The reeds were still."),
      paragraph("p3", "Night fell."),
    ],
  });
  p.replies.push(answer("1: She crosses.\n3: It ends."));
  await p.click("Suggest beats");
  await p.until(() => p.query(".beat-suggested") !== null, "the suggestions");
  // Numbered without the blank line.
  expect(p.sent[0]).toContain("[2] The reeds were still.\n\n[3] Night fell.");
  const shown = () =>
    [...p.view.querySelectorAll(".beat-suggested")].map((b) => b.textContent);
  expect(shown()).toEqual(["She crosses.", "It ends."]);
  expect(p.controller.state.get().beats).toEqual([]);
  expect(p.services.documentWork.pending()).toBe(true);

  await p.click("Discard");
  expect(shown()).toEqual([]);
  expect(p.controller.state.get().beats).toEqual([]);
  expect(p.services.documentWork.pending()).toBe(false);

  p.replies.push(answer("1: She crosses.\n3: It ends."));
  await p.click("Suggest beats");
  await p.until(() => shown().length === 2, "them again");
  await p.click("Keep");
  await p.until(() => p.names().length === 2, "the beats");
  expect(shown()).toEqual([]);
  expect(p.owners()).toEqual([
    "She crosses.",
    null,
    "She crosses.",
    "It ends.",
  ]);
  expect(p.buttons()).not.toContain("Suggest beats");
  expect(p.text()).toHaveLength(4);
});

test("a reading that fails, says nothing or is stopped leaves no beats", async () => {
  const p = await open();
  const problem = () => p.query(".beats-head .beat-problem")?.textContent;
  await p.click("Suggest beats");
  await p.until(() => problem() !== undefined, "the failure");
  await p.click("Dismiss");
  p.replies.push(answer("It is a lovely scene."));
  await p.click("Suggest beats");
  await p.until(
    () => problem()?.includes("had no beats in it") === true,
    "the empty answer",
  );
  await p.click("Dismiss");
  const slow = slowAnswer();
  p.replies.push(slow.reply);
  await p.click("Suggest beats");
  await p.until(() => p.sent.length === 3, "the request");
  await p.click("Stop");
  await p.until(() => p.buttons().includes("Suggest beats"), "the offer again");
  expect(slow.stopped()).toBe(true);
  expect(problem()).toBeUndefined();
  expect(p.controller.state.get().beats).toEqual([]);
});

test("a beat started at a paragraph takes the text as far as the next beat, and its place in the order", async () => {
  const five = ["a", "b", "c", "d", "e"].map((id) => paragraph(id, id));
  const p = await open({ content: five }, [
    ["First", ["a", "b"]],
    ["Unwritten"],
    ["Last", ["e"]],
  ]);
  const at = (id: string) => beatHere(p.controller.state.get(), id);
  const { id: last } = p.beat("Last");
  // Free text up to the next beat, and the end of a beat that is split.
  expect(at("c")).toEqual({ before: last, blocks: ["c", "d"] });
  expect(at("d")).toEqual({ before: last, blocks: ["d"] });
  expect(at("b")).toEqual({
    before: p.beat("Unwritten").id,
    blocks: ["b"],
  });
  expect(at("gone")).toBeNull();

  // Under the pointer it is offered, except where a beat starts already.
  const over = (id: string) =>
    act(async () => {
      p.query(`.prose [data-block-id="${id}"]`)?.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          pointerType: "mouse",
        }),
      );
    });
  await over("a");
  expect(p.query(".beat-here")).toBeNull();
  await over("b");
  await p.click("+ Beat here");
  await p.until(() => p.here()?.value === "", "a new beat");
  await p.type(p.here(), "Second");
  await act(async () => p.here()?.blur());
  await p.until(() => p.controller.state.get().beats.length === 4, "it");
  expect(p.names()).toEqual(["First", "Second", "Unwritten", "Last"]);
  expect(p.owners()).toEqual(["First", "Second", null, null, "Last"]);

  // The keyboard's way: the selection's toolbar.
  await act(async () =>
    p.session().editor.tf.select({
      anchor: { path: [2, 0], offset: 0 },
      focus: { path: [2, 0], offset: 1 },
    }),
  );
  await p.click("Beat", p.query(".selection-toolbar") ?? undefined);
  await p.until(() => p.here()?.value === "", "another");
  await p.type(p.here(), "Third");
  await act(async () => p.here()?.blur());
  await p.until(() => p.controller.state.get().beats.length === 5, "it too");
  expect(p.names()).toEqual(["First", "Second", "Unwritten", "Third", "Last"]);
  expect(p.owners()).toEqual(["First", "Second", "Third", "Third", "Last"]);
  expect(p.query(".beats-order")).toBeNull();
});

// ------------------------------------------------------------------ The page

test("what the page shows is chosen in the bar and kept for the world", async () => {
  const storage = createMemoryStorage();
  const data = new Map<string, string>();
  const first = await open({ storage: await seeded(storage), data }, THREE);
  const show = (p: WritingPage, name: string) =>
    act(async () =>
      [...p.view.querySelectorAll<HTMLElement>('[aria-label="Show"] label')]
        .find((l) => l.textContent === name)
        ?.click(),
    );
  const shows = (p: WritingPage) => p.query(".sheet")?.dataset.view;
  expect(shows(first)).toBe("both");
  await show(first, "Text");
  expect(shows(first)).toBe("text");
  expect(first.query(".beats")).toBeNull();
  await show(first, "Beats");
  expect(first.names()).toHaveLength(3);
  // Alone they are a list, with no places kept in the text.
  expect(first.query("[data-ghost]")).toBeNull();
  await first.close();
  pages.splice(0);

  const again = await open({ storage, data });
  expect(shows(again)).toBe("beats");
  // Something else stored there is no reason to show nothing.
  data.set("worldcrafter:w1:page-view", "sideways");
  await again.close();
  pages.splice(0);
  expect(shows(await open({ storage, data }))).toBe("both");
});

async function seeded(
  storage: StorageAdapter,
  article = false,
): Promise<StorageAdapter> {
  (
    await storage.documents.save({
      id: DOC,
      title: "The Mill",
      content: TEXT,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(storage, {
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(storage, {
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "mara" },
      aliases: [],
      tags: [],
      status: "draft",
      summary: "A salt carrier.",
    })
  )._unsafeUnwrap();
  if (article)
    (
      await executeStoryCommand(storage, {
        type: "setArticleDocument",
        ref: { kind: "actor", id: "mara" },
        documentId: DOC,
      })
    )._unsafeUnwrap();
  return storage;
}

test("a name in the text opens its article beside it, and not with the text alone", async () => {
  const p = await open({ storage: await seeded(createMemoryStorage()) });
  const name = () => p.query("[data-entry]");
  await p.until(() => name() !== null, "the name to be marked");
  expect(name()?.textContent).toBe("Mara");
  await act(async () => name()?.click());
  await p.until(() => p.query(".reference") !== null, "the article");
  expect(p.query(".reference")?.getAttribute("aria-label")).toBe("Mara");
  expect(p.query(".reference")?.textContent).toContain("A salt carrier.");
  expect(p.query<HTMLAnchorElement>(".reference h2 a")?.href).toContain(
    "actor",
  );
  await p.press(document.body, "Escape");
  expect(p.query(".document-dock")?.hidden).toBe(true);

  await act(async () => p.services.pageView.show("text"));
  await act(async () => name()?.click());
  expect(p.query(".document-dock")?.hidden).toBe(true);
});

test("a tab that can only read shows the beats, with nothing to change them by", async () => {
  const storage = await seeded(createMemoryStorage());
  const writer = await open({ storage }, THREE);
  await act(async () => {
    (
      await writer.controller.updateBeat(writer.beat("It ends").id, {
        outdated: true,
      })
    )._unsafeUnwrap();
  });
  await writer.close();
  pages.splice(0);

  const p = await open({ storage, readOnly: true });
  expect(p.names()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.buttons(p.query(".beats") ?? undefined)).toEqual([
    "Hide the text of She crosses",
    "Not written yet.",
    "Hide the text of It ends",
  ]);
  expect(stale(p, "It ends")).toBe(true);
  for (const field of p.view.querySelectorAll<HTMLTextAreaElement>(
    ".beats textarea",
  ))
    expect(field.readOnly).toBe(true);
  // The keys change nothing either.
  await act(async () => p.name("It ends")?.focus());
  await p.press(p.here(), "ArrowUp", { altKey: true });
  await p.press(p.here(), "Enter", { ctrlKey: true });
  await p.press(p.here(), "Enter");
  expect(p.names()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.sent).toEqual([]);
  expect(p.services.documentWork.pending()).toBe(false);
});

test("an article has no beats, and no switch to show them", async () => {
  const p = await open({
    storage: await seeded(createMemoryStorage(), true),
    path: "/world?at=actor:mara",
  });
  expect(p.query(".beats")).toBeNull();
  expect(p.query('.document-toolbar [aria-label="Show"]')).toBeNull();
});

// ------------------------------------------------------------------ Folding

/** The paragraphs the page's own rules hide. */
const outOfSight = (p: WritingPage) =>
  [...p.view.querySelectorAll<HTMLElement>(".prose > [data-block-id]")]
    .filter((block) => getComputedStyle(block).display === "none")
    .map((block) => block.dataset.blockId);
const fold = (p: WritingPage, beat: string) =>
  p.click(`Hide the text of ${beat}`);
const caretIn = (p: WritingPage, block: number, offset = 0) =>
  act(async () => p.session().editor.tf.select({ path: [block, 0], offset }));

test("folding a beat hides its text alone, lets go of a caret in it, and lasts a reload", async () => {
  const storage = await seeded(createMemoryStorage());
  const data = new Map<string, string>();
  const p = await open({ storage, data }, THREE);
  const before = p.session().editor.children;
  await caretIn(p, 0, 4);
  await fold(p, "She crosses");
  expect(outOfSight(p)).toEqual(["p1"]);
  expect(p.card("She crosses").textContent).toContain("4 words");
  expect(p.session().editor.selection).toBeNull();
  expect(p.session().editor.children).toEqual(before);
  await p.close();
  pages.splice(0);

  const again = await open({ storage, data });
  expect(outOfSight(again)).toEqual(["p1"]);
  await again.click("Show the text of She crosses");
  expect(outOfSight(again)).toEqual([]);
  // An unwritten beat has nothing to fold.
  expect(() => again.button("Hide the text of She waits")).toThrow();
});

test("a caret elsewhere stays when a beat is folded", async () => {
  const p = await open({}, THREE);
  await caretIn(p, 1, 3);
  await fold(p, "She crosses");
  expect(p.session().editor.selection?.focus.path).toEqual([1, 0]);
});

test("text that changes in a folded beat is shown, and Undo doesn't fold it again", async () => {
  const p = await open({}, THREE);
  await fold(p, "She crosses");
  await act(async () =>
    p
      .session()
      .editor.tf.insertText("Then ", { at: { path: [0, 0], offset: 0 } }),
  );
  await p.until(() => outOfSight(p).length === 0, "the changed text");
  await act(async () => p.session().editor.tf.undo());
  expect(p.text()[0]).toBe("Mara crossed the flats.");
  expect(outOfSight(p)).toEqual([]);
});

test("text changed while the page is closed is shown when it opens", async () => {
  const storage = await seeded(createMemoryStorage());
  const data = new Map<string, string>();
  const p = await open({ storage, data }, THREE);
  await fold(p, "She crosses");
  await p.close();
  pages.splice(0);
  const saved = (await storage.documents.load(DOC))._unsafeUnwrap();
  (
    await storage.documents.save({
      ...saved,
      content: [paragraph("p1", "Someone else wrote this."), ...TEXT.slice(1)],
    })
  )._unsafeUnwrap();
  expect(outOfSight(await open({ storage, data }))).toEqual([]);
});

test("Backspace into a folded beat, and a selection across one, open it", async () => {
  const p = await open({}, THREE);
  const { editor } = p.session();
  await fold(p, "She crosses");
  await caretIn(p, 1);
  await act(async () => editor.tf.deleteBackward("character"));
  await p.until(() => outOfSight(p).length === 0, "the joined text");
  expect(p.text()).toEqual(["Mara crossed the flats.Night fell."]);
  await act(async () => editor.tf.undo());

  await fold(p, "She crosses");
  await act(async () =>
    editor.tf.select({
      anchor: { path: [0, 0], offset: 2 },
      focus: { path: [1, 0], offset: 2 },
    }),
  );
  await p.until(() => outOfSight(p).length === 0, "what is selected");
});

test("an arrow steps over a folded beat, and stops where there is nothing beyond it", async () => {
  const p = await open(
    { content: ["a", "b", "c"].map((id) => paragraph(id, id)) },
    [
      ["First", ["a"]],
      ["Middle", ["b"]],
      ["Last", ["c"]],
    ],
  );
  const { editor } = p.session();
  /** What Slate does for the key, which happy-dom doesn't. */
  const step = async (key: "ArrowLeft" | "ArrowRight") => {
    await p.press(p.query(".prose"), key);
    await act(async () => editor.tf.move({ reverse: key === "ArrowLeft" }));
    return editor.selection?.focus;
  };
  await fold(p, "Middle");
  await caretIn(p, 0, 1);
  expect(await step("ArrowRight")).toEqual({ path: [2, 0], offset: 0 });
  expect(await step("ArrowLeft")).toEqual({ path: [0, 0], offset: 1 });
  expect(outOfSight(p)).toEqual(["b"]);
  await fold(p, "Last");
  await caretIn(p, 0, 1);
  expect(await step("ArrowRight")).toEqual({ path: [0, 0], offset: 1 });
  expect(outOfSight(p)).toEqual(["b", "c"]);
});

test("the browser's Find opens the folded beats, whose text it couldn't see", async () => {
  const p = await open({}, THREE);
  await fold(p, "She crosses");
  await p.press(document.body, "f", { ctrlKey: true });
  expect(outOfSight(p)).toEqual([]);
});

test("Beats folds every text to a card, one opens in place, and Text shows it all", async () => {
  const p = await open(
    { content: [...TEXT, paragraph("p3", "Of no beat.")] },
    THREE,
  );
  await caretIn(p, 0, 2);
  await act(async () => p.services.pageView.show("beats"));
  expect(outOfSight(p)).toEqual(["p1", "p2", "p3"]);
  expect(p.session().editor.selection).toBeNull();
  expect(p.card("It ends").textContent).toContain("2 words");
  await p.click("Show the text of It ends");
  expect(outOfSight(p)).toEqual(["p1", "p3"]);
  // Written there, it is the beat's as anywhere.
  await caretIn(p, 1, 0);
  await act(async () => p.session().editor.tf.insertText("Then "));
  expect(p.text()[1]).toBe("Then Night fell.");
  expect(outOfSight(p)).toEqual(["p1", "p3"]);
  // Text of no beat has no card: a caret in it brings back the whole page.
  await caretIn(p, 2, 0);
  expect(p.services.pageView.get()).toBe("both");
  await act(async () => p.services.pageView.show("text"));
  expect(outOfSight(p)).toEqual([]);
  expect(p.query(".beats")).toBeNull();
  expect(p.query(".sheet style")).toBeNull();
});

// ------------------------------------------------------------------ Moving

test("Ctrl+Z in a header takes back a move, and Ctrl+Shift+Z makes it again", async () => {
  const p = await open({}, [...THREE, ["Dawn"]]);
  const order = () => p.names().join();
  const is = (...names: string[]) =>
    p.until(() => order() === names.join(), names.join());
  // One without text past another: only the order changes.
  await act(async () => p.name("Dawn")?.focus());
  await p.press(p.here(), "ArrowUp", { altKey: true });
  await is("She crosses", "She waits", "Dawn", "It ends");
  await p.until(() => p.here()?.value === "Dawn", "the caret with it");
  await p.press(p.here(), "ArrowUp", { altKey: true });
  await is("She crosses", "Dawn", "She waits", "It ends");
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  await p.until(() => p.here()?.value === "Dawn", "the caret with it again");
  await p.press(p.here(), "z", { ctrlKey: true });
  await is("She crosses", "She waits", "Dawn", "It ends");
  await p.press(p.name("Dawn"), "Z", { ctrlKey: true, shiftKey: true });
  await is("She crosses", "Dawn", "She waits", "It ends");
  // From its grip, one with text; and back by the notice.
  const grip = p.button("Move It ends");
  await p.press(grip, "ArrowUp");
  await is("She crosses", "Dawn", "It ends", "She waits");
  await p.until(() => p.query(".beats-notice") !== null, "the notice");
  await p.click("Undo", p.query(".beats-notice") ?? undefined);
  await is("She crosses", "Dawn", "She waits", "It ends");
});

test("Ctrl+Z in a sentence being changed is the field's own", async () => {
  const p = await open({}, THREE);
  await act(async () => p.name("She waits")?.focus());
  await p.type(p.here(), "She waits longer");
  await p.press(p.here(), "z", { ctrlKey: true });
  expect(p.here()?.value).toBe("She waits longer");
});

/** A scene with beats and two facts, for changes and their Ctrl+Z. */
async function openScene(
  plan: Plan = THREE,
  more: readonly StoryCommand[] = [],
) {
  const storage = createMemoryStorage();
  (
    await addSceneWithDocument(storage, {
      id: DOC,
      title: "The Mill",
      content: TEXT,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  for (const [id, text] of [
    ["salt", "The salt is stolen."],
    ["mill", "The mill is empty."],
  ] as const)
    (
      await executeStoryCommand(storage, {
        type: "addFact",
        id,
        text,
        about: [],
      })
    )._unsafeUnwrap();
  for (const command of more)
    (await executeStoryCommand(storage, command))._unsafeUnwrap();
  const p = await open({ storage }, plan);
  return {
    ...p,
    /** The beats and what each paragraph is on, on the page or as stored. */
    plan: () => {
      const { beats, anchors, liveBlocks } = p.controller.state.get();
      return JSON.stringify([
        beats.map(({ updatedAt: _, createdAt: __, ...beat }) =>
          Object.fromEntries(
            Object.entries(beat)
              .filter(([, v]) => v !== "" && !(Array.isArray(v) && !v.length))
              .sort(([a], [b]) => (a < b ? -1 : 1)),
          ),
        ),
        liveBlocks.map(({ id }) => anchors[id] ?? null),
      ]);
    },
    /** What an editor that opens the scene now would show. */
    reopened: async () => {
      await act(async () => p.controller.flush());
      const again = await open({ storage });
      const story = (await loadStory(storage))._unsafeUnwrap();
      const shown = {
        names: again.names(),
        text: again.text(),
        owners: again.owners(),
        story: story.scenes[0]?.beats?.map(
          (id) => story.beats.find((beat) => beat.id === id)?.name,
        ),
      };
      pages.splice(pages.indexOf(again), 1);
      await again.close();
      return shown;
    },
    write: (block: number, text: string) =>
      act(async () => {
        const { editor } = p.session();
        editor.tf.select(editor.api.end([block]));
        for (const letter of text) editor.tf.insertText(letter);
      }),
    link: async (beat: string, fact: string) => {
      await act(async () => p.name(beat)?.focus());
      await p.click("Link a record", p.card(beat));
      await p.type(p.query(".beat-picker input"), fact);
      await p.press(p.query(".beat-picker input"), "Enter");
      await p.until(() => p.query(".beat-picker") === null, "the link");
    },
    menu: (beat: string, item: string) =>
      pickMenu(p.view, `Actions for ${beat}`, item),
  };
}
type Scene = Awaited<ReturnType<typeof openScene>>;

/** Every change to a beat a writer makes in the editor that types nothing in
 * the text. `prepare` is done before the typing. */
const CHANGES: Readonly<
  Record<
    string,
    {
      readonly prepare?: (p: Scene) => Promise<unknown>;
      readonly change: (p: Scene) => Promise<unknown>;
    }
  >
> = {
  "removing one without text": {
    change: (p) => p.menu("She waits", "Remove"),
  },
  "removing one and keeping its text": {
    change: (p) => p.menu("She crosses", "Remove the beat, keep its text"),
  },
  "adding one": {
    change: async (p) => {
      await p.click("+ Add a beat");
      await p.until(() => p.here() !== null, "the new line");
      await p.type(p.here(), "Dawn");
      await act(async () => p.here()?.blur());
    },
  },
  "rewording one": {
    change: async (p) => {
      await act(async () => p.name("She waits")?.focus());
      await p.type(p.here(), "She waits an hour");
      await act(async () => p.here()?.blur());
    },
  },
  "what it keeps hidden": {
    change: async (p) => {
      await act(async () => p.name("She waits")?.focus());
      const field = p.query<HTMLTextAreaElement>(
        ".beat-field textarea",
        p.card("She waits"),
      );
      await act(async () => field?.focus());
      await p.type(field, "Who for");
      await act(async () => field?.blur());
    },
  },
  "adding a link": { change: (p) => p.link("She waits", "salt") },
  "removing a link": {
    prepare: (p) => p.link("She waits", "salt"),
    change: async (p) => {
      await act(async () => p.name("She waits")?.focus());
      await p.click("Unlink The salt is stolen.");
    },
  },
  "marking a flashback": {
    change: (p) => p.menu("She waits", "Mark as a flashback"),
  },
  "moving one without text": {
    prepare: (p) =>
      act(async () => {
        await p.controller.createBeat({ name: "Dawn" });
      }),
    change: (p) => p.menu("She waits", "Move up"),
  },
  "moving one with text": {
    change: (p) => p.menu("She crosses", "Move down"),
  },
  "saying that the text is fine": {
    prepare: (p) =>
      act(async () => {
        await p.controller.updateBeat(p.beat("It ends").id, {
          outdated: true,
        });
      }),
    change: (p) => p.click("It’s fine"),
  },
};

for (const [what, { prepare, change }] of Object.entries(CHANGES))
  test(`Ctrl+Z takes back ${what}, and not the typing before it`, async () => {
    const p = await openScene();
    await prepare?.(p);
    const before = p.plan();
    const text = p.text();
    await p.write(1, " Mine.");
    const typed = p.text();
    expect(typed).toEqual([text[0] ?? "", `${text[1]} Mine.`]);
    await change(p);
    await p.until(() => p.plan() !== before, "the change");
    await p.idle();
    const after = p.plan();
    const moved = p.text();

    const at = () => document.activeElement as HTMLElement;
    const undo = () => p.press(at(), "z", { ctrlKey: true });
    const redo = () => p.press(at(), "Z", { ctrlKey: true, shiftKey: true });
    await undo();
    expect([p.plan(), p.text()]).toEqual([before, typed]);
    await redo();
    expect([p.plan(), p.text()]).toEqual([after, moved]);
    await undo();
    const kept = await p.reopened();
    expect(kept.text).toEqual(typed);
    expect(kept.names).toEqual(p.names());
    expect(kept.story).toEqual(p.names() as string[]);
    await redo();
    const again = await p.reopened();
    expect(again.text).toEqual(moved);
    expect(again.names).toEqual(p.names());
    expect(again.owners).toEqual(p.owners());
    expect(again.story).toEqual(p.names() as string[]);
    await undo();
    await undo();
    expect(p.text()).toEqual(text);
  });

const undoOn = (p: Pick<WritingPage, "press">) =>
  p.press(document.activeElement as HTMLElement, "z", { ctrlKey: true });
const redoOn = (p: Pick<WritingPage, "press">) =>
  p.press(document.activeElement as HTMLElement, "y", { ctrlKey: true });

test("text typed under a new beat keeps it when both are undone, saved and made again", async () => {
  const p = await openScene([["She crosses", ["p1"]]]);
  await p.click("+ Add a beat");
  await p.until(() => p.here() !== null, "the new line");
  await p.type(p.here(), "Dawn");
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "the next line");
  await p.press(p.here(), "Escape");
  await act(async () => p.query("[data-ghost]")?.click());
  await p.until(() => p.text().length === 3, "a line for it");
  await act(async () => p.session().editor.tf.insertText("The sun rose."));
  const [text, owners] = [p.text(), p.owners()];
  expect(owners).toContain("Dawn");
  for (let i = 0; i < 6 && p.names().length > 1; i++)
    await act(async () => p.session().editor.tf.undo());
  expect(p.names()).toEqual(["She crosses"]);
  expect(p.text()).toEqual(["Mara crossed the flats.", "Night fell."]);
  await act(async () => p.controller.flush());
  for (let i = 0; i < 6; i++)
    await act(async () => p.session().editor.tf.redo());
  expect([p.text(), p.owners()]).toEqual([text, owners]);
  const kept = await p.reopened();
  expect([kept.text, kept.owners]).toEqual([text, owners]);
});

test("Ctrl+Z in the empty line after a new beat takes back that beat", async () => {
  const p = await openScene();
  await p.write(1, " Mine.");
  await p.click("+ Add a beat");
  await p.until(() => p.here() !== null, "the new line");
  await p.type(p.here(), "Dawn");
  await p.press(p.here(), "Enter");
  await p.until(() => p.here()?.value === "", "the next line");
  await undoOn(p);
  expect(p.names()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.text()[1]).toBe("Night fell. Mine.");
  await redoOn(p);
  expect(p.names()).toContain("Dawn");
});

test("Keep of several suggested beats is one step", async () => {
  const p = await openScene([]);
  p.replies.push(answer("1: She crosses.\n2: It ends."));
  await p.click("Suggest beats");
  await p.until(() => p.query(".beat-suggested") !== null, "the suggestions");
  await p.write(1, " Mine.");
  await p.click("Keep");
  await p.until(() => p.names().length === 2, "the beats");
  await undoOn(p);
  expect(p.controller.state.get().beats).toEqual([]);
  expect(p.text()[1]).toBe("Night fell. Mine.");
  await redoOn(p);
  expect(p.owners()).toEqual(["She crosses.", "It ends."]);
});

test("Ctrl+Z takes back the text changed to match, then the new wording of its beat", async () => {
  const p = await openScene();
  p.replies.push(answer("Dawn came."));
  await act(async () => p.name("It ends")?.focus());
  await p.type(p.here(), "It ends at dawn");
  await act(async () => p.here()?.blur());
  await p.until(() => p.text()[1] === "Dawn came.", "the change");
  await p.idle();
  await undoOn(p);
  expect(p.text()[1]).toBe("Night fell.");
  expect(p.names()).toContain("It ends at dawn");
  await undoOn(p);
  expect(p.names()).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.text()[1]).toBe("Night fell.");
  await redoOn(p);
  await redoOn(p);
  expect(p.names()).toContain("It ends at dawn");
  expect(p.text()[1]).toBe("Dawn came.");
});

test("a link taken back to a record that is gone meanwhile still saves", async () => {
  const p = await openScene();
  await p.link("She waits", "salt");
  await act(async () => p.name("She waits")?.focus());
  await p.click("Unlink The salt is stolen.");
  await p.until(() => p.query(".beat-link") === null, "it to go");
  await act(async () => {
    (
      await executeStoryCommand(p.storage, { type: "removeFact", id: "salt" })
    )._unsafeUnwrap();
  });
  await undoOn(p);
  const kept = await p.reopened();
  expect(kept.names).toEqual(["She crosses", "She waits", "It ends"]);
  expect(p.session().status.get().kind).toBe("saved");
});

test("History shows a sentence that was undone after a beat change and made again", async () => {
  const p = await openScene();
  const history = async () => {
    await act(async () => p.controller.flush());
    const { rows } = (await loadRows(p.storage, DOC, true))._unsafeUnwrap();
    return Promise.all(
      rows.map(async (row) => ({
        title: row.title,
        marked: (await loadMoment(p.storage, DOC, row, true))
          ._unsafeUnwrap()
          .blocks.filter(({ mark }) => mark !== "same")
          .map(({ text }) => text),
      })),
    );
  };
  await p.write(1, " A sentence of mine.");
  await p.menu("She waits", "Remove");
  await p.until(() => p.names().length === 2, "it to go");
  await act(async () => p.controller.flush());
  await undoOn(p);
  await undoOn(p);
  expect(p.text()[1]).toBe("Night fell.");
  await act(async () => p.controller.flush());
  await redoOn(p);
  await redoOn(p);
  expect(p.names()).toEqual(["She crosses", "It ends"]);
  expect(await history()).toContainEqual({
    title: "Typing",
    marked: ["Night fell. A sentence of mine."],
  });
});

test("only the beat in use looks it, with the caret left in another's text", async () => {
  const p = await openScene();
  await p.write(0, "!");
  const near = () =>
    [...p.view.querySelectorAll<HTMLElement>("[data-near], [data-on]")].map(
      (beat) => beat.getAttribute("aria-label"),
    );
  await p.until(() => near().length === 1, "the caret's beat");
  expect(near()).toEqual(["She crosses"]);
  await act(async () => p.name("It ends")?.focus());
  expect(near()).toEqual(["It ends"]);
});

test("a press that is cancelled closes and saves the header it left", async () => {
  const p = await openScene();
  await act(async () => p.name("She waits")?.focus());
  await p.type(p.here(), "She waits an hour");
  const other = p.name("It ends");
  await act(async () => {
    other?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    other?.focus();
  });
  expect(p.card("She waits an hour").dataset.on).toBeDefined();
  await act(async () => {
    other?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
  });
  await p.until(
    () => p.controller.state.get().beats[1]?.name === "She waits an hour",
    "the save",
  );
  expect(p.card("She waits an hour").dataset.on).toBeUndefined();
});

// ------------------------------------------------------------------ Links

test("a beat's links show and change on the beat alone, and unlinking can be undone", async () => {
  const storage = createMemoryStorage();
  (
    await addSceneWithDocument(storage, {
      id: DOC,
      title: "The Mill",
      content: TEXT,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  for (const [id, text] of [
    ["salt", "The salt is stolen."],
    ["mill", "The mill is empty."],
  ] as const)
    (
      await executeStoryCommand(storage, {
        type: "addFact",
        id,
        text,
        about: [],
      })
    )._unsafeUnwrap();
  const p = await open({ storage }, THREE);
  // One with none has nothing to say about it.
  expect(p.query(".beat-links")).toBeNull();
  await act(async () => p.name("She crosses")?.focus());
  await p.click("Link a record", p.card("She crosses"));
  await p.type(p.query(".beat-picker input"), "salt");
  expect(p.query(".beat-picker [role=listbox]")?.textContent).toBe(
    "The salt is stolen.Fact",
  );
  await p.press(p.query(".beat-picker input"), "Enter");
  await p.until(() => p.query(".beat-link") !== null, "the link");
  expect(p.query(".beat-link")?.textContent).toBe(
    "Reveals The salt is stolen.",
  );
  const stored = async () => {
    const story = (await loadStory(storage))._unsafeUnwrap();
    return {
      beat: story.beats.find((b) => b.name === "She crosses")?.reveals,
      scene: story.scenes[0]?.reveals,
    };
  };
  const salt = { kind: "fact", id: "salt" };
  expect(await stored()).toEqual({ beat: [salt], scene: [] } as never);

  // The editor's own save keeps what the command linked.
  const name = p.name("She crosses");
  await act(async () => name?.focus());
  await p.type(name, "She crosses at dusk");
  await act(async () => name?.blur());
  await p.until(
    () =>
      p.controller.state
        .get()
        .beats.some((b) => b.name === "She crosses at dusk"),
    "the new sentence",
  );
  await act(async () => p.controller.flush());
  const renamed = (await loadStory(storage))._unsafeUnwrap();
  expect(
    renamed.beats.find((b) => b.name === "She crosses at dusk")?.reveals,
  ).toEqual([salt] as never);

  await act(async () => p.name("She crosses at dusk")?.focus());
  await p.click("Unlink The salt is stolen.");
  await p.until(() => p.query(".beat-link") === null, "it to go");
  await p.click("Undo", p.query(".beats-notice") ?? undefined);
  await p.until(() => p.query(".beat-link") !== null, "it back");
});

test("the picker lists facts first, and a button for every kind there is", async () => {
  const p = await openScene(THREE, [
    ...Array.from({ length: 12 }, (_, i) => ({
      type: "addActor" as const,
      id: `a${i}`,
      name: `Person ${i}`,
      kind: "person" as const,
      notes: "",
    })),
    {
      type: "addEntity",
      id: "gate",
      name: "The gate",
      kind: "place",
      notes: "",
    },
  ]);
  await act(async () => p.name("She waits")?.focus());
  await p.click("Link a record", p.card("She waits"));
  const listed = () =>
    [...p.view.querySelectorAll(".beat-picker [role=option]")].map(
      (option) => option.textContent,
    );
  await p.until(() => listed().length === 15, "every record");
  expect(listed().slice(0, 2)).toEqual([
    "The mill is empty.Fact",
    "The salt is stolen.Fact",
  ]);
  const kinds = p.query(".beat-picker-kinds");
  expect([...(kinds?.children ?? [])].map((k) => k.textContent)).toEqual([
    "Facts",
    "People and groups",
    "Places and lore",
  ]);
  await p.click("Places and lore", kinds ?? undefined);
  expect(listed()).toEqual(["The gatePlace"]);
  expect(document.activeElement).toBe(p.query(".beat-picker input"));
  await p.click("Places and lore", kinds ?? undefined);
  expect(listed()).toHaveLength(15);
});
