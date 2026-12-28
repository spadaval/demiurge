/**
 * Scripts over the fixture world: what the tools give them, and that all one
 * did is saved together, or none of it. `script-sandbox.ts`, which keeps them
 * in, is tried in a browser by `bun run check:script`.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredDocument } from "../storage/types";
import { lighthouse } from "../story/fixtures/lighthouse";
import documentsFile from "../story/fixtures/lighthouse.documents.json";
import { executeStoryCommand, loadStory, saveStory } from "../story/store";
import { runCoAuthorTool, toolTurnContent } from "./co-author-tools";
import { type LiveCall, STORED_PROSE } from "./prose-tools";
import type { ScriptHost } from "./script-host";
import { scriptInPlace } from "./script-in-place";

const documents: StoredDocument[] = documentsFile;
let storage: StorageAdapter;
let batches: number;
let shown: LiveCall["session"]["shownProse"];

beforeEach(async () => {
  storage = createMemoryStorage();
  (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
  (
    await storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    )
  )._unsafeUnwrap();
  batches = 0;
  shown = {};
  const { batch } = storage;
  storage.batch = (writes, origin) => {
    batches++;
    return batch(writes, origin);
  };
});

async function run(
  code: string,
  {
    scripts = scriptInPlace,
    message = "Please rewrite the text.",
    ...more
  }: Partial<LiveCall> & { message?: string } = {},
) {
  const logged: unknown[] = [];
  const ran = (
    await runCoAuthorTool({
      storage,
      host: STORED_PROSE,
      session: {
        id: "s",
        runs: [{ message }],
        shownProse: shown,
      } as unknown as LiveCall["session"],
      call: {
        id: "call",
        type: "function",
        function: { name: "run", arguments: JSON.stringify({ code }) },
      },
      now: () => 5,
      log: (each) => {
        logged.push(each);
        return [];
      },
      scripts,
      ...more,
    })
  )._unsafeUnwrap();
  return { ...ran, logged, said: toolTurnContent(ran.result) };
}
const story = async () => (await loadStory(storage))._unsafeUnwrap();

describe("what a script gets", () => {
  test("refs in order, records it can change, prose by paragraph", async () => {
    const { said, result } = await run(`
      const scenes = await search({ kind: "scene" });
      const [arrival] = await read({ refs: ["scene:arrival"] });
      console.log("scenes", scenes.length);
      return { first: scenes[0].ref, list: arrival.list, actors: arrival.record.actors, prose: arrival.prose[1].id };
    `);
    expect(result).toMatchObject({ ok: true, kind: "run", write: null });
    expect(said.split("\n")).toEqual([
      `scenes ${lighthouse.scenes.length}`,
      `{"first":"scene:${lighthouse.scenes[0]?.id}","list":"scenes","actors":["actor:ivo","actor:mara"],"prose":"b_arr1"}`,
    ]);
    expect(batches).toBe(0);
  });

  test("search by words, and check, as the tools have them", async () => {
    const { said } = await run(`
      const found = await search({ text: "lamp", limit: 1 });
      const lines = await check({ refs: ["object:lamp"] });
      return [found.length, found[0].ref, typeof lines[0]].map(String);
    `);
    expect(said).toBe("1\nobject:lamp\nstring");
  });

  test("check weighs an edit for a script, and saves nothing", async () => {
    const { said, result } = await run(`
      const suppose = { events: [{ ref: "event:storm", causes: ["event:tide"] }] };
      const lines = await check({ suppose });
      return lines.filter((line) => line.startsWith("- "));
    `);
    expect(result).toMatchObject({ ok: true, write: null });
    expect(said).toContain('"The storm" happens before "The spring tide"');
    expect(batches).toBe(0);
  });
});

describe("what a script reads and gives back", () => {
  test("what the reader knows by a scene, in the lines read has", async () => {
    for (const at of ["end", "scene:confession"]) {
      const { said } = await run(
        `const lines = await read({ at: "${at}" });
return [String(Array.isArray(lines) && lines.length > 0), ...lines];`,
      );
      const read = (
        await runCoAuthorTool({
          storage,
          host: STORED_PROSE,
          session: { id: "s", runs: [] } as unknown as LiveCall["session"],
          call: {
            id: "direct",
            type: "function",
            function: { name: "read", arguments: JSON.stringify({ at }) },
          },
          now: () => 5,
          log: () => [],
        })
      )._unsafeUnwrap();
      expect(said).toBe(`true\n${toolTurnContent(read.result)}`);
    }
    const { said } = await run(
      `return await read({ refs: ["actor:mara"], at: "end" });`,
    );
    expect(said).toContain("Line 1: read: - at: in a script, read the records");
  });

  test("an empty list, which is not the same as nothing", async () => {
    expect((await run("return [];")).said).toBe("[]");
    expect((await run(`console.log("none"); return [];`)).said).toBe(
      "none\n[]",
    );
    expect((await run("")).said).toContain("It returned nothing");
  });

  test("why a text can't be read, beside its record", async () => {
    const arrival = documents.find(({ id }) => id === "doc-arrival");
    if (arrival === undefined) throw new Error("no arrival");
    (
      await storage.documents.save({ ...arrival, content: "broken" })
    )._unsafeUnwrap();
    const { said } = await run(
      `const [{ prose, text }] = await read({ refs: ["scene:arrival"] });
return [String(prose.length), text.split("\\n").at(-1)];`,
    );
    expect(said).toMatch(/^0\nprose: .+/);
  });
});

describe("what a script changes", () => {
  test("a change by a rule to many records is one edit with one report", async () => {
    const { said, result, changes, logged } = await run(`
      for (const { ref } of await search({ kind: "scene" })) {
        const [{ list, record }] = await read({ refs: [ref] });
        if (!record.actors.includes("actor:mara")) continue;
        record.tags.push("with-mara");
        await write({ [list]: [record] });
      }
      await write({ actors: [{ ref: "actor:new", name: "Nell", kind: "person" }] });
      await write({ actors: [{ ref: "actor:new", notes: "A cooper." }] });
    `);
    const { scenes, actors } = await story();
    const withMara = scenes.filter((s) => s.actors.includes("mara"));
    expect(withMara.length).toBeGreaterThan(1);
    expect(withMara.every((s) => s.tags?.includes("with-mara"))).toBe(true);
    expect(actors.find(({ id }) => id === "new")?.notes).toBe("A cooper.");
    expect(batches).toBe(1);
    expect(logged).toHaveLength(1);
    expect(result).toMatchObject({
      kind: "run",
      write: {
        created: ["actor:new"],
        changed: withMara.map(({ id }) => `scene:${id}`),
      },
      prose: [],
    });
    expect(changes.length).toBe(withMara.length + 1);
    expect(said).toContain("Saved, as one edit:\nCreated actor:new.\nChanged");
  });

  test("a new scene and its text, and a word put right in another", async () => {
    const { said, prose, result } = await run(`
      await write({ scenes: [{ ref: "scene:dawn", title: "Dawn", after: "scene:arrival" }] });
      await editProse({ ref: "scene:dawn", request: "rewrite the text", insert: [{ after: null, text: "It was light.\\nNobody spoke." }] });
      const [{ prose }] = await read({ refs: ["scene:arrival"] });
      await editProse({ ref: "scene:arrival", request: "rewrite the text", replace: [{ block: prose[0].id, text: "Ivo came at noon." }] });
    `);
    expect(batches).toBe(1);
    const { scenes } = await story();
    const dawn = scenes.find(({ id }) => id === "dawn");
    const texts = async (id: string) =>
      JSON.stringify(
        (await storage.documents.load(id))._unsafeUnwrap().content,
      );
    expect(await texts(dawn?.documentId ?? "")).toContain("Nobody spoke.");
    expect(await texts("doc-arrival")).toContain("Ivo came at noon.");
    expect(said).toContain("Wrote in the text of scene:dawn:");
    expect(result).toMatchObject({
      prose: [{ of: "scene:dawn" }, { of: "scene:arrival" }],
    });
    // Only what the answer shows counts as read: the rest was the script's.
    const arrival = prose?.find((p) => p.documentId === "doc-arrival")?.shown;
    expect(arrival?.[0]?.[1]).toBeString();
    expect(arrival?.[1]?.[1]).toBeNull();
  });

  test("the first texts of new articles, and one it goes on with", async () => {
    const { said, prose } = await run(`
      for (const name of ["Nell", "Osk"])
        await write({ actors: [{ ref: "actor:" + name.toLowerCase(), name, kind: "person", body: name + " waits." }] });
      const [{ prose }] = await read({ refs: ["actor:osk"] });
      await editProse({ ref: "actor:osk", request: "rewrite the text", replace: [{ block: prose[0].id, text: "Osk left." }] });
    `);
    expect(batches).toBe(1);
    expect(said).toContain("Created actor:nell, actor:osk.");
    const { actors } = await story();
    const textOf = async (id: string) =>
      JSON.stringify(
        (
          await storage.documents.load(
            actors.find((actor) => actor.id === id)?.documentId ?? "",
          )
        )._unsafeUnwrap().content,
      );
    expect(await textOf("nell")).toContain("Nell waits.");
    expect(await textOf("osk")).toContain("Osk left.");
    // The model never saw Nell's paragraphs, so it has to read them first.
    expect(prose?.map(({ documentId }) => documentId)).toEqual([
      "doc:article:actor:osk",
    ]);
  });

  test("what comes and goes again isn't news, and a text's first words are", async () => {
    const { result, said } = await run(`
      await write({ facts: [{ ref: "fact:brief", text: "Brief." }] });
      await remove({ refs: ["fact:brief"] });
      await write({ actors: [{ ref: "actor:mara", notes: "First." }] });
      await write({ actors: [{ ref: "actor:mara", notes: "Second." }] });
    `);
    expect(result).toMatchObject({
      write: { created: [], removed: [], changed: ["actor:mara"] },
    });
    expect(said).toContain(
      `which said: "${lighthouse.actors.find(({ id }) => id === "mara")?.notes}"`,
    );
    expect(said).not.toContain("First.");
  });
});

describe("a script that fails", () => {
  const nothingSaved = async () => {
    expect(batches).toBe(0);
    expect(await story()).toEqual(lighthouse);
  };

  test("saves nothing it did before, and says where and why", async () => {
    const { result, said } = await run(
      `await write({ facts: [{ ref: "fact:one", text: "One." }] });
console.log("got here");
await write({ scenes: [{ ref: "scene:arrival", viewpoint: "actor:nobody" }] });`,
    );
    expect(result.ok).toBe(false);
    expect(said).toStartWith(
      "The script failed, so nothing was saved. Line 3: write: - scenes[0].viewpoint: actor:nobody does not exist.",
    );
    expect(said).toContain("It had printed:\ngot here");
    await nothingSaved();
  });

  test("can go on past a mistake it catches", async () => {
    const { said } = await run(`
      try { await read({ refs: ["actor:nobody"] }); } catch (error) { return error.message; }
    `);
    expect(said).toBe(
      "read: - refs[0]: actor:nobody does not exist. Find it with search.",
    );
  });

  test("that isn't JavaScript, or throws, is told so", async () => {
    expect((await run("const = 1")).said).toContain("SyntaxError");
    expect((await run("\nnope()")).said).toContain("Line 2: ReferenceError");
    await nothingSaved();
  });

  test("a call it didn't wait for is still part of it", async () => {
    await run(`write({ facts: [{ ref: "fact:late", text: "Late." }] });`);
    expect((await story()).facts.some(({ id }) => id === "late")).toBe(true);
    expect(batches).toBe(1);
  });

  test("prose nobody asked for is refused in a script too", async () => {
    const { said } = await run(
      `await read({ refs: ["scene:arrival"] });
await editProse({ ref: "scene:arrival", request: "change it", delete: ["b_arr1"] });`,
      { message: "What do you think of the arrival?" },
    );
    expect(said).toContain("Line 2: editProse: request must be words copied");
    await nothingSaved();
  });

  test("tells of each call it makes, as it makes it", async () => {
    const began: string[] = [];
    await run(
      `await read({ refs: ["actor:mara"] });
await write({ facts: [{ ref: "fact:one", text: "One." }] });`,
      {
        doing: ({ function: made }) =>
          began.push(`${made.name} ${made.arguments}`),
      },
    );
    expect(began).toEqual([
      'read {"refs":["actor:mara"]}',
      'write {"facts":[{"ref":"fact:one","text":"One."}]}',
    ]);
  });

  test("stopped by the writer", async () => {
    const stop = new AbortController();
    const { result } = await run(
      `await write({ facts: [{ ref: "fact:one", text: "One." }] });
await new Promise(() => {});`,
      {
        signal: stop.signal,
        scripts: {
          run: (script) => {
            setTimeout(() => stop.abort(), 20);
            return scriptInPlace.run(script);
          },
        },
      },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "cancelled" } });
    await nothingSaved();
  });
});

describe("a world that changes meanwhile", () => {
  /** Lets the writer in after the script has run, `times` times. */
  const meddled = (times: number, meddle: (n: number) => Promise<unknown>) => {
    let ran = 0;
    const scripts: ScriptHost = {
      async run(script) {
        const end = await scriptInPlace.run(script);
        if (ran++ < times) await meddle(ran);
        return end;
      },
    };
    return { scripts, ran: () => ran };
  };
  const rename = async (n: number) =>
    await executeStoryCommand(storage, {
      type: "updateActor",
      id: "ivo",
      name: `Ivo ${n}`,
    });
  const LIST = `
    const names = [];
    for (const { ref } of await search({ kind: "actor" })) names.push((await read({ refs: [ref] }))[0].record.name);
    await write({ facts: [{ ref: "fact:names", text: names.join(", ") }] });`;

  test("keeps the writer's change, and runs again on it", async () => {
    const { scripts, ran } = meddled(1, rename);
    const { result } = await run(LIST, { scripts });
    expect(result.ok).toBe(true);
    expect(ran()).toBe(2);
    const names = (await story()).facts.find(({ id }) => id === "names")?.text;
    expect(names).toContain("Ivo 1");
  });

  test("text it wrote in counts too", async () => {
    const { scripts, ran } = meddled(1, async () => {
      const document = (
        await storage.documents.load("doc-arrival")
      )._unsafeUnwrap();
      const content = [
        ...(document.content as object[]),
        { type: "p", id: "mine", children: [{ text: "The writer's." }] },
      ] as StoredDocument["content"];
      await storage.documents.save({ ...document, content });
    });
    await run(
      `const [{ prose }] = await read({ refs: ["scene:arrival"] });
await editProse({ ref: "scene:arrival", request: "rewrite the text", replace: [{ block: prose[0].id, text: "New." }] });`,
      { scripts },
    );
    expect(ran()).toBe(2);
    const text = JSON.stringify(
      (await storage.documents.load("doc-arrival"))._unsafeUnwrap().content,
    );
    expect(text).toContain("The writer's.");
    expect(text).toContain("New.");
  });

  test("gives up after three runs, and says so", async () => {
    const { scripts, ran } = meddled(9, rename);
    const { result, said } = await run(LIST, { scripts });
    expect(result.ok).toBe(false);
    expect(said).toContain("kept changing the world");
    expect(ran()).toBe(3);
    expect((await story()).facts.some(({ id }) => id === "names")).toBe(false);
  });
});
