/**
 * The Ninefold: a synthetic demo world for looking at the workspace without
 * a real one (open the app with `?demo`). It lives in memory and nothing is
 * saved. Seeding goes through the same steps a real world takes: the story
 * bible (`ninefold-story.ts`) holds the scenes in telling order and the
 * World Wiki's records, `prepareWiki` gives it the starter folders, and each
 * article's prose is written with `addArticleDocument`, as the Article sheet
 * does. Nothing is written to the legacy outline, timeline or world entries,
 * so the rail, Wiki tree, stamp, chronology and the bible's apparatus are
 * computed exactly as for a real world. Layers with no data source yet
 * (speakers, time expressions, subtext, entry suggestions) come from the
 * fixtures below. Only `main.tsx` imports this, and only when the flag is set.
 */

import type { ResultAsync } from "neverthrow";
import { runOrigin } from "~/agent/runner";
import { REQUEST_BUDGET } from "~/app/generation";
import type { LayerSource } from "~/app/layers";
import { createLayerSource } from "~/app/layers";
import {
  PASSAGES_SCHEMA_VERSION,
  serializeBeatsRecord,
} from "~/app/passages-model";
import { buildContext, NO_SELECTION } from "~/context/builder";
import { gatherBibleContext, gatherWorldContext } from "~/context/gather";
import { createRequestStore } from "~/context/requests";
import { labelOf } from "~/generate/profile";
import {
  PROVENANCE_VERSION,
  provenanceRecord,
  samplerOf,
} from "~/generate/provenance";
import type { LayerMark, SceneLayers } from "~/layers/model";
import { LAYERS } from "~/layers/model";
import type { Fetch } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import {
  addArticleDocument,
  executeStoryCommand,
  saveStory,
} from "~/story/store";
import type { Ref } from "~/story/story";
import { prepareWiki, starterFolderId } from "~/story/wiki";
import {
  type ModelAuthor,
  messageRecordId,
  saveTalk,
  TALK_RECORD_VERSION,
  type TalkAuthor,
  type TalkMessage,
  type Topic,
} from "~/talk/records";
import { createTimelineStore } from "~/time/store";
import { type KeyValueStore, worldTab } from "~/workspace/tabs";
import { createWorldStore, directRenameDocument } from "~/world/store";
import { DEMO_PROFILE, demoFetch } from "./model";
import { ninefoldStory } from "./ninefold-story";

export const DEMO_WORLD_NAME = "The Ninefold";
export const DEMO_SCENE = "scene-4-2";

const SEALED_DOOR_ARDELIA =
  "“It knows what I did,” Ardelia said. The door remembered the hand that had sealed it, and that hand had been hers, in the winter Aldric took the crown. [[ does Kesh already know? ]]";
const SEALED_DOOR_TIDE =
  "Somewhere below them, the tide turned. She felt it in the iron before she heard it, a long and patient pull, like a breath drawn by something that had been waiting.";

const p = (id: string, text: string): JsonValue => ({
  type: "p",
  id,
  children: [{ text }],
});

/** The plan of 4.2, with the paragraphs written for each beat. */
const SEALED_DOOR_BEATS: readonly {
  readonly name: string;
  readonly holdsBack?: string;
  readonly blocks: readonly string[];
}[] = [
  { name: "Ardelia touches the sealed door.", blocks: ["p-lamps"] },
  {
    name: "The door knows her, and Kesh says so.",
    holdsBack: "that she was the one who sealed it",
    blocks: ["p-kesh", "p-ardelia"],
  },
  { name: "Below them, the tide turns.", blocks: ["seg-tide"] },
  { name: "Kesh lifts the lamp to see her hand.", blocks: ["p-lifted"] },
  { name: "She lies to him about what it means.", blocks: [] },
  { name: "From inside, something knocks.", blocks: [] },
];

const beat = (id: string) => ({ sceneId: DEMO_SCENE, id });
const SEALED_DOOR_LINKS: readonly StoryCommand[] = [
  { type: "setBeatEvents", ...beat("beat-2"), depicts: ["door-visit"] },
  {
    type: "setBeatLinks",
    ...beat("beat-2"),
    how: "reveals",
    refs: [{ kind: "event", id: "sealing" }],
  },
  {
    type: "setBeatLinks",
    ...beat("beat-2"),
    how: "withholds",
    refs: [{ kind: "fact", id: "ardelia-sister" }],
  },
  { type: "setBeatPressures", ...beat("beat-2"), pressures: ["be-forgiven"] },
  { type: "setBeatEvents", ...beat("beat-3"), depicts: ["tide-turns"] },
];

interface SceneSeed {
  readonly id: string;
  readonly title: string;
  readonly content: JsonValue[];
}

/** The scenes' prose, by chapter; their time is the bible's. */
const SCENES: readonly SceneSeed[][] = [
  [
    {
      id: "scene-1-1",
      title: "The Drowned Archive",
      content: [
        p(
          "a1",
          "The archive had been underwater for a hundred years, and it still kept its catalogue. Ardelia read the drawer labels by lamplight through a fathom of green water.",
        ),
      ],
    },
  ],
  [
    {
      id: "scene-2-1",
      title: "Ardelia",
      content: [
        p(
          "b1",
          "Nobody in the harbour quarter remembered a time before Ardelia Vane. She kept the tide tables, and the tide, people said, kept her.",
        ),
      ],
    },
  ],
  [
    {
      id: "scene-3-1",
      title: "What the Tide Kept",
      content: [
        p(
          "c1",
          "At the lowest tide in forty years the sea gave back a bell, a boot, and a door key nobody would admit to owning.",
        ),
      ],
    },
    {
      id: "scene-3-2",
      title: "The Winter Seal",
      content: [
        p(
          "d1",
          "The iron was still warm from the forge when she laid her hand on it. Behind her, the city was crowning a king.",
        ),
      ],
    },
  ],
  [
    {
      id: "scene-4-1",
      title: "Night Market",
      content: [
        p(
          "e1",
          "Kesh sold lamp oil by the thimble and secrets by the hour, and only one of those was licensed.",
        ),
      ],
    },
    {
      id: DEMO_SCENE,
      title: "The Sealed Door",
      content: [
        p(
          "p-lamps",
          "The lamps along the Salt Gate had burned down to their wicks by the time Ardelia reached the sealed door. She set her palm against the iron, and it was colder than the sea had been.",
        ),
        p(
          "p-kesh",
          "“Three hundred years,” said Kesh, behind her. “And it still knows you.”",
        ),
        p("p-ardelia", SEALED_DOOR_ARDELIA),
        {
          type: "ai_segment",
          id: "seg-tide",
          status: "ready",
          children: [p("p-tide", SEALED_DOOR_TIDE)],
        },
        p("p-lifted", "Kesh lifted the lamp"),
      ],
    },
    {
      id: "scene-4-3",
      title: "Aldric's Answer",
      content: [
        p(
          "f1",
          "The king's answer came on blue paper, which in Aldric's court meant no, and on a Tuesday, which meant not yet.",
        ),
      ],
    },
  ],
  [
    {
      id: "scene-5-1",
      title: "Undertow",
      content: [
        p(
          "g1",
          "Under the harbour, something that had been patient for three centuries stopped being patient.",
        ),
      ],
    },
  ],
];

/**
 * The World Wiki's articles with prose. Ardelia and Aldric are bible actors
 * (`ninefold-story.ts`); the Salt Gate is a place added here, as the rail's
 * + Article would add it. Each document ID is the article's prose.
 */
const ARTICLES: readonly {
  ref: ArticleRef;
  documentId: string;
  title: string;
  content: JsonValue[];
}[] = [
  {
    ref: { kind: "actor", id: "ardelia" },
    documentId: "entry-ardelia",
    title: "Ardelia Vane",
    content: [
      p(
        "h1",
        "Keeper of the tide tables in the harbour quarter. She sealed the Salt Gate in the winter of 902 and has not aged since.",
      ),
    ],
  },
  {
    ref: { kind: "actor", id: "aldric" },
    documentId: "entry-aldric",
    title: "Aldric II",
    content: [p("i1", "King of the Ninefold, crowned in the winter of 903.")],
  },
  {
    ref: { kind: "entity", id: "salt-gate" },
    documentId: "entry-salt-gate",
    title: "The Salt Gate",
    content: [
      p("j1", "The sea gate of the old city, sealed in 902. It does not open."),
    ],
  },
];

/** The demo opens on 4.2, with Ardelia's article in the next tab. */
const ARDELIA_TAB = worldTab(formatRef({ kind: "actor", id: "ardelia" }));

/** The fixture layers of 4.2 The Sealed Door. */
function sealedDoorLayers(): SceneLayers {
  const speech = (
    id: string,
    blockId: string,
    quote: string,
    speaker: string,
  ) =>
    ({
      id,
      anchor: { blockId, quote },
      style: { kind: "speech", speaker },
    }) satisfies LayerMark;
  return {
    speakers: [
      { id: "kesh", name: "Kesh", cue: "Kesh", entryId: null },
      {
        id: "ardelia",
        name: "Ardelia Vane",
        cue: "Ardelia",
        entryId: "entry-ardelia",
      },
    ],
    cues: new Map([
      ["p-kesh", "kesh"],
      ["p-ardelia", "ardelia"],
    ]),
    marks: [
      speech("s1", "p-kesh", "“Three hundred years,”", "kesh"),
      speech("s2", "p-kesh", "“And it still knows you.”", "kesh"),
      speech("s3", "p-ardelia", "“It knows what I did,”", "ardelia"),
      {
        id: "m-a",
        anchor: { blockId: "p-kesh", quote: "Three hundred years" },
        style: { kind: "time" },
        noteId: "n-years",
      },
      {
        id: "m-kesh",
        anchor: { blockId: "p-kesh", quote: "Kesh" },
        style: { kind: "suggestion" },
        noteId: "n-kesh",
      },
      {
        id: "m-b",
        anchor: { blockId: "p-kesh", quote: "And it still knows you." },
        style: { kind: "subtext" },
        noteId: "n-implication",
      },
      {
        id: "m-c",
        anchor: {
          blockId: "p-ardelia",
          quote:
            "The door remembered the hand that had sealed it, and that hand had been hers",
        },
        style: { kind: "subtext" },
        noteId: "n-reveal",
      },
      {
        id: "m-d",
        anchor: {
          blockId: "p-ardelia",
          quote: "in the winter Aldric took the crown",
        },
        style: { kind: "time" },
        noteId: "n-coronation",
      },
      {
        id: "m-e",
        anchor: {
          blockId: "p-tide",
          quote: "like a breath drawn by something that had been waiting",
        },
        style: { kind: "subtext" },
        noteId: "n-undertow",
      },
    ],
    notes: [
      {
        id: "n-years",
        layer: "time",
        heading: "Time",
        authority: "inferred",
        body: [
          { text: "Three hundred years from the seal (winter 902) is " },
          { text: "301", strong: true },
          { text: "." },
        ],
        actions: [
          { id: "keep", label: "Keep as spoken", resolves: "confirm" },
          {
            id: "topic",
            label: "Discuss",
            resolves: "none",
            unavailable: "A sample note can't be discussed.",
          },
        ],
      },
      {
        id: "n-kesh",
        layer: "world",
        heading: "New article",
        authority: "suggested",
        body: [
          { text: "Kesh", strong: true },
          { text: " speaks here but has no article yet." },
        ],
        actions: [
          {
            id: "add",
            label: "Add as a person",
            resolves: "none",
            unavailable: "Adding entries from a note isn't in this build yet.",
          },
          { id: "not", label: "Not an entry", resolves: "dismiss" },
        ],
      },
      {
        id: "n-implication",
        layer: "subtext",
        heading: "Implication",
        authority: "inferred",
        body: [
          { text: "Kesh knows Ardelia sealed the door.", strong: true },
          { text: " Nothing earlier tells him." },
        ],
        actions: [
          { id: "confirm", label: "Confirm", resolves: "confirm" },
          { id: "not", label: "Not implied", resolves: "dismiss" },
        ],
      },
      {
        id: "n-reveal",
        layer: "subtext",
        heading: "Reveal",
        authority: "first in reading order",
        body: [
          { text: "Ardelia sealed the Salt Gate. " },
          { text: "Still withheld:", strong: true },
          { text: " she is Aldric's sister." },
        ],
        actions: [
          { id: "confirm", label: "Confirm", resolves: "confirm" },
          { id: "not", label: "Not a reveal", resolves: "dismiss" },
        ],
      },
      {
        id: "n-coronation",
        layer: "time",
        heading: "Event",
        authority: "linked",
        body: [
          { text: "Coronation of Aldric II · winter 903. " },
          { text: "This places the seal in 902.", strong: true },
        ],
        actions: [],
      },
      {
        id: "n-undertow",
        layer: "subtext",
        heading: "Foreshadows",
        authority: "AI segment",
        body: [
          { text: "The Undertow wakes · " },
          { text: "pays off in 5.1", strong: true },
        ],
        actions: [
          { id: "keep", label: "Keep", resolves: "confirm" },
          { id: "not", label: "Not intended", resolves: "dismiss" },
        ],
      },
    ],
  };
}

export interface DemoWorld {
  readonly storage: StorageAdapter;
  readonly tabStore: KeyValueStore;
  readonly layerSource: LayerSource;
  /** The demo model (`demo/model.ts`), already set up as the world's profile. */
  readonly fetch: Fetch;
}

export function memoryKeyValue(
  initial: Record<string, string> = {},
): KeyValueStore {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/**
 * Seeds the demo world. With `allLayers`, every layer starts on (Subtext
 * opted into 4.2), for looking at the full apparatus; with `stall`, the
 * demo model stops half-way through its answer and waits, and with `refuse`
 * it answers nothing. With `agent`, a co-author
 * wrote a paragraph of 4.2.
 */
export async function seedDemoWorld(
  worldId: string,
  options: {
    allLayers: boolean;
    stall?: boolean;
    refuse?: boolean;
    agent?: boolean;
  },
): Promise<DemoWorld> {
  const storage = createMemoryStorage();
  const now = 1_760_000_000_000;
  const unwrap = async <T, E>(result: ResultAsync<T, E>, what: string) => {
    const settled = await result;
    if (settled.isErr()) {
      throw new Error(
        `Seeding ${what} failed: ${JSON.stringify(settled.error)}`,
      );
    }
    return settled.value;
  };

  for (const [i, scene] of SCENES.flat().entries()) {
    await unwrap(
      storage.documents.save({
        id: scene.id,
        title: scene.title,
        content: scene.content,
        updatedAt: now - i * 60_000,
      }),
      `document ${scene.id}`,
    );
  }

  await unwrap(saveStory(storage, ninefoldStory(), now), "story bible");
  // The starter folders, as every world gets them when it first opens.
  await unwrap(prepareWiki(storage, now), "starter folders");
  // The Salt Gate is added without a folder, so it is filed in Places.
  await unwrap(
    executeStoryCommand(
      storage,
      {
        type: "addEntity",
        id: "salt-gate",
        name: "The Salt Gate",
        kind: "place",
        notes: "",
      },
      now,
    ),
    "the Salt Gate",
  );
  // The bible's actors and objects were there before the folders were, so
  // they are filed by hand, as the Wiki tree's Move would.
  for (const ref of [
    { kind: "actor", id: "ardelia" },
    { kind: "actor", id: "kesh" },
    { kind: "actor", id: "aldric" },
    { kind: "object", id: "sealed-door" },
    { kind: "object", id: "door-key" },
  ] satisfies Ref[]) {
    await unwrap(
      executeStoryCommand(
        storage,
        {
          type: "fileArticle",
          ref,
          folderId: starterFolderId(
            ref.kind === "actor" ? "people" : "objects",
          ),
        },
        now,
      ),
      `filing ${ref.id}`,
    );
  }
  for (const article of ARTICLES) {
    await unwrap(
      addArticleDocument(
        storage,
        article.ref,
        {
          id: article.documentId,
          title: article.title,
          content: article.content,
          updatedAt: now,
        },
        now,
      ),
      `article ${article.documentId}`,
    );
  }

  // Read as generation reads them: the legacy world and timeline stores
  // hold nothing here, as in any world made since the bible took over.
  const world = createWorldStore(storage, {
    renameDocument: directRenameDocument(storage),
  });
  const timeline = createTimelineStore(storage, world);

  // The segment already in 4.2 was made by the demo model, from a request
  // assembled as Generate next would have, so its Request and Regenerate
  // work like any other.
  const context = await unwrap(
    gatherWorldContext(world, timeline, DEMO_SCENE),
    "world context",
  );
  const packet = await unwrap(
    gatherBibleContext(storage, DEMO_SCENE),
    "bible context",
  );
  const scene = SCENES.flat().find((s) => s.id === DEMO_SCENE);
  const before = "p-ardelia";
  const built = buildContext({
    documentId: DEMO_SCENE,
    content: scene?.content ?? [],
    cursor: { blockId: before, offset: SEALED_DOOR_ARDELIA.length },
    entries: context.entries,
    position: context.position,
    pins: [],
    bible: packet === null ? null : { packet, selection: NO_SELECTION },
    instruction: null,
    profile: DEMO_PROFILE,
    layout: "chat",
    stream: true,
    budget: REQUEST_BUDGET,
  });
  if (built.isErr()) {
    throw new Error(
      `Seeding the request failed: ${JSON.stringify(built.error)}`,
    );
  }
  const request = await unwrap(
    createRequestStore(storage, {
      now: () => now,
      newId: () => "demo-request",
    }).save(built.value, before),
    "request",
  );
  await unwrap(
    storage.annotations.save(
      serializeBeatsRecord(
        DEMO_SCENE,
        {
          version: PASSAGES_SCHEMA_VERSION,
          beats: SEALED_DOOR_BEATS.map(({ name, holdsBack = "" }, i) => ({
            id: `beat-${i + 1}`,
            name,
            summary: "",
            purpose: "",
            learns: "",
            holdsBack,
            createdAt: now,
            updatedAt: now,
          })),
          anchors: Object.fromEntries(
            SEALED_DOOR_BEATS.flatMap(({ blocks }, i) =>
              blocks.map((id) => [id, `beat-${i + 1}`]),
            ),
          ),
        },
        now,
      ),
    ),
    "beats",
  );
  // What the beats tell and set up, through the story's own commands.
  for (const command of SEALED_DOOR_LINKS)
    await unwrap(executeStoryCommand(storage, command, now), command.type);
  if (options.agent) {
    // It was something else until then, so the log has the co-author's change.
    const scene = SCENES.flat().find(({ id }) => id === DEMO_SCENE);
    const save = (ardelia: string, by: StorageAdapter) =>
      by.documents.save({
        id: DEMO_SCENE,
        title: scene?.title ?? "",
        content: (scene?.content ?? []).map((block) =>
          JSON.stringify(block).includes('"p-ardelia"')
            ? p("p-ardelia", ardelia)
            : block,
        ),
        updatedAt: now,
      });
    await unwrap(save("Ardelia said nothing.", storage), "the older text");
    await unwrap(
      save(
        SEALED_DOOR_ARDELIA,
        recordedAs(storage, runOrigin("demo-agent", 1)),
      ),
      "the co-author's text",
    );
  }
  const tide = SEALED_DOOR_TIDE;
  await unwrap(
    storage.annotations.save(
      provenanceRecord(
        DEMO_SCENE,
        "seg-tide",
        {
          version: PROVENANCE_VERSION,
          requestId: request.id,
          profile: DEMO_PROFILE.name,
          endpoint: "chat",
          model: DEMO_PROFILE.model ?? null,
          sampler: samplerOf(request.request.body),
          outcome: "complete",
          finishReason: "stop",
          error: null,
          text: tide,
          received: tide,
          logprobs: null,
          startedAt: now,
          finishedAt: now,
        },
        now,
      ),
    ),
    "provenance",
  );

  for (const [topic, messages] of demoTopics(now)) {
    await unwrap(saveTalk(storage, topic, messages), "topic");
  }

  const tabStore = memoryKeyValue({
    [`worldcrafter:${worldId}:backend-profile`]: JSON.stringify(DEMO_PROFILE),
    [`worldcrafter:${worldId}:tabs`]: JSON.stringify({
      open: [DEMO_SCENE, ARDELIA_TAB],
      active: DEMO_SCENE,
    }),
    ...(options.allLayers
      ? {
          [`worldcrafter:${worldId}:layers`]: JSON.stringify({
            on: LAYERS.filter((layer) => layer !== "subtext"),
            subtextScenes: [DEMO_SCENE],
          }),
        }
      : {}),
  });

  return {
    storage,
    tabStore,
    fetch: demoFetch({
      stall: options.stall ?? false,
      refuse: options.refuse ?? false,
    }),
    layerSource: createLayerSource(new Map([[DEMO_SCENE, sealedDoorLayers()]])),
  };
}

/** A long conversation, the writer's turn and the co-author's by turns. */
const LONG_TALK: readonly string[] = [
  "What does Ardelia miss most, after three hundred years?",
  "Being contradicted. Everyone who could tell her she was wrong is on the other side of the door.",
  "That is good. Does she know it?",
  "Not in those words. She keeps asking Kesh what he thinks, and then does not wait for the answer.",
  "Where does that show already?",
  "In The Sealed Door she asks him twice whether he hears the tide. The second time she answers it herself.",
  "And Aldric? She never names him out loud.",
  "She does once, to the ferryman, as “my brother’s boat”. After that he is only “the ninth”.",
  "Should Kesh notice?",
  "He could count the names carved in the lintel and come up one short. She would have to say something, or be seen not to.",
  "I like being seen not to.",
  "Then the scene wants no answer from her at all. Kesh reads the eight names, waits, and picks up the lamp.",
  "How would she say no to him without saying no?",
  "She gives him a task. It is what she does each time he gets close: fetch the oil, mind the stair, count the lamps again.",
  "What is the worst thing she could find out?",
  "That the door was never locked from her side. Someone has been choosing to stay in.",
  "Too neat?",
  "A little. It is better if she finds it out and can’t tell whether it is a mercy.",
  "What does she carry?",
  "The salt ring, a stub of black chalk, and a key that fits nothing in the archive. She has tried it in every lock twice.",
  "Does the key matter later?",
  "Nothing in the world says so yet. It is an open question, and the first scene of Chapter IV shows it to the reader.",
  "How old does she feel?",
  "Old enough to be bored by her own guilt. It is the thing she likes least about herself.",
  "Give me one habit that shows it.",
  "She finishes other people’s apologies for them. It sounds kind, and it hurries them out of the room.",
  "Who does she do that to?",
  "Kesh, mostly. Once to the harbourmaster, who had not been going to apologize.",
];

/**
 * What the writer and the co-author have talked about: two short world
 * conversations, one of them raised by the model and waiting for an answer, a
 * long one about Ardelia, one about the open scene and one that is resolved.
 */
function demoTopics(now: number): [Topic, TalkMessage[]][] {
  const model: ModelAuthor = {
    kind: "model",
    profile: labelOf(DEMO_PROFILE),
    model: DEMO_PROFILE.model ?? "",
    session: null,
    requestId: null,
    trace: [],
  };
  const topic = (
    id: string,
    title: string,
    startedBy: TalkAuthor,
    messages: number,
    more: Partial<Topic> = {},
  ): Topic => ({
    version: TALK_RECORD_VERSION,
    id,
    title,
    scope: { kind: "world" },
    status: "open",
    startedBy,
    session: null,
    messages,
    answered: 0,
    createdAt: now,
    updatedAt: now,
    closedAt: null,
    ...more,
  });
  const HOUR = 3_600_000;
  const human = { kind: "human" } as const;
  const message = (
    topicId: string,
    index: number,
    author: TalkAuthor,
    body: string,
  ): TalkMessage => ({
    version: TALK_RECORD_VERSION,
    id: messageRecordId(topicId, index),
    topic: topicId,
    index,
    author,
    body,
    calls: [],
    createdAt: now,
  });
  return [
    [
      topic("demo-age", "Ardelia's age at the sealing", { kind: "human" }, 2),
      [
        message(
          "demo-age",
          1,
          { kind: "human" },
          "How old was Ardelia when the Ninefold sealed the door?",
        ),
        message(
          "demo-age",
          2,
          model,
          "The entry gives her as 340 and looking 30. If the sealing was three hundred years ago, she was about 40 then.",
        ),
      ],
    ],
    [
      topic("demo-undertow", "Where the Undertow sleeps", model, 1),
      [
        message(
          "demo-undertow",
          1,
          model,
          "Three scenes say the Undertow sleeps under the harbour, and one puts it under the archive. Which is it?",
        ),
      ],
    ],
    [
      topic("demo-miss", "What Ardelia misses", human, LONG_TALK.length, {
        scope: { kind: "record", ref: "actor:ardelia" },
        updatedAt: now - 2 * HOUR,
      }),
      LONG_TALK.map((body, i) =>
        message("demo-miss", i + 1, i % 2 === 0 ? human : model, body),
      ),
    ],
    [
      topic("demo-lamp", "Is Kesh’s lamp out by the end?", human, 2, {
        scope: { kind: "scene", scene: DEMO_SCENE },
        updatedAt: now - 26 * HOUR,
      }),
      [
        message(
          "demo-lamp",
          1,
          human,
          "Is Kesh’s lamp out by the end of this scene?",
        ),
        message(
          "demo-lamp",
          2,
          model,
          "It is still lit when he sets it down, and nothing after that mentions it.",
        ),
      ],
    ],
    [
      topic("demo-names", "Names for the ferryman", human, 2, {
        status: "resolved",
        updatedAt: now - 80 * HOUR,
        closedAt: now - 72 * HOUR,
      }),
      [
        message("demo-names", 1, human, "Does the ferryman need a name?"),
        message(
          "demo-names",
          2,
          model,
          "Only if he comes back. He has one scene, and Ardelia would make a point of not asking.",
        ),
      ],
    ],
  ];
}
