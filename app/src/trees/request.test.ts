/** The request a story tree sends, in its two layouts. */
import { describe, expect, test } from "bun:test";
import type { BackendProfile } from "../llm/types";
import {
  buildIdeasRequest,
  buildTreeRequest,
  DEFAULT_TREE_PROMPT,
  type PathNode,
  readIdeas,
  readTreeRequest,
  storeTreeRequest,
  type TreeRequestInput,
} from "./request";

const CHAT: BackendProfile = {
  name: "stub",
  kind: "generic",
  baseUrl: "https://model.invalid/v1",
  model: "stub",
  sampler: { temperature: 0.7 },
};
const RAW: BackendProfile = {
  ...CHAT,
  layout: "completion",
  sampler: { ...CHAT.sampler, stop: ["THE END"] },
};

const PATH: PathNode[] = [
  { id: "a", direction: "A drowned city.", text: "The bells still ring." },
  { id: "b", direction: "Who rings them?", text: "Nobody living." },
];
const input = (over: Partial<TreeRequestInput> = {}): TreeRequestInput => ({
  profile: CHAT,
  prompt: "Be brief.",
  path: PATH,
  direction: "Ten names for it.",
  ...over,
});
const built = (over: Partial<TreeRequestInput> = {}) =>
  buildTreeRequest(input(over))._unsafeUnwrap();
type Turn = { role: string; content: string };
/** The turns of a chat request, or a raw completion's prompt as one string. */
const messages = (over: Partial<TreeRequestInput> = {}) =>
  built(over).request.body.messages as Turn[];
const promptOf = (over: Partial<TreeRequestInput> = {}) =>
  built({ profile: RAW, ...over }).request.body.prompt as string;

describe("one path in both layouts", () => {
  test("as chat, directions are the author's turns and texts the model's", () => {
    const { request, leftOut, shortened } = built();
    expect(request.endpoint).toBe("chat");
    expect(request.body.stream).toBe(true);
    expect(request.body.messages).toEqual([
      { role: "system", content: "Be brief." },
      { role: "user", content: "A drowned city." },
      { role: "assistant", content: "The bells still ring." },
      { role: "user", content: "Who rings them?" },
      { role: "assistant", content: "Nobody living." },
      { role: "user", content: "Ten names for it." },
    ]);
    expect([leftOut, shortened]).toEqual([[], []]);
  });

  test("as raw completion, it is one headed document ending where the text goes", () => {
    const { request } = built({ profile: RAW });
    expect(request.endpoint).toBe("completion");
    expect(request.body.prompt).toBe(
      [
        "Be brief.",
        "### Direction\nA drowned city.",
        "### Text\nThe bells still ring.",
        "### Direction\nWho rings them?",
        "### Text\nNobody living.",
        "### Direction\nTen names for it.",
        "### Text\n",
      ].join("\n\n"),
    );
    // It stops before it makes up the next direction, and where it was told.
    expect(request.body.stop).toEqual(["THE END", "\n### Direction"]);
  });
});

test("the first request is the prompt and the direction", () => {
  expect(messages({ path: [] })).toEqual([
    { role: "system", content: "Be brief." },
    { role: "user", content: "Ten names for it." },
  ]);
  expect(messages({ path: [], prompt: " " })).toEqual([
    { role: "user", content: "Ten names for it." },
  ]);
});

test("the Writing model's guidance follows the prompt", () => {
  const profile = { ...CHAT, guidance: "British spelling." };
  expect(messages({ profile })[0]?.content).toBe(
    "Be brief.\n\nBritish spelling.",
  );
  expect(
    promptOf({ profile: { ...RAW, guidance: "British spelling." } }),
  ).toStartWith("Be brief.\n\nBritish spelling.\n\n### Direction");
});

test("text written by hand keeps the turns alternating and starts with the author", () => {
  const path = [
    { id: "a", direction: "", text: "My own opening." },
    { id: "b", direction: "", text: "And more of mine." },
    { id: "c", direction: "Now her.", text: "" },
  ];
  const turns = messages({ path });
  expect(turns.map(({ role }) => role)).toEqual([
    "system",
    "user",
    "assistant",
    "user",
  ]);
  expect(turns[1]?.content).toBe("What I have so far:\n\nMy own opening.");
  expect(turns[3]?.content).toBe("Now her.\n\nTen names for it.");
  expect(promptOf({ path })).toContain(
    "### Text\nMy own opening.\n\n### Text\nAnd more of mine.\n\n### Direction\nNow her.\n\n### Direction\nTen names",
  );
});

test("the default prompt asks for each kind of piece the writer may want", () => {
  for (const kind of ["scene", "place", "Rules", "character", "premises"])
    expect(DEFAULT_TREE_PROMPT).toContain(kind);
});

describe.each([
  ["chat", CHAT],
  ["completion", RAW],
] as const)("a path longer than the model can read, as %s", (_, profile) => {
  const long: PathNode[] = Array.from({ length: 8 }, (_, i) => ({
    id: `n${i}`,
    direction: `Direction ${i}.`,
    text: `Start ${i}. ${"word ".repeat(700)}End ${i}.`,
  }));
  const sent = (request: unknown) => JSON.stringify(request);

  test("keeps the first node and the nearest ones, and names the rest", () => {
    const { request, leftOut, shortened } = built({ profile, path: long });
    expect(leftOut).toEqual(["n1", "n2", "n3", "n4"]);
    expect(shortened).toEqual([]);
    for (const i of [0, 5, 6, 7])
      expect(sent(request.body)).toContain(`End ${i}.`);
    for (const i of [1, 2, 3, 4]) {
      expect(sent(request.body)).not.toContain(`Direction ${i}.`);
      expect(sent(request.body)).not.toContain(`Start ${i}.`);
    }
    // The gap is marked where it is.
    const body = sent(request.body);
    const gap = body.indexOf("left out here");
    expect(gap).toBeGreaterThan(body.indexOf("End 0."));
    expect(gap).toBeLessThan(body.indexOf("Direction 5."));
  });

  test("shortens the two ends when even they don't fit, but no direction", () => {
    const path = [long[0], long[1], long[2]].map((node, i) => ({
      ...(node as PathNode),
      text: `Start ${i}. ${"word ".repeat(4000)}End ${i}.`,
    }));
    const { request, leftOut, shortened } = built({ profile, path });
    const body = sent(request.body);
    expect(leftOut).toEqual(["n1"]);
    expect(shortened).toEqual(["n0", "n2"]);
    expect(body).toContain("Start 0.");
    expect(body).not.toContain("End 0.");
    expect(body).not.toContain("Start 2.");
    expect(body).toContain("End 2.");
    for (const i of [0, 2]) expect(body).toContain(`Direction ${i}.`);
    expect(body.length).toBeLessThan(17_000);
  });

  test("follows the model's context size when it is set", () => {
    const small = { ...profile, contextTokens: 4000 };
    const big = { ...profile, contextTokens: 200_000 };
    expect(built({ profile: big, path: long }).leftOut).toEqual([]);
    expect(
      built({ profile: small, path: long }).leftOut.length,
    ).toBeGreaterThan(4);
  });

  test("refuses a direction that can't fit by itself, and never cuts it", () => {
    const direction = "word ".repeat(4000);
    expect(
      buildTreeRequest(
        input({ profile, path: [], direction }),
      )._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "too_long", limit: 16_000, unit: "characters" });
  });
});

test("a stored request reads back, and one this build doesn't know doesn't", () => {
  const sent = { ...built(), leftOut: ["x"], model: "stub" };
  const stored = JSON.parse(JSON.stringify(storeTreeRequest(sent)));
  expect(readTreeRequest(stored)).toEqual(sent);
  expect(readTreeRequest({ ...stored, version: 2 })).toBeNull();
  expect(readTreeRequest({ ...stored, request: null })).toBeNull();
  expect(readTreeRequest(null)).toBeNull();
});

describe("ideas for what happens next", () => {
  test("the request holds the path, what is there already and what was passed over", () => {
    const turns = (path: PathNode[], taken: string[], passed: string[]) =>
      buildIdeasRequest({ profile: CHAT, path, taken, passed })._unsafeUnwrap()
        .request.body.messages as Turn[];
    const all = turns(PATH, ["A thief."], ["A storm."]);
    expect(all.map(({ role }) => role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
    ]);
    expect(all.at(-1)?.content).toMatch(
      /could happen next\.\n\nI already have these[^\n]*\n- A thief\.\n\nI passed over these[^\n]*\n- A storm\.$/,
    );
    expect(turns([], [], []).at(-1)?.content).toMatch(
      /^Suggest \d different ideas a story could start from\.$/,
    );
  });

  test("a reply is read however the model set it out", () => {
    const both = ["A thief comes.", "The tide turns."];
    for (const reply of [
      "A thief comes.\nThe tide turns.",
      "- A thief comes.\n\n- **The tide turns.**",
      "Here are two ideas:\n1. A thief comes.\n2) The tide turns.\nWhich do you like?",
      "# Ideas\n(1) A thief comes.\n(2) The tide turns.",
      '```json\n[\n"A thief comes.",\n"The tide turns."\n]\n```',
      "<think>\n- A storm?\n</think>\nA thief comes.\nThe tide turns.\nA thief comes.",
    ])
      expect(readIdeas(reply, true)).toEqual(both);
    expect(readIdeas("<think>\nA storm?\n", true)).toEqual([]);
    expect(readIdeas(" \n", true)).toEqual([]);
  });

  test("a line still arriving is no idea yet", () => {
    expect(readIdeas("A thief comes.\nThe ti", false)).toEqual([
      "A thief comes.",
    ]);
    expect(readIdeas("A thief", false)).toEqual([]);
  });
});
