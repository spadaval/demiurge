/**
 * Times the signature interaction in a real browser: toggling a layer draws
 * its marks and notes in place, under 200 ms, with no reflow of the prose.
 * Loaded only with `?demo&measure` (`&split` to measure the scene's pane
 * beside a second pane); `scripts/measure-layers.ts` drives it in headless
 * Chrome and reads `window.__layerMeasure`.
 *
 * It drives what lies over the prose as the writer would: opens `Layers ▾`,
 * toggles each layer in its popover, closes it; puts the caret in a block
 * until the inline Generate next and Prompt show, moves it to another block,
 * and presses Prompt to open the request slip.
 *
 * For each step it records the time from the action to the first frame
 * painted after it (two animation frames: the commit, then the paint), and
 * compares the box of every prose block and the line boxes of every text
 * leaf before and after. Any difference is reflow.
 */
import type { LayerId } from "~/layers/model";
import { caretAtEnd } from "./generate";

export interface StepMeasure {
  /** What was done: a layer toggled, or an overlay shown or moved. */
  readonly step: string;
  /** A layer's toggle, which must paint within 200 ms. */
  readonly layer: LayerId | null;
  readonly turnedOn: boolean | null;
  /** Action to the first painted frame after it, in milliseconds. */
  readonly msToPaint: number;
  /**
   * Largest movement of any block box or text line box, in pixels; null
   * when the boxes can't be compared because their number changed (lines
   * rewrapped). Not `Infinity`: the result crosses CDP as JSON, which
   * turns it into null anyway, and a reader should see why.
   */
  readonly maxShiftPx: number | null;
  readonly blocks: number;
  readonly lineBoxes: number;
  readonly notesShown: number;
  /** How many panes the main area shows side by side. */
  readonly panes: number;
  /** The width of the pane holding the measured prose, in pixels. */
  readonly paneWidth: number;
  /** The width of that pane's gloss column (0 when it has none). */
  readonly glossWidth: number;
  /**
   * With the Layers popover open, whether it and every row label lie inside
   * the pane, where the writer can see them; null while it is closed.
   */
  readonly popoverInPane: boolean | null;
}

declare global {
  interface Window {
    __layerMeasure?: Promise<StepMeasure[]>;
  }
}

const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(test: () => boolean, what: string, timeoutMs = 10_000) {
  const started = performance.now();
  while (!test()) {
    if (performance.now() - started > timeoutMs) {
      throw new Error(`${what} did not happen`);
    }
    await pause(20);
  }
}

/**
 * Every prose block's box and text line box, in the page's scrolled
 * content: bringing the request slip into view scrolls the page, which
 * moves nothing in it.
 */
function geometry(prose: Element): number[] {
  const page = prose.closest(".page");
  const dx = page?.scrollLeft ?? 0;
  const dy = page?.scrollTop ?? 0;
  const numbers: number[] = [];
  const push = (box: DOMRect) =>
    numbers.push(box.left + dx, box.top + dy, box.width, box.height);
  for (const block of prose.querySelectorAll('[data-slate-node="element"]')) {
    push(block.getBoundingClientRect());
  }
  for (const leaf of prose.querySelectorAll("[data-slate-leaf]")) {
    for (const box of leaf.getClientRects()) push(box);
  }
  return numbers;
}

export async function measureLayerToggles(
  doc: Document,
): Promise<StepMeasure[]> {
  const run = async () => {
    await until(
      () => doc.querySelector(".prose [data-anchor]") !== null,
      "the demo scene rendering",
    );
    await doc.fonts.ready;
    await frame();
    await frame();
    const prose = doc.querySelector<HTMLElement>(".prose");
    if (!prose) throw new Error("no prose");
    // Controls and notes are the measured pane's own: with two panes, the
    // other pane's are not the ones under test.
    const pane = prose.closest(".pane") ?? doc;
    const panes = doc.querySelectorAll(".pane").length;
    const paneWidth =
      pane instanceof Element
        ? Math.round(pane.getBoundingClientRect().width)
        : 0;
    const gloss = pane.querySelector(".gloss-column");
    // A gloss column beside the prose (not following it) has its own width.
    const glossWidth =
      gloss &&
      gloss.getBoundingClientRect().left >= prose.getBoundingClientRect().right
        ? Math.round(gloss.getBoundingClientRect().width)
        : 0;
    const find = <T extends Element>(selector: string): T => {
      const found = pane.querySelector<T>(selector);
      if (!found) throw new Error(`no ${selector}`);
      return found;
    };
    const results: StepMeasure[] = [];

    /**
     * Does `act`, waits for `done` (by default, the next painted frame),
     * and records how far the prose moved.
     */
    const step = async (
      name: string,
      act: () => void,
      options: {
        layer?: LayerId;
        turnedOn?: boolean;
        done?: () => boolean;
      } = {},
    ) => {
      const before = geometry(prose);
      const started = performance.now();
      act();
      if (options.done) await until(options.done, name);
      await frame();
      await frame();
      const painted = performance.now();
      const after = geometry(prose);
      const maxShiftPx =
        before.length === after.length
          ? Math.max(
              0,
              ...before.map((value, i) => Math.abs(value - (after[i] ?? 0))),
            )
          : null;
      results.push({
        step: name,
        layer: options.layer ?? null,
        turnedOn: options.turnedOn ?? null,
        msToPaint: Math.round((painted - started) * 10) / 10,
        maxShiftPx,
        blocks: prose.querySelectorAll('[data-slate-node="element"]').length,
        lineBoxes: after.length / 4,
        notesShown: pane.querySelectorAll('.gloss-note[data-visible="true"]')
          .length,
        panes,
        paneWidth,
        glossWidth,
        popoverInPane: popoverInPane(),
      });
      // Let the draw finish before the next step.
      await pause(300);
    };

    const popoverInPane = (): boolean | null => {
      const popover = pane.querySelector(".layers-popover");
      if (!popover || !(pane instanceof Element)) return null;
      const bounds = pane.getBoundingClientRect();
      const inside = (box: DOMRect) =>
        box.left >= bounds.left &&
        box.right <= bounds.right &&
        box.top >= bounds.top;
      return (
        inside(popover.getBoundingClientRect()) &&
        [...popover.querySelectorAll(".layers-row > button")].every((row) =>
          inside(row.getBoundingClientRect()),
        )
      );
    };

    const layersButton = find<HTMLButtonElement>(".layers-button");
    const popoverOpen = () =>
      layersButton.getAttribute("aria-expanded") === "true";
    await step("open Layers", () => layersButton.click(), {
      done: popoverOpen,
    });

    // On one by one, then off in the same order.
    const order: LayerId[] = ["world", "subtext", "time", "notes", "speakers"];
    for (const pass of [0, 1]) {
      for (const layer of order) {
        const button = find<HTMLButtonElement>(
          `.layers-popover [data-layer="${layer}"]`,
        );
        const wasOn = button.getAttribute("aria-pressed") === "true";
        if (pass === 0 ? wasOn : !wasOn) continue;
        await step(`toggle ${layer}`, () => button.click(), {
          layer,
          turnedOn: !wasOn,
        });
      }
    }

    await step("close Layers", () => layersButton.click(), {
      done: () => !popoverOpen(),
    });

    // The inline actions: shown once the caret rests in a block, then
    // following it to another.
    const bar = () =>
      pane.querySelector<HTMLElement>('.inline-generate[data-visible="true"]');
    const blocks = [...prose.querySelectorAll<HTMLElement>("p")];
    const first = blocks[0];
    const later = blocks[Math.min(2, blocks.length - 1)];
    if (!first || !later || first === later) {
      throw new Error("the demo scene needs paragraphs to move between");
    }
    await step("show Generate next · Prompt", () => caretAtEnd(prose), {
      done: () => bar() !== null,
    });
    const movedFrom = bar()?.style.top;
    await step(
      "move Generate next · Prompt",
      () => {
        prose.focus();
        const range = doc.createRange();
        range.selectNodeContents(later);
        range.collapse(false);
        const selection = doc.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      },
      { done: () => bar() !== null && bar()?.style.top !== movedFrom },
    );

    await step(
      "open the request slip (Prompt)",
      () =>
        bar()?.querySelector<HTMLElement>(".inline-generate-prompt")?.click(),
      { done: () => pane.querySelector(".request-slip") !== null },
    );
    return results;
  };
  window.__layerMeasure = run();
  return window.__layerMeasure;
}
