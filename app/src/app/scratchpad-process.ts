import { err, ok, type Result } from "neverthrow";
import type { ModelBinding } from "~/agent/profiles";
import { PROPOSAL_MUTATIONS } from "~/agent/proposal-plan";
import {
  PROPOSAL_VERSION,
  proposalInitialMessages,
  type StageSpec,
} from "~/agent/proposals";
import { buildRequest, send } from "~/llm/client";
import type { BackendProfile, Fetch, LlmRequest } from "~/llm/types";
import { storyToolDefinitions } from "~/story/tools";
import { createStore, type Store } from "~/workspace/store";
import type { ScratchpadChoice } from "./scratchpad-selection";
import { reviewProblem, type StoryReviews } from "./story-reviews";

/** The world's records, to look before creating. None of these sends the text
 * of a scene or an article: `show` only counts a scene's words. */
const PROCESS_QUERIES = ["list", "show", "backlinks", "wiki"];
export const PROCESS_TOOLS: string[] = [
  ...PROCESS_QUERIES,
  ...PROPOSAL_MUTATIONS,
];
/** Looking first and correcting a refused call both take steps. */
const PROCESS_STEPS = 20;
export const PROCESS_PROMPT = `Turn the chosen Scratchpad ideas into a connected set of story changes for review: new records, links between them, and changes to records that exist. Preserve the source. Take every idea from the chosen text, and use the world's records only to find what the text is about. No changes will be applied until the writer accepts the entire set.

Look before you create. List the kinds of record the text mentions (actor for people and groups, entity for places and ideas, object for things, fact, event), and show a record before you change it. When the text is about a record that exists, use that record: link to it, or update it, and never make a second one. An update replaces the whole field, so keep the writer's words that are still true.

Write a ref as kind:id, with a colon: actor:helios, not actor-helios. A field that asks for an ID takes the ID alone: helios. Give each new record a short ID of your own that no record has.`;

/** One producer per workspace, which outlives the Scratchpad page.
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
      maxSteps: PROCESS_STEPS,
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
              version: PROPOSAL_VERSION,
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
                  // The live inventory owns status once the run has a record.
                  message: null,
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
