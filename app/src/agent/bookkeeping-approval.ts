/** Per-suggestion authority. Tool parsing and vocabulary remain with producers. */
import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  type ResultAsync,
} from "neverthrow";
import { MAX_RECORD_BYTES } from "../storage/limits";
import { recordedAs } from "../storage/origin";
import type { StorageAdapter } from "../storage/types";
import { applyStoryCommands, type StoryCommand } from "../story/commands";
import { editReport } from "../story/edit-report";
import { isScratchpadId } from "../story/scratchpad-id";
import {
  loadStoryIdentities,
  type StoryStoreError,
  storyRecordId,
  transactStory,
} from "../story/store";
import type { Story } from "../story/story";
import {
  checkGuards,
  effectValues,
  type Identity,
  json,
  object,
  type ProposalPlan,
  planStoryCommands,
  same,
} from "./proposal-plan";

export interface BookkeepingApproval {
  readonly id: string;
  readonly command: StoryCommand;
  readonly plan: ProposalPlan;
  readonly documentId: string;
  readonly references: readonly Identity[];
  readonly sourceFingerprint: string | null;
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function owners(story: Story, documentId: string): string[] {
  return (
    [
      ["scene", story.scenes],
      ["actor", story.actors],
      ["object", story.objects],
      ["entity", story.entities],
    ] as const
  )
    .flatMap(([kind, records]) =>
      records
        .filter((r) => r.documentId === documentId)
        .map((r) => storyRecordId(kind, r.id)),
    )
    .sort();
}

export function planBookkeepingApproval(
  story: Story,
  generations: Record<string, string | null>,
  command: StoryCommand,
  documentId: string,
  owner?: Identity,
  sourceFingerprint: string | null = null,
) {
  const references = owner ? [owner] : [];
  return planStoryCommands(
    story,
    [command],
    generations,
    references,
    documentId,
  ).map(
    (plan): BookkeepingApproval =>
      freeze({
        id: `bookkeeping-${crypto.randomUUID()}`,
        command: structuredClone(command),
        plan,
        documentId,
        references,
        sourceFingerprint,
      }),
  );
}

const invalid = (message: string): StoryStoreError => ({
  kind: "invalid_story",
  message,
});

/** A receipt proves attribution even if the first batch committed without an
 * acknowledgement. Matching story text alone never proves who wrote it. */
export function applyBookkeepingApproval(
  storage: StorageAdapter,
  approval: BookkeepingApproval,
  beforeCommit: () => Result<void, StoryStoreError>,
  now = Date.now(),
  current: (
    storage: StorageAdapter,
  ) => ResultAsync<boolean, StoryStoreError> = () => okAsync(true),
) {
  if (isScratchpadId(approval.documentId))
    return errAsync(invalid("Scratchpad is excluded from Bookkeeping."));
  const receipt = {
    id: `${approval.id}/applied`,
    sessionId: approval.id,
    kind: "bookkeeping-application",
    data: json({ version: 1, approval }),
    updatedAt: now,
  };
  if (
    new TextEncoder().encode(JSON.stringify(receipt)).byteLength >
    MAX_RECORD_BYTES - 1024
  )
    return errAsync(
      invalid(
        "This suggestion is too large to save safely. Apply the change manually.",
      ),
    );
  return transactStory(
    recordedAs(storage, {
      who: "agent",
      change: `bookkeeping/${approval.id}`,
      why: { session: approval.id },
    }),
    (story, attempt) =>
      current(attempt).andThen((valid) => {
        if (!valid)
          return errAsync(
            invalid("The active version changed. Re-review before applying."),
          );
        return attempt.agentRecords
          .load(receipt.id)
          .orElse((error) =>
            error.kind === "not_found" ? okAsync(null) : errAsync(error),
          )
          .andThen((saved) => {
            if (saved)
              return object(saved.data) &&
                object(saved.data.approval) &&
                Object.keys(saved.data).sort().join() ===
                  "approval,note,version" &&
                same(saved.data.approval, json(approval)) &&
                saved.data.version === 1 &&
                typeof saved.data.note === "string" &&
                saved.kind === receipt.kind &&
                saved.sessionId === receipt.sessionId
                ? okAsync({
                    story,
                    alongside: [],
                    value: { applied: true as const, note: saved.data.note },
                  })
                : errAsync(
                    invalid(
                      "This suggestion's saved outcome changed. Inspect the saved record before retrying.",
                    ),
                  );
            if (
              !same(
                owners(story, approval.documentId),
                approval.references
                  .map((ref) => storyRecordId(ref.kind, ref.id))
                  .sort(),
              )
            )
              return errAsync(
                invalid(
                  "The source document's owner changed. Re-review before applying.",
                ),
              );
            return attempt.documents
              .load(approval.documentId)
              .andThen((document) => {
                if (document.purpose !== undefined)
                  return errAsync(
                    invalid("Scratchpad cannot be used for Bookkeeping."),
                  );
                return loadStoryIdentities(attempt).andThen((generations) => {
                  const checked = checkGuards(
                    story,
                    generations,
                    approval.plan.guards,
                    true,
                  );
                  if (checked.isErr())
                    return err(
                      invalid(
                        `${checked.error.message} Re-review before applying.`,
                      ),
                    );
                  const planned = planStoryCommands(
                    story,
                    [approval.command],
                    generations,
                    approval.references,
                    approval.documentId,
                  );
                  if (planned.isErr())
                    return err(invalid(planned.error.message));
                  if (
                    !same(
                      effectValues(planned.value.effects),
                      effectValues(approval.plan.effects),
                    )
                  )
                    return err(
                      invalid(
                        "The suggestion's effects changed. Re-review before applying.",
                      ),
                    );
                  const applied = applyStoryCommands(
                    story,
                    [approval.command],
                    now,
                  );
                  if (applied.isErr()) return err(applied.error);
                  const report = editReport(
                    story,
                    applied.value.story,
                    approval.command,
                    { problems: applied.value.problems, prose: [] },
                  );
                  const notes: string[] = [];
                  if (report.timelineProblems.length)
                    notes.push(
                      `${report.timelineProblems.length} timeline ${report.timelineProblems.length === 1 ? "issue" : "issues"} noted`,
                    );
                  if (report.contradictions.length)
                    notes.push(
                      `${report.contradictions.length} ${report.contradictions.length === 1 ? "contradiction" : "contradictions"} noted`,
                    );
                  const note = notes.join(" · ");
                  return ok({
                    story: applied.value.story,
                    alongside: [
                      {
                        kind: "saveAgentRecord" as const,
                        record: {
                          ...receipt,
                          data: json({ version: 1, approval, note }),
                        },
                      },
                    ],
                    value: { applied: true as const, note },
                  });
                });
              });
          });
      }),
    now,
    beforeCommit,
  );
}
