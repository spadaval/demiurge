import { err, ok, type Result } from "neverthrow";
import type { ModelBinding } from "~/agent/profiles";
import { proposalInitialMessages, type StageSpec } from "~/agent/proposals";
import { buildRequest, send } from "~/llm/client";
import type { BackendProfile, Fetch, LlmRequest } from "~/llm/types";
import { storyToolDefinitions } from "~/story/tools";
import { createStore, type Store } from "~/workspace/store";
import type { ScratchpadChoice } from "./scratchpad-selection";
import { reviewProblem, type StoryReviews } from "./story-reviews";

export const PROCESS_TOOLS = [
  "addActor",
  "addMembership",
  "addDrive",
  "addFact",
  "addObject",
  "addEntity",
  "addFolder",
  "fileArticle",
  "addEvent",
];
export const PROCESS_PROMPT =
  "Turn the chosen Scratchpad ideas into a connected set of new story records and links for review. Preserve the source. Use only the offered creation and linking tools. Do not invent information from outside the chosen text. Supply your own canonical IDs for new records. No changes will be applied until the writer accepts the entire set.";

/** One producer per workspace, shared by the live editor and all mirrors.
 * Durable exclusivity is also checked inside the shared story queue. */
export function createScratchpadProcess(input: {
  reviews: StoryReviews;
  profile: Store<BackendProfile | null>;
  readOnly: boolean;
  fetch?: Fetch;
}) {
  const state = createStore<{
    running: boolean;
    message: string | null;
    review: string | null;
  }>({
    running: false,
    message: null,
    review: null,
  });
  let abort: AbortController | null = null;
  function prepare(choice: ScratchpadChoice): Result<
    {
      source: { kind: string; text: string };
      profile: BackendProfile;
      prompt: string;
      offered: string[];
      request: LlmRequest;
      close: () => void;
      start: () => Promise<void>;
    },
    string
  > {
    if (input.readOnly) return err("Process is available in the writing tab.");
    if (state.get().running) return err("A Process attempt is still running.");
    const profile = input.profile.get();
    if (!profile)
      return err("Choose an Agent model in Settings before processing ideas.");
    // These private values are never handed to the preview or profile store.
    const binding: ModelBinding = { profile: structuredClone(profile) };
    const spec: StageSpec = {
      source: { kind: choice.kind, text: choice.text },
      systemPrompt: PROCESS_PROMPT,
      offered: [...PROCESS_TOOLS],
      exclusive: true,
    };
    let used = false;
    return ok({
      source: structuredClone(spec.source),
      profile: structuredClone(binding.profile),
      prompt: PROCESS_PROMPT,
      offered: [...PROCESS_TOOLS],
      request: structuredClone(
        buildRequest(
          binding.profile,
          {
            kind: "chat",
            messages: proposalInitialMessages({
              source: spec.source,
              systemPrompt: PROCESS_PROMPT,
            }),
            tools: storyToolDefinitions(PROCESS_TOOLS),
          },
          { stream: false },
        ),
      ),
      close: () => {
        used = true;
      },
      async start() {
        if (used || state.get().running) return;
        used = true;
        if (!choice.valid()) {
          state.set({
            running: false,
            review: null,
            message:
              "The chosen text changed or its selection was lost. Choose the text again before sending.",
          });
          return;
        }
        abort = new AbortController();
        state.set({ running: true, message: null, review: null });
        try {
          const result = await input.reviews.stage(
            {
              binding,
              complete: (profile, request, options) =>
                send(profile, request, {
                  ...options,
                  ...(input.fetch ? { fetch: input.fetch } : {}),
                }),
            },
            spec,
            { signal: abort.signal },
          );
          state.set(
            result.isOk()
              ? {
                  running: false,
                  review: result.value.id,
                  message:
                    result.value.state === "pending"
                      ? "Ready to review. The original writing is unchanged."
                      : `No changes applied. ${result.value.reason ?? "This attempt is incomplete."} Choose the text again to start a fresh attempt.`,
                }
              : {
                  running: false,
                  review: null,
                  message: reviewProblem(result.error),
                },
          );
        } finally {
          abort = null;
          if (state.get().running)
            state.set({ ...state.get(), running: false });
        }
      },
    });
  }
  return { state, prepare, stop: () => abort?.abort() };
}
