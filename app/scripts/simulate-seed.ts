/**
 * The lighthouse world for Simulate, and a model that answers for its
 * characters and the Director without leaving the page. Its first scene has a
 * place in story time, and its last has none.
 */

import { lighthouse } from "../src/story/fixtures/lighthouse";
import documents from "../src/story/fixtures/lighthouse.documents.json";
import { seedStory } from "./timeline-seed";

const PROFILE = {
  name: "Stub",
  kind: "generic",
  baseUrl: "https://stub.invalid/v1",
  model: "stub",
  sampler: {},
};

/** Uses the stub model, from the next load of the page on. */
export const USE_STUB = `localStorage.setItem("worldcrafter:" + new URLSearchParams(location.search).get("world") + ":backend-profile", ${JSON.stringify(JSON.stringify(PROFILE))});`;

export const SIMULATE_WORLD = `(async () => {
  await ${seedStory(lighthouse)};
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("worldcrafter-" + new URLSearchParams(location.search).get("world"));
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = db.transaction("documents", "readwrite");
  for (const record of ${JSON.stringify(documents)}) tx.objectStore("documents").put(record);
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  ${USE_STUB}
  return true;
})()`;

const MOVES = {
  Mara: {
    intent: "Get the log book back before Ivo reads the last page.",
    action:
      "She sets the lamp down between them, so that he has to look at her and not at the shelf, and holds out her hand for the book as if it were a thing he had borrowed.",
    spokenOrInternal: "“You’ll want to dry that before you open it.”",
    reasoning:
      "She knows what the page says and what it would cost her to have it read aloud. She has kept the lamp lit on less oil than anyone believes, and a man who learns that will ask what else she has rationed.",
    wouldChangeMindIf: "He told her that he was on the wreck.",
  },
  Ivo: {
    intent: "Find out whether she saw the ship.",
    action: "He keeps the book under his coat and asks for the date instead.",
    spokenOrInternal: "She hasn’t asked who I am. Why hasn’t she asked?",
    reasoning:
      "He came for one answer, and she has offered him three things that aren’t it.",
    wouldChangeMindIf: "She said his brother’s name first.",
  },
};

export const FIRST_BEATS = [
  "Mara holds out her hand for the book",
  "Ivo asks for the date instead",
  "The lamp goes out between them",
];
export const NEXT_BEATS = [
  "Ivo reads the page aloud",
  "Mara lets the lamp burn down",
];
export const UPSTREAM = "Ivo’s brother kept the light before Mara";

const beat = (name: string, more: object = {}) => ({
  name,
  summary: "It is said plainly, and neither of them moves.",
  purpose: "Turns the talk from the weather to the wreck.",
  ...more,
});

const direction = (beats: readonly object[], retconSuggestions: object[]) => ({
  summary:
    "Mara asks for the book. Ivo asks for the date, which tells her that he has read it already, and the lamp goes out before either of them has said what both now know.",
  beats,
  retconSuggestions,
});

const CHANGES = [
  {
    change: UPSTREAM,
    why: "He would know at once that the log is missing a page, and she would have a reason to fear his knowing.",
    edit: {
      facts: [
        {
          ref: "fact:brother",
          text: "Ivo’s brother kept the light before Mara.",
          about: ["actor:ivo", "actor:mara"],
        },
      ],
      scenes: [{ ref: "scene:storm-night", reveals: ["fact:brother"] }],
    },
  },
  {
    change: "Let the harbour master owe Ivo a favour",
    why: "Then somebody could have told him about the oil.",
    edit: { scenes: [{ ref: "scene:nowhere", reveals: ["fact:favour"] }] },
  },
];

interface Answers {
  /** Characters whose calls the server refuses. */
  readonly refused?: readonly string[];
  /** Characters who never answer. Their call ends a moment after Stop. */
  readonly waiting?: readonly string[];
  /** Give the Director a link to a record there isn't. */
  readonly wrong?: true;
  readonly upstream?: true;
}

/** The model, in the page. What it is sent is in `simulated`. */
export const stubModel = ({
  refused = [],
  waiting = [],
  wrong,
  upstream,
}: Answers = {}) => `{
  const moves = ${JSON.stringify(MOVES)};
  const directions = ${JSON.stringify([
    direction(
      FIRST_BEATS.map((name, i) =>
        beat(
          name,
          wrong && i === 1 ? { reveals: ["fact:the-second-log"] } : {},
        ),
      ),
      upstream ? CHANGES : [],
    ),
    direction(
      NEXT_BEATS.map((name) => beat(name)),
      upstream ? CHANGES : [],
    ),
  ])};
  const real = window.realFetch ??= window.fetch;
  window.simulated = [];
  let directed = 0;
  window.fetch = async (url, init) => {
    if (!String(url).startsWith("https://stub.invalid/")) return real(url, init);
    const [system, user] = JSON.parse(init.body).messages.map((m) => m.content);
    const who = system.startsWith("You play one character") ? Object.keys(moves).find((name) => user.startsWith("You are " + name)) : null;
    window.simulated.push({ who, body: init.body });
    if (${JSON.stringify(refused)}.includes(who)) return Response.json({ error: { message: "The model is overloaded." } }, { status: 400 });
    if (${JSON.stringify(waiting)}.includes(who)) return new Promise((_, reject) => init.signal.addEventListener("abort", () => setTimeout(() => reject(new DOMException("Stopped", "AbortError")), 25)));
    await new Promise((resolve) => setTimeout(resolve, 60));
    const said = who === null ? directions[Math.min(directed++, 1)] : moves[who];
    return Response.json({ choices: [{ message: { content: JSON.stringify(said) }, finish_reason: "stop" }] });
  };
}`;
