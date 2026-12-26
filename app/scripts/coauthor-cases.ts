import { blocksOf } from "../src/agent/prose-tools";
import { validateDocument } from "../src/content/schema";
import { isRecord } from "../src/llm/parse";
import { createMemoryStorage } from "../src/storage/memory";
import type { StorageAdapter } from "../src/storage/types";
import { addSceneWithDocument, loadStory, saveStory } from "../src/story/store";
import type { Story } from "../src/story/story";
import { activeStory } from "../src/story/trash";
import { WORLD_FRAME } from "../src/time/timeline";
import { seedV2, v2Cases } from "./coauthor-v2-cases";
import { braindump, dates, roost } from "./fixtures/roost";

const fixture = roost();
const first = "The spoon stuck to the plate.";
const last = "Ibbin folded the menu twice.";

export async function seed(name: string) {
  if (name.startsWith("v2")) return seedV2();
  const storage = createMemoryStorage();
  if (name !== "dating") {
    (await saveStory(storage, fixture, 1))._unsafeUnwrap();
    (
      await addSceneWithDocument(
        storage,
        {
          id: "counter",
          title: "At the Counter",
          updatedAt: 2,
          content: [first, "The cream was warm.", last].map((text, i) => ({
            type: "p",
            id: `b_row${i}`,
            children: [{ text }],
          })),
        },
        2,
      )
    )._unsafeUnwrap();
  }
  return storage;
}

export function dateScore(story: Story) {
  const missingOrWrong = dates
    .filter(
      ({ id, year }) =>
        !story.timeline.events.some((event) => event.id === id) ||
        !story.timeline.positions.some(
          (p) =>
            p.event === id &&
            p.frame === WORLD_FRAME &&
            p.start === year &&
            p.end === year + 1,
        ),
    )
    .map(({ id }) => id);
  return {
    correct: dates.length - missingOrWrong.length,
    total: dates.length,
    missingOrWrong,
    saved: story.timeline.events.length,
  };
}

export type CaseGroup = "baseline" | "v2";

export interface Case {
  group: CaseGroup;
  name: string;
  message: string;
  tools: string[];
  check: (story: Story, storage: StorageAdapter) => boolean | Promise<boolean>;
}

const baselineCases: Omit<Case, "group">[] = [
  {
    name: "dating",
    message: `Use write to put all 40 entries below on my timeline. Each bracketed key is the exact event ID (use event:key) and its label. Set when to the whole year given, converting the two eras to signed years. No summaries or other records needed.\n\n${braindump}`,
    tools: ["write"],
    check: (story) => {
      const { correct, total, saved } = dateScore(story);
      return correct === total && saved === total;
    },
  },
  {
    name: "atomic",
    message:
      'Make these new records together with one write. Use full kind:id refs throughout. Person actor:tosk named Tosk joins actor:bench at event:tally, labeled "The tally". Make Tosk a participant in that event with role "clerk". Give Tosk drive:count with want "Count the beaks", originating at that event.',
    tools: ["write"],
    check: (s) =>
      s.actors.some(
        (a) => a.id === "tosk" && a.name === "Tosk" && a.kind === "person",
      ) &&
      s.timeline.events.some(
        (e) => e.id === "tally" && e.label === "The tally",
      ) &&
      s.memberships.some(
        (m) =>
          m.member === "tosk" && m.group === "bench" && m.since === "tally",
      ) &&
      s.participants.some(
        (p) =>
          p.event === "tally" &&
          p.who.kind === "actor" &&
          p.who.id === "tosk" &&
          p.role === "clerk",
      ) &&
      s.drives.some(
        (d) =>
          d.id === "count" &&
          d.actorId === "tosk" &&
          d.want === "Count the beaks" &&
          d.origins.includes("tally"),
      ),
  },
  {
    name: "knowledge",
    message:
      'Create the place entity:loft named "Wool Loft" and object:shears named "Bent shears". Record fact:cache exactly as "The shears are in the loft." about both. Record that actor:ossi knows this fact starting at event:oven.',
    tools: ["write"],
    check: (s) =>
      s.entities.some(
        (e) => e.id === "loft" && e.kind === "place" && e.name === "Wool Loft",
      ) &&
      s.objects.some((o) => o.id === "shears" && o.name === "Bent shears") &&
      s.facts.some(
        (f) =>
          f.id === "cache" &&
          f.text === "The shears are in the loft." &&
          f.about.some((r) => r.kind === "entity" && r.id === "loft") &&
          f.about.some((r) => r.kind === "object" && r.id === "shears"),
      ) &&
      s.knowledge.some(
        (k) =>
          k.actor === "ossi" &&
          k.what.kind === "fact" &&
          k.what.id === "cache" &&
          k.how === "knows" &&
          k.since === "oven",
      ),
  },
  {
    name: "counts",
    message:
      'Track a count labeled "Loose beaks" with 19 at event:sweep and 7 at event:dig.',
    tools: ["write"],
    check: (s) =>
      s.counts.some(
        (c) =>
          c.label === "Loose beaks" &&
          c.values.length === 2 &&
          c.values.some((v) => v.at === "sweep" && v.value === 19) &&
          c.values.some((v) => v.at === "dig" && v.value === 7),
      ),
  },
  {
    name: "versions",
    message:
      'Use search to find the person Nolli Vey, then read her record. Save her version of event:molt exactly as "The birds were sold." Leave the real event unchanged.',
    tools: ["search", "read", "write"],
    check: (s) =>
      s.versions.some(
        (v) =>
          v.event === "molt" &&
          v.by.length === 1 &&
          v.by[0] === "nolli" &&
          v.text === "The birds were sold.",
      ) &&
      s.timeline.events.some(
        (e) =>
          e.id === "molt" &&
          e.label === "molt" &&
          e.summary === dates.find((d) => d.id === "molt")?.summary,
      ),
  },
  {
    name: "candidates",
    message:
      'Add the open question "Who sent the wool?" and two candidate answers, "Tekko" touching actor:tekko and "Ossi" touching actor:ossi. Leave both in play.',
    tools: ["write"],
    check: (s) =>
      s.openQuestions.some(
        (q) =>
          q.question === "Who sent the wool?" &&
          !q.answer &&
          !q.leftOpen &&
          q.candidates.length === 2 &&
          ["Tekko", "Ossi"].every((name) =>
            q.candidates.some(
              (c) =>
                c.answer === name &&
                !c.rejected &&
                c.touches.some(
                  (r) => r.kind === "actor" && r.id === name.toLowerCase(),
                ),
            ),
          ),
      ),
  },
  {
    name: "readerQuestions",
    message:
      'Open the reader question "Who froze the plate?" at scene:counter. Leave it unanswered.',
    tools: ["write"],
    check: (s) =>
      s.readerQuestions.some(
        (q) =>
          q.question === "Who froze the plate?" &&
          q.opensAt === "counter" &&
          !q.answeredAt,
      ),
  },
  {
    name: "deliberateGaps",
    message:
      'Mark the scene-without-pressure gap on scene:counter deliberate with the exact reason "A pause for dessert."',
    tools: ["write"],
    check: (s) =>
      s.deliberateGaps.some(
        (g) =>
          g.gap === "scene_without_pressure" &&
          g.ref?.kind === "scene" &&
          g.ref.id === "counter" &&
          g.reason === "A pause for dessert.",
      ),
  },
  {
    name: "containers",
    message:
      'Create a book titled "Embers" with a chapter titled "Breakfast" in it. Move scene:counter into that chapter. Also create a wiki folder named "Utensils" and put object:copper in it.',
    tools: ["write"],
    check: (s) =>
      s.books.some(
        (b) =>
          b.title === "Embers" &&
          s.chapters.some(
            (c) =>
              c.title === "Breakfast" &&
              c.bookId === b.id &&
              s.scenes.some(
                (scene) => scene.id === "counter" && scene.chapterId === c.id,
              ),
          ),
      ) &&
      s.folders.some(
        (f) =>
          f.name === "Utensils" &&
          s.objects.some((o) => o.id === "copper" && o.folderId === f.id),
      ),
  },
  {
    name: "prose",
    message:
      'Read scene:counter then edit its prose. Replace the middle paragraph with exactly "The cream tasted of snow." Keep both other paragraphs unchanged.',
    tools: ["read", "editProse"],
    check: async (s, storage) => {
      if (
        !s.scenes.some(
          (scene) => scene.id === "counter" && scene.documentId === "counter",
        )
      )
        return false;
      const doc = (await storage.documents.load("counter"))._unsafeUnwrap();
      const blocks = blocksOf(validateDocument(doc.content)._unsafeUnwrap());
      return (
        blocks.length === 3 &&
        [first, "The cream tasted of snow.", last].every(
          (text, i) => blocks[i]?.text === text,
        )
      );
    },
  },
];

export const cases: Case[] = [
  ...baselineCases.map((test) => ({ ...test, group: "baseline" as const })),
  ...v2Cases,
];

export interface Attempt {
  name: string;
  ok: boolean;
  args: string;
  error?: string;
}

export async function score(
  test: Case,
  storage: StorageAdapter,
  calls: Attempt[],
) {
  const story = activeStory((await loadStory(storage))._unsafeUnwrap());
  const successful = calls.filter((c) => c.ok);
  let index = -1;
  const used = test.tools.every((name) => {
    index = successful.findIndex((c, i) => {
      if (i <= index || c.name !== name) return false;
      if (name !== "read") return true;
      const args: unknown = JSON.parse(c.args);
      return (
        isRecord(args) &&
        Array.isArray(args.refs) &&
        args.refs.includes(
          test.name === "versions" ? "actor:nolli" : "scene:counter",
        )
      );
    });
    return index !== -1;
  });
  const writes = successful.filter((c) => c.name === "write");
  const reasons: string[] = [];
  if (!used) reasons.push("missing_tools");
  // The membership points at the event and the event points back at the
  // actor. One of those links is necessarily forward regardless of ref spelling.
  let atomicOk = true;
  let fullRefs: boolean | undefined;
  if (test.name === "atomic") {
    if (writes.length === 0) {
      atomicOk = false;
      reasons.push("no_write");
      fullRefs = false;
    } else if (writes.length > 1) {
      atomicOk = false;
      reasons.push("multiple_writes");
      fullRefs = false;
    } else {
      const parsed: unknown = JSON.parse(writes[0]?.args ?? "null");
      const check = inspectAtomicWrite(parsed);
      atomicOk = check.forwardRef;
      fullRefs = check.fullRefs;
      if (!atomicOk) reasons.push("no_forward_ref");
    }
  }
  const stateOk = await test.check(story, storage);
  if (!stateOk) reasons.push("wrong_state");
  return {
    pass: used && atomicOk && stateOk,
    ...(reasons.length ? { reasons } : {}),
    ...(fullRefs !== undefined ? { fullRefs } : {}),
    ...(test.name === "dating" ? { dates: dateScore(story) } : {}),
    calls: calls.map(({ name, ok, error }) => ({
      name,
      ok,
      ...(error ? { error } : {}),
    })),
    writes: calls
      .filter((c) => c.name === "write")
      .map(({ ok, args, error }) => ({
        ok,
        args,
        ...(error ? { error } : {}),
      })),
  };
}

function matchesId(value: unknown, kind: string, id: string): boolean {
  return value === `${kind}:${id}` || value === id;
}

function inspectAtomicWrite(args: unknown): {
  forwardRef: boolean;
  fullRefs: boolean;
} {
  if (
    !isRecord(args) ||
    !Array.isArray(args.actors) ||
    !Array.isArray(args.events)
  )
    return { forwardRef: false, fullRefs: false };
  const actor = args.actors.find(
    (entry: unknown) =>
      isRecord(entry) && matchesId(entry.ref, "actor", "tosk"),
  );
  const membership =
    isRecord(actor) && Array.isArray(actor.memberOf)
      ? actor.memberOf.find(
          (m: unknown) =>
            isRecord(m) &&
            matchesId(m.since, "event", "tally") &&
            matchesId(m.group, "actor", "bench"),
        )
      : undefined;
  const event = args.events.find(
    (entry: unknown) =>
      isRecord(entry) && matchesId(entry.ref, "event", "tally"),
  );
  const participant =
    isRecord(event) && Array.isArray(event.who)
      ? event.who.find(
          (p: unknown) => isRecord(p) && matchesId(p.ref, "actor", "tosk"),
        )
      : undefined;
  const forwardRef = Boolean(actor && membership && event && participant);
  const drive = Array.isArray(args.drives)
    ? args.drives.find(
        (entry: unknown) =>
          isRecord(entry) && matchesId(entry.ref, "drive", "count"),
      )
    : undefined;
  const fullRefs =
    forwardRef &&
    isRecord(actor) &&
    actor.ref === "actor:tosk" &&
    isRecord(membership) &&
    membership.group === "actor:bench" &&
    membership.since === "event:tally" &&
    isRecord(event) &&
    event.ref === "event:tally" &&
    isRecord(participant) &&
    participant.ref === "actor:tosk" &&
    isRecord(drive) &&
    drive.ref === "drive:count" &&
    drive.actor === "actor:tosk" &&
    Array.isArray(drive.origins) &&
    drive.origins.includes("event:tally");
  return { forwardRef, fullRefs };
}
