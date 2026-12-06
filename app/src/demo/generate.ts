/**
 * Drives generation in the demo for screenshots, as the writer would:
 * `?demo&generate=request` puts the caret at the end of the scene's first
 * paragraph and presses Prompt, leaving the request slip open;
 * `?demo&generate=send` (with `&stall`, caught mid-stream) also presses
 * Send. Loaded only with `?demo&generate`.
 */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function find(selector: string): Promise<HTMLElement> {
  for (let i = 0; i < 200; i++) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found && !found.matches("[aria-disabled=true]")) return found;
    await wait(25);
  }
  throw new Error(`the demo has no ${selector}`);
}

/** Puts the caret at the end of the first paragraph of `prose`. */
export function caretAtEnd(prose: HTMLElement, selector = "p"): HTMLElement {
  const block = prose.querySelector<HTMLElement>(selector);
  if (!block) throw new Error(`the prose has no ${selector}`);
  prose.focus();
  const range = document.createRange();
  range.selectNodeContents(block);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return block;
}

export async function driveGeneration(mode: string): Promise<void> {
  caretAtEnd(await find(".prose"));
  (
    await find(".inline-generate[data-visible=true] .inline-generate-prompt")
  ).click();
  const send = await find(".request-slip .context-viewer-send");
  if (mode === "send") send.click();
}
