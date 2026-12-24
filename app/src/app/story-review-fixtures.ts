/** Simulated proposal fixtures. Imported by tests only. */
import { okAsync } from "neverthrow";
import { createProposalService } from "~/agent/proposals";
import type { Completion, ToolCall } from "~/llm/types";
import type { StorageAdapter } from "~/storage/types";
import { executeStoryCommand } from "~/story/store";
import { prepareWiki } from "~/story/wiki";
export const reviewProfile = {
  name: "simulation",
  kind: "generic",
  baseUrl: "https://example.invalid",
  model: "fixture",
  sampler: {},
} as const;
export const reviewCall = (
  name: string,
  args: object,
  id = name,
): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
export async function seedReview(
  storage: StorageAdapter,
  name = "Ada",
  id = "review",
) {
  (await prepareWiki(storage, 1))._unsafeUnwrap();
  let step = 0;
  const calls = [
    reviewCall("addActor", { id: "person", kind: "person", name, notes: "" }),
  ];
  return (
    await createProposalService({
      storage,
      binding: { profile: reviewProfile },
      now: () => 7,
      complete: () => {
        const toolCalls = step++ === 0 ? calls : [];
        const completion: Completion = {
          text: toolCalls.length ? "" : "Ready",
          toolCalls,
          logprobs: null,
          model: null,
          finishReason: toolCalls.length ? "tool_calls" : "stop",
        };
        return okAsync(completion);
      },
    }).stage({
      id,
      source: { kind: "test selection", text: "Chosen idea only" },
    })
  )._unsafeUnwrap();
}
export async function seedChoices(storage: StorageAdapter) {
  (await prepareWiki(storage, 1))._unsafeUnwrap();
  for (const [id, notes] of [
    ["keeper/1", "Keeps the light."],
    ["keeper/2", "Keeps the ledger."],
  ])
    (
      await executeStoryCommand(storage, {
        type: "addActor",
        id: id ?? "",
        kind: "person",
        name: "Keeper",
        notes: notes ?? "",
      })
    )._unsafeUnwrap();
  let step = 0;
  const calls = [
    reviewCall("addActor", {
      id: "guild",
      name: "Guild",
      kind: "organization",
      notes: "",
    }),
    reviewCall("addMembership", {
      id: "card",
      member: "keeper/2",
      group: "guild",
    }),
    reviewCall("updateActor", { id: "keeper/1", notes: "" }),
    reviewCall(
      "updateActor",
      { id: "keeper/2", notes: "Keeps  the ledger.\nReturns tomorrow." },
      "edit2",
    ),
    reviewCall("updateActor", { id: "keeper/2", name: "Keeper" }, "noop"),
  ];
  return (
    await createProposalService({
      storage,
      binding: { profile: reviewProfile },
      complete: () => {
        const toolCalls = step++ === 0 ? calls : [];
        return okAsync({
          text: toolCalls.length ? "" : "Ready",
          toolCalls,
          logprobs: null,
          model: null,
          finishReason: toolCalls.length ? "tool_calls" : "stop",
        });
      },
    }).stage({ id: "choices", source: { kind: "test", text: "Two Keepers" } })
  )._unsafeUnwrap();
}
