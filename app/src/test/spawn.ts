/**
 * Time allowed for a test that starts a child process.
 *
 * A child takes about half a second alone. While other checks run on the
 * same machine it has taken more than bun's default of five seconds, and the
 * test then failed although nothing was wrong.
 */
export const SPAWN_TIMEOUT_MS = 30_000;
