/**
 * Long random runs of three simulated devices and a server (`model.ts`), and
 * what must hold after them (mission worldcrafter-ezlm, criteria 1 and 2).
 * They are fast enough for thousands of seeds. `stored-trial.ts` makes the
 * same steps on real storage and the real server.
 */

import { type Answer, ModelDevice, ModelServer, type Push } from "./model";
import {
  checkDevice,
  fail,
  type RunStats,
  TrialError,
  Witness,
} from "./trial-checks";
import {
  type Act,
  choose,
  DEVICES,
  PAST,
  printSteps,
  reduce,
  type Step,
  stepsFrom,
  timeOf,
  undoneBy,
  undoOf,
  WRITES,
  type Write,
} from "./trial-steps";
import { baseWorld, loadProblem } from "./trial-world";
import { replay, type World } from "./world";

// ------------------------------------------------------------------ A run

interface InFlight {
  readonly device: ModelDevice;
  readonly push: Push;
  answer: Answer | null;
}

/** Runs `steps`, then syncs every device; throws on what doesn't hold. */
function run(steps: readonly Step[]): RunStats {
  const start = baseWorld();
  const server = new ModelServer(start);
  const witness = new Witness(0, start);
  const owns = DEVICES.map((id) => ({
    device: new ModelDevice(id, start),
    /** Earlier states it could restore. */
    past: [start] as World[],
  }));
  let network: InFlight[] = [];
  const stats = { refused: 0, found: 0 };

  const write = (own: (typeof owns)[number], step: Step, at: number) => {
    const { device, past } = own;
    const write: Write = WRITES[step.act as keyof typeof WRITES];
    const before = device.world;
    const next = write(before, step, at, own);
    const problem = loadProblem(next, before);
    if (problem) fail(`the trial itself wrote an unreadable world: ${problem}`);
    const undone = step.act === "undo" ? undoneBy(step, device) : undefined;
    const entry = device.save(
      next,
      at,
      undone && undoOf(undone.change, device),
    );
    if (entry === null) return;
    witness.wrote(device, before, entry);
    past.push(before);
    if (past.length > PAST) past.shift();
  };

  const pull = (device: ModelDevice, at: number) => {
    const { agreed, unsent, sentUpTo, world: before } = device;
    device.take(server.pull(agreed.rev), at);
    if (device.agreed.rev === agreed.rev) return;
    // What landed without this device hearing of it was agreed on first.
    const landed = unsent.filter(({ seq }) => seq <= device.sentUpTo);
    if (device.sentUpTo > sentUpTo) stats.found += 1;
    witness.combined(
      device,
      before,
      replay(agreed.world, landed),
      unsent.filter(({ seq }) => seq > device.sentUpTo),
    );
  };

  const send = (device: ModelDevice): InFlight | null => {
    const push = device.build();
    return push && { device, push, answer: null };
  };
  const arrive = (request: InFlight) => {
    const answer = server.push(request.push);
    request.answer = answer;
    if (answer.kind === "out_of_step")
      fail(`${request.push.device} sent entries out of step`);
    if (answer.kind === "moved") stats.refused += 1;
    if (answer.kind === "taken") witness.revision(answer.rev, server.records);
  };
  const hear = ({ device, push, answer }: InFlight) => {
    if (answer) device.hear(push, answer);
  };

  const act = (step: Step) => {
    const own = owns[step.device] as (typeof owns)[number];
    const at = timeOf(step);
    const { act, pick } = step;
    const take = (waiting: InFlight[]) => {
      const found = choose(waiting, pick[0]);
      if (found) network = network.filter((other) => other !== found);
      return found;
    };
    switch (act) {
      case "sync": {
        pull(own.device, at);
        const request = send(own.device);
        // Lost before the server has it, or while it takes it.
        if (request === null || pick[1] % 6 === 0) return;
        arrive(request);
        if (pick[1] % 6 !== 1) hear(request);
        return;
      }
      case "pull":
        return pull(own.device, at);
      case "send": {
        const request = send(own.device);
        if (request) network.push(request);
        return;
      }
      case "arrive": {
        const waiting = network.filter(({ answer }) => answer === null);
        const found = choose(waiting, pick[0]);
        if (found) arrive(found);
        return;
      }
      case "hear": {
        const found = take(network.filter(({ answer }) => answer !== null));
        if (found) hear(found);
        return;
      }
      case "lose":
        take(network);
        return;
      default:
        return write(own, step, at);
    }
  };

  for (const step of steps) {
    act(step);
    checkDevice((owns[step.device] as (typeof owns)[number]).device);
  }
  const last = (steps.at(-1)?.id ?? 0) + 1;
  for (let round = 0; round < 3; round++)
    owns.forEach(({ device }, index) => {
      pull(device, timeOf({ id: last + round, device: index }));
      const request = send(device);
      if (request) {
        arrive(request);
        hear(request);
      }
    });
  witness.finished(
    server.records,
    server.log,
    owns.map(({ device }) => device),
  );
  return {
    entries: server.log.length,
    revisions: server.rev,
    ...stats,
    ...witness.stats,
  };
}
// ------------------------------------------------------------------ Trials

export type Outcome =
  | { readonly stats: RunStats }
  | { readonly failure: string };

/** An unexpected throw is a failure too. */
export function outcomeOf(steps: readonly Step[]): Outcome {
  try {
    return { stats: run(steps) };
  } catch (error) {
    if (error instanceof TrialError) return { failure: error.message };
    return {
      failure:
        error instanceof Error ? (error.stack ?? error.message) : `${error}`,
    };
  }
}

/** Why a run fails, or null. */
export function failureOf(steps: readonly Step[]): string | null {
  const outcome = outcomeOf(steps);
  return "failure" in outcome ? outcome.failure : null;
}

/** One seeded run. Throws with the seed and the shortest failing sequence. */
export function trial(
  seed: number,
  length: number,
  only?: readonly Act[],
): RunStats {
  const steps = stepsFrom(seed, length, only);
  const outcome = outcomeOf(steps);
  if ("stats" in outcome) return outcome.stats;
  const kept = reduce(steps, (some) => failureOf(some) !== null);
  throw new Error(
    `seed ${seed}, ${length} steps: ${failureOf(kept)}\n` +
      `${kept.length} steps are enough:\n${printSteps(kept)}\n`,
  );
}
