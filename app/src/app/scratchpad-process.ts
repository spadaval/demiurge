import { err, ok, type Result } from "neverthrow";
import type { ModelBinding } from "~/agent/profiles";
import { object, PROPOSAL_MUTATIONS } from "~/agent/proposal-plan";
import {
  PROPOSAL_VERSION,
  type Proposal,
  proposalInitialMessages,
  type StageSpec,
} from "~/agent/proposals";
import { buildRequest, send } from "~/llm/client";
import type { BackendProfile, Fetch, LlmRequest } from "~/llm/types";
import { storyToolDefinitions } from "~/story/tools";
import { createStore, type Store } from "~/workspace/store";
import type { FollowedChoice, ScratchpadChoice } from "./scratchpad-selection";
import { reviewRows } from "./story-review-rows";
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

export type ProcessState = {
  running: boolean;
  /** The set that is ready, until the writer has opened it. */
  review: string | null;
  /** What to say when there is nothing to look over, and why. */
  message: string | null;
  /** The model's or storage's own words for a failure. */
  details: string | null;
  failed: boolean;
};
const QUIET: ProcessState = {
  running: false,
  review: null,
  message: null,
  details: null,
  failed: false,
};
const NOTHING_ADDED = "Nothing was added to the world.";
const CHOOSE_AGAIN = "Nothing was sent. Choose Process again.";

/** What was chosen, to whom it goes and exactly what goes first. */
export type PreparedProcess = {
  source: { kind: string; text: string };
  profile: BackendProfile;
  prompt: string;
  offered: string[];
  request: LlmRequest;
  close: () => void;
  start: () => Promise<void>;
};

/** Where a request goes, which the writer agreed to in the dialog. */
const destination = ({ request }: Pick<PreparedProcess, "request">) =>
  `${request.url} ${String(request.body.model)}`;

/** One producer per workspace, which outlives the Scratchpad page.
 * Durable exclusivity is also checked inside the shared story queue. */
export function createScratchpadProcess(input: {
  reviews: StoryReviews;
  profile: Store<BackendProfile | null>;
  readOnly: boolean;
  fetch?: Fetch;
}) {
  const state = createStore<ProcessState>(QUIET);
  let abort: AbortController | null = null;
  /** The last attempt: its words, wherever they are now, and where they went. */
  let last: {
    choice: ScratchpadChoice;
    followed: FollowedChoice;
    destination: string;
  } | null = null;

  /** What an attempt that is over left to say. */
  async function outcome(proposal: Proposal): Promise<ProcessState> {
    if (proposal.state === "cancelled") return QUIET;
    if (proposal.state === "pending") {
      if (reviewRows(proposal).length > 0)
        return { ...QUIET, review: proposal.id };
      // An empty set would wait for a decision about nothing.
      await input.reviews.discard(proposal.id);
      return {
        ...QUIET,
        message: "The model found nothing to add to the world.",
      };
    }
    // The world, its version or this tab's hold on it changed under it.
    if (proposal.reason === "Paused")
      return {
        ...QUIET,
        failed: true,
        message: `Process was interrupted. ${NOTHING_ADDED}`,
      };
    const answer = proposal.steps.at(-1)?.response;
    const unreachable = object(answer) && typeof answer.error === "string";
    return {
      ...QUIET,
      failed: true,
      message: `${unreachable ? "The model didn’t answer." : "The model’s answer couldn’t be used."} ${NOTHING_ADDED}`,
      details: proposal.reason,
    };
  }

  function prepare(choice: ScratchpadChoice): Result<PreparedProcess, string> {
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
    const chosen = { ...choice };
    let used = false;
    const request = buildRequest(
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
    );
    const target = destination({ request });
    return ok({
      source: structuredClone(spec.source),
      profile: structuredClone(binding.profile),
      prompt: PROCESS_PROMPT,
      offered: [...PROCESS_TOOLS],
      request: structuredClone(request),
      close: () => {
        used = true;
      },
      async start() {
        if (used || state.get().running) return;
        used = true;
        if (!chosen.valid()) {
          state.set({
            ...QUIET,
            message: `The text you chose has changed, or is no longer selected. ${CHOOSE_AGAIN}`,
          });
          return;
        }
        const followed = chosen.follow();
        if (last?.followed !== followed) last?.followed.release();
        last = { choice: chosen, followed, destination: target };
        abort = new AbortController();
        state.set({ ...QUIET, running: true });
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
          const stopped = abort.signal.aborted;
          state.set(
            result.isOk()
              ? await outcome(result.value)
              : stopped
                ? QUIET
                : {
                    ...QUIET,
                    failed: true,
                    message: `Process couldn’t start or finish. ${NOTHING_ADDED}`,
                    details: reviewProblem(result.error),
                  },
          );
        } finally {
          abort = null;
          if (state.get().running) state.set(QUIET);
        }
      },
    });
  }

  /**
   * The last attempt once more, with the same words. `agreed` is false when
   * the Agent model has changed since, so the writer hasn't been shown yet
   * where they would go.
   */
  function again(): Result<
    { prepared: PreparedProcess; agreed: boolean },
    string
  > {
    if (!last?.followed.unchanged())
      return err(`The text you chose has changed since. ${CHOOSE_AGAIN}`);
    const { choice, followed, destination: before } = last;
    return prepare({
      kind: choice.kind,
      text: choice.text,
      valid: followed.unchanged,
      follow: () => followed,
    }).map((prepared) => ({
      prepared,
      agreed: destination(prepared) === before,
    }));
  }

  return {
    state,
    prepare,
    again,
    /** Puts away what the last attempt had to say. */
    dismiss: () => {
      if (!state.get().running) state.set(QUIET);
    },
    stop: () => abort?.abort(),
  };
}
