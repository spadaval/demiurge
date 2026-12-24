import { trial } from "./trial";
import type { RunStats } from "./trial-checks";
import type { Act } from "./trial-steps";

/** Runs `count` seeds from `from`, and adds up what they went through. */
export function trials(options: {
  readonly from: number;
  readonly count: number;
  readonly length: number;
  /** Keeps to these kinds of change (`stepsFrom`). */
  readonly only?: readonly Act[];
  readonly onRun?: (seed: number) => void;
}): RunStats {
  const total = {
    entries: 0,
    revisions: 0,
    rebases: 0,
    retries: 0,
    conflicts: 0,
    refused: 0,
    found: 0,
    returned: 0,
  };
  for (let seed = options.from; seed < options.from + options.count; seed++) {
    const stats = trial(seed, options.length, options.only);
    for (const name of Object.keys(total) as (keyof RunStats)[])
      total[name] += stats[name];
    options.onRun?.(seed);
  }
  return total;
}
