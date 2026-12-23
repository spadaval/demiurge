/** How long the page takes to show something, for the trial scripts. */
export const frame = () =>
  new Promise((resolve) => requestAnimationFrame(resolve));

/** Milliseconds from `start` until the page shows what `ready` finds. */
export async function timed(start: () => void, ready: () => boolean) {
  const from = performance.now();
  start();
  while (!ready()) {
    if (performance.now() - from > 20_000) throw new Error("never shown");
    await frame();
  }
  // Shown means painted, not only in the document.
  await frame();
  await frame();
  return Math.round(performance.now() - from);
}
