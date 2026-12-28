/**
 * Saves an edit the co-author's tools planned (`./co-author-tools.ts`), and
 * says what it did: what changed, what it dropped or wrote over, what it
 * contradicts and what may now be out of date.
 */

import { err, okAsync, type Result, type ResultAsync } from "neverthrow";
import type {
  BatchWrite,
  StorageAdapter,
  StoredDocument,
} from "../storage/types";
import type { ArticleRef, StoryCommand } from "../story/commands";
import { editReportLines, editSetReport } from "../story/edit-report";
import { suspectLines } from "../story/queries";
import { readLines } from "../story/reading";
import { parseRef } from "../story/refs";
import {
  executeStoryPlan,
  type StoryExecuted,
  type StoryStoreError,
  scenesOfBeats,
} from "../story/store";
import {
  type StoredProse,
  storedProse,
  unreadProse,
} from "../story/stored-prose";
import type { Story } from "../story/story";
import type { Issue } from "../story/tool-schema";
import { notRead, type StoryToolRun, suspectData } from "../story/tools";
import type { StoryPlan } from "../story/write";
import type { OutsideError } from "../workspace/workspace";
import { busy, type LiveCall, NOTHING, refused } from "./prose-tools";

const NOT_SAVED = "Nothing was saved. Put these right and call again:";

/**
 * One line for each mistake. One made again with another value, such as 28
 * dates written wrong in the same way, is explained once.
 */
export function mistakeLines(issues: readonly Issue[]): string[] {
  const alike = new Map<string, { first: Issue; more: string[] }>();
  for (const issue of issues) {
    const value = /^"[^"]*"/.exec(issue.message)?.[0];
    const key = issue.message.slice(value?.length ?? 0);
    const known = alike.get(key);
    if (known === undefined || value === undefined)
      alike.set(value === undefined ? `${issue.path} ${key}` : key, {
        first: issue,
        more: [],
      });
    else known.more.push(`${issue.path} (${value})`);
  }
  return [...alike.values()].flatMap(({ first: { path, message }, more }) => [
    path === "" ? `- ${message}` : `- ${path}: ${message}`,
    ...(more.length === 0 ? [] : [`  The same goes for ${more.join(", ")}.`]),
  ]);
}

/** Every mistake in a call at once, each after the field it is in. */
export const mistakes = (
  name: string,
  issues: Issue[],
  /** Whether the call would have saved something. */
  edits: boolean,
): StoryToolRun => ({
  result: {
    ok: false,
    tool: name,
    error: {
      kind: "invalid_arguments",
      message: [...(edits ? [NOT_SAVED] : []), ...mistakeLines(issues)].join(
        "\n",
      ),
      issues,
    },
  },
  changes: [],
});

export const unreadLines = (prose: StoredProse) =>
  prose.notRead.map(
    ({ scene, message }) =>
      `Not read: the prose of scene:${scene} (${message}).`,
  );

// ------------------------------------------------------------------ Editing

type Mistaken = { readonly kind: "mistaken"; readonly issues: Issue[] };

/** At most this much of a text that was written over is given back. */
const WAS = 600;

/** At most this many are given back, or listed as suspects. */
const REPLACED = 20;
const SUSPECTS = 20;

/** Articles whose first text an edit writes, and the document it goes in. */
export type Starting = ReadonlyMap<
  string,
  { readonly ref: ArticleRef; readonly documentId: string }
>;

/**
 * Plans an edit on the story as it is, and saves it with the session's own
 * records. `removals` are what it may take away. `starting` are held against
 * the writer, who may be typing the same first text.
 */
export function edit(
  { storage, host, call, now, log, script }: LiveCall,
  removals: readonly StoryCommand[],
  plan: (story: Story) => Result<StoryPlan, Issue[]>,
  starting: Starting = new Map(),
  /** What the call named, for the beats among it (`executeStoryPlan`). */
  named: unknown = removals,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { name } = call.function;
  const at = now();
  let planned: StoryPlan | undefined;
  let logged: StoryToolRun | undefined;
  const texts = (): StoredDocument[] =>
    (planned?.texts ?? []).map(({ documentId, title, content }) => ({
      id: documentId,
      title,
      content,
      updatedAt: at,
    }));
  const save = () =>
    executeStoryPlan<Mistaken>(storage, {
      removals,
      beatsOf: scenesOfBeats(named),
      now: at,
      alongside: () =>
        texts().map((record): BatchWrite => ({ kind: "saveDocument", record })),
      plan: (story) =>
        plan(story)
          .map((made) => {
            planned = made;
            return made.commands;
          })
          .mapErr((issues) => ({ kind: "mistaken", issues })),
      // The answer has to be known before the save, to be saved with it.
      log: (executed) => {
        if (planned === undefined) throw new Error("An edit ran with no plan.");
        // A script gets one report of all it did, at its end.
        if (script) {
          script.planned(planned.commands, planned);
          logged = briefAnswer(name, planned);
          return okAsync([]);
        }
        return editAnswer(storage, name, planned, executed).map((run) => {
          logged = run;
          return log(run, executed.story);
        });
      },
    }).map((): StoryToolRun => {
      if (logged === undefined)
        throw new Error("An edit saved with no answer.");
      return logged;
    });
  const saved: ResultAsync<
    StoryToolRun,
    Mistaken | StoryStoreError | OutsideError
  > =
    starting.size === 0
      ? save()
      : host.write<StoryToolRun, Mistaken | StoryStoreError>(
          {
            documents: new Set(
              [...starting.values()].map(({ documentId }) => documentId),
            ),
            write: () =>
              save().map((value) => ({
                value,
                written: { ...NOTHING, documents: texts() },
              })),
          },
          [...starting.values()].map(({ ref }) => ref),
        );
  return saved.orElse((error) => {
    switch (error.kind) {
      case "blocked":
      case "held_open":
        return okAsync(busy(name, error));
      case "mistaken":
        return okAsync(mistakes(name, error.issues, script === undefined));
      // The plan was tried on this very story, so these are rare: a loose
      // document, say. The model can still act on what they say.
      case "invalid_command":
      case "unknown_id":
      case "duplicate_id":
      case "self_relation":
      case "relation_exists":
        return okAsync(
          refused(name, error.kind, `Nothing was saved. ${error.message}`),
        );
      default:
        return err(error);
    }
  });
}

/** What an edit did, with nothing looked up. */
const briefAnswer = (tool: string, plan: StoryPlan): StoryToolRun => ({
  result: {
    ok: true,
    tool,
    kind: "write",
    lines: plan.notes,
    created: [...plan.created, ...plan.restored],
    changed: plan.changed.map(({ ref }) => ref),
    removed: plan.removed,
    timelineProblems: [],
    contradictions: [],
    suspects: [],
  },
  changes: [],
});

export function editAnswer(
  storage: StorageAdapter,
  tool: string,
  plan: StoryPlan,
  { before, story: after, changes }: StoryExecuted,
): ResultAsync<StoryToolRun, StoryStoreError> {
  // A failed prose read narrows the report without losing a valid edit.
  return storedProse(storage, after)
    .orElse((error) =>
      okAsync<StoredProse, StoryStoreError>(unreadProse(after, error)),
    )
    .map((prose): StoryToolRun => {
      const changed = plan.changed.map(({ ref }) => ref);
      const report = editSetReport(before, after, plan.commands, {
        prose: prose.prose,
        written: new Set([...plan.created, ...changed]),
      });
      const { suspects, countNotes } = report;
      const more = suspects.length - SUSPECTS;
      const about = new Set(changed);
      const said = [
        ...(plan.created.length === 0
          ? []
          : [`Created ${plan.created.join(", ")}.`]),
        ...(plan.changed.length === 0
          ? []
          : [
              `Changed ${plan.changed.map(({ ref, fields }) => `${ref} (${fields.join(", ")})`).join(", ")}.`,
            ]),
        ...(plan.removed.length === 0
          ? []
          : [`Removed ${plan.removed.join(", ")}.`]),
        ...(plan.restored.length === 0
          ? []
          : [`Brought back ${plan.restored.join(", ")}.`]),
      ];
      const lines = [
        ...(said.length === 0
          ? ["Nothing changed: it already says that."]
          : said),
        ...plan.dropped.map(
          ({ ref, field, items }) =>
            `Dropped from ${ref} ${field}: ${items.join(", ")}.`,
        ),
        ...plan.replaced
          .slice(0, REPLACED)
          .map(
            ({ ref, field, was }) =>
              `Wrote over ${ref} ${field}, which said: "${was.length > WAS ? `${was.slice(0, WAS)}…` : was}"`,
          ),
        ...(plan.replaced.length <= REPLACED
          ? []
          : [
              `…and ${plan.replaced.length - REPLACED} more texts written over.`,
            ]),
        ...(plan.replaced.length === 0
          ? []
          : [
              "If any of that is still true and the new text leaves it out, write the field again with it in.",
            ]),
        ...plan.notes,
        ...namedRemoved(before, plan.removed),
        ...editReportLines(
          after,
          { ...report, droppedLinks: null, stale: null },
          { source: prose },
        ),
        ...countNotes.flatMap((stale) =>
          editReportLines(
            after,
            {
              timelineProblems: [],
              contradictions: [],
              alsoRemoved: [],
              crossedLinks: [],
              droppedLinks: null,
              stale,
            },
            { source: prose },
          ),
        ),
        ...(suspects.length === 0
          ? []
          : [
              "What may still say the old version, likeliest first (nothing was rewritten):",
              ...suspectLines(after, prose, suspects.slice(0, SUSPECTS)),
              ...(more > 0
                ? [
                    `…and ${more} more. Check ${[...about].join(", ")} for the rest.`,
                  ]
                : []),
            ]),
        ...unreadLines(prose),
      ];
      return {
        result: {
          ok: true,
          tool,
          kind: "write",
          lines,
          created: [...plan.created, ...plan.restored],
          changed,
          removed: plan.removed,
          timelineProblems: report.timelineProblems,
          contradictions: report.contradictions,
          suspects: suspects.map((found) => suspectData(found, prose)),
          ...notRead(prose),
        },
        changes,
      };
    });
}

/** What named each removed record, which now says less than it did. */
function namedRemoved(before: Story, removed: readonly string[]): string[] {
  return removed.flatMap((text) => {
    const target = parseRef(text);
    if (target.isErr()) return [];
    const lines = readLines(before, target.value);
    const at = lines.indexOf("named by:");
    return at === -1
      ? []
      : [
          `${text} was named by:`,
          ...lines.slice(at + 1).filter((line) => !line.endsWith(":")),
        ];
  });
}
