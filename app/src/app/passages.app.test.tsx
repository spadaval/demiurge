/**
 * Component integration tests for `<Passages session={session} />`:
 * verifies mounting standalone with only a `DocumentSession` (for both scenes
 * and World Wiki articles), collapsible beats & anchored prose, reordering
 * beats with prose + undo, branching selections/passages, editing alternatives,
 * switching/restoring original, live updates from `offerRewriteAlternative`,
 * and reload persistence through `StorageAdapter` without `localStorage`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { canonicalize } from "~/content/canonicalize";
import { projectProse } from "~/content/projections";
import type { TopBlock } from "~/content/schema";
import { createMemoryStorage } from "~/storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StoredDocument,
} from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import {
  type DocumentSession,
  openDocumentSession,
} from "~/workspace/document-session";
import { offerRewriteAlternative, Passages } from "./passages";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  container = undefined;
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));

async function openTestSession(
  storage: StorageAdapter,
  documentId: string,
  content: TopBlock[],
): Promise<DocumentSession> {
  const existing = await storage.documents.load(documentId);
  if (existing.isErr()) {
    const doc: StoredDocument = {
      id: documentId,
      title: "Test Document",
      content: structuredClone(content) as unknown as JsonValue,
      updatedAt: 100,
    };
    (await storage.documents.save(doc))._unsafeUnwrap();
  }
  const connection = createStorageConnection(storage, () =>
    errAsync({
      kind: "failure",
      operation: "open",
      message: "no reopen",
      cause: null,
    }),
  );
  return (
    await openDocumentSession(documentId, {
      connection,
      readOnly: false,
      now: () => 2000,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    })
  )._unsafeUnwrap();
}

async function mountPassages(session: DocumentSession): Promise<HTMLElement> {
  act(() => root?.unmount());
  container?.remove();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<Passages session={session} />);
  });
  await settle();
  return container;
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function clickButton(rootEl: HTMLElement, label: string | RegExp) {
  const buttons = [...rootEl.querySelectorAll<HTMLButtonElement>("button")];
  const match = buttons.find((btn) => {
    const text = btn.textContent?.trim() ?? "";
    const aria = btn.getAttribute("aria-label") ?? "";
    return typeof label === "string"
      ? text === label || aria === label
      : label.test(text) || label.test(aria);
  });
  if (!match) {
    throw new Error(
      `Button "${String(label)}" not found. Available: ${buttons.map((b) => JSON.stringify(b.textContent?.trim())).join(", ")}`,
    );
  }
  match.click();
}

function liveIds(session: DocumentSession): string[] {
  return session.editor.children.map((n) => String((n as { id?: unknown }).id));
}

function liveProse(session: DocumentSession): string {
  return projectProse(canonicalize(session.editor.children))._unsafeUnwrap()
    .text;
}

const DOC_BLOCKS: TopBlock[] = [
  {
    type: "p",
    id: "b1",
    children: [
      { text: "The ferryman " },
      { text: "counted silver", italic: true },
      { text: " under the eaves." },
    ],
  },
  {
    type: "p",
    id: "b2",
    children: [{ text: "Nobody spoke of the missing ledger." }],
  },
];

describe("<Passages session={session} /> UI", () => {
  test("creates beats with full metadata, collapses/expands with anchored prose, reorders with prose, and persists across reload", async () => {
    const storage = createMemoryStorage();
    const session = await openTestSession(storage, "scene-1", DOC_BLOCKS);
    const view = await mountPassages(session);

    // Optional & quiet by default: sections collapsed, zero annotation records written.
    expect(view.querySelector(".passages-section")).toBeNull();
    expect(
      (await storage.annotations.listForDocument("scene-1"))._unsafeUnwrap(),
    ).toEqual([]);

    // Select b1 and create Beat 1 via the UI form
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    await settle();

    await act(async () => {
      clickButton(view, "+ Beat");
    });
    const nameInput = view.querySelector<HTMLInputElement>("#beat-name-create");
    const summaryInput = view.querySelector<HTMLTextAreaElement>(
      "#beat-summary-create",
    );
    const purposeInput = view.querySelector<HTMLInputElement>(
      "#beat-purpose-create",
    );
    const learnsInput = view.querySelector<HTMLTextAreaElement>(
      "#beat-learns-create",
    );
    const holdsInput =
      view.querySelector<HTMLTextAreaElement>("#beat-holds-create");
    expect(nameInput).not.toBeNull();
    await act(async () => {
      setNativeValue(nameInput as HTMLInputElement, "Toll at the eaves");
      setNativeValue(
        summaryInput as HTMLTextAreaElement,
        "Ferryman takes payment before departure.",
      );
      setNativeValue(purposeInput as HTMLInputElement, "Show his quiet greed.");
      setNativeValue(
        learnsInput as HTMLTextAreaElement,
        "Passage costs silver, not copper.",
      );
      setNativeValue(
        holdsInput as HTMLTextAreaElement,
        "He already sold their route.",
      );
    });
    await act(async () => {
      view
        .querySelector<HTMLFormElement>(".passages-form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    await settle();

    // Beat 1 is expanded and displays its metadata + formatted anchored prose
    expect(view.textContent).toContain("Toll at the eaves");
    expect(view.textContent).toContain("Show his quiet greed.");
    expect(view.textContent).toContain("He already sold their route.");
    expect(view.querySelector(".passages-excerpt em")?.textContent).toBe(
      "counted silver",
    );

    // Select b2 and add Beat 2
    session.editor.tf.select({ path: [1, 0], offset: 0 });
    await settle();
    await act(async () => {
      clickButton(view, "+ Add beat");
    });
    await act(async () => {
      setNativeValue(
        view.querySelector<HTMLInputElement>(
          "#beat-name-create",
        ) as HTMLInputElement,
        "The silent ledger",
      );
    });
    await act(async () => {
      view
        .querySelector<HTMLFormElement>(".passages-form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    await settle();

    // Collapse all hides beat bodies; expand all brings them back
    await act(async () => {
      clickButton(view, "Collapse all");
    });
    expect(view.querySelector(".passages-beat-body")).toBeNull();

    await act(async () => {
      clickButton(view, "Expand all");
    });
    expect(view.querySelectorAll(".passages-beat-body")).toHaveLength(2);

    // Reorder Beat 2 up -> moves prose b2 ahead of b1
    await act(async () => {
      clickButton(view, "Move beat The silent ledger up");
    });
    await settle();
    expect(liveIds(session)).toEqual(["b2", "b1"]);

    // Undo restores prose AND beat order in the UI
    await act(async () => {
      session.editor.tf.undo();
    });
    await settle();
    expect(liveIds(session)).toEqual(["b1", "b2"]);
    const beatNames = [...view.querySelectorAll(".passages-beat-name")].map(
      (el) => el.textContent,
    );
    expect(beatNames).toEqual(["Toll at the eaves", "The silent ledger"]);

    // Reload a fresh session and remount <Passages>
    await session.flush();
    session.dispose();
    const reloaded = await openTestSession(storage, "scene-1", DOC_BLOCKS);
    const reloadedView = await mountPassages(reloaded);

    // Toggle Beats open and confirm reloaded beats and count
    expect(reloadedView.textContent).toContain("· 2");
    await act(async () => {
      clickButton(reloadedView, /Beats/);
    });
    expect(reloadedView.textContent).toContain("Toll at the eaves");
    expect(reloadedView.textContent).toContain("The silent ledger");
  });

  test("branches prose, receives live offered rewrites, switches and restores original without localStorage", async () => {
    const storage = createMemoryStorage();
    const session = await openTestSession(storage, "article-1", DOC_BLOCKS);
    const view = await mountPassages(session);

    // Offer a generated rewrite via the exported helper while mounted
    await act(async () => {
      (
        await offerRewriteAlternative(session, {
          target: { kind: "blocks", blockIds: ["b2"] },
          text: "No one dared mention **the vanished ledger**.",
          model: "prose-v2",
          prompt: "Sharper phrasing",
        })
      )._unsafeUnwrap();
    });
    await settle();

    // Alternatives section opens automatically and displays preserved Original + offered rewrite
    expect(view.textContent).toContain("Original");
    expect(view.textContent).toContain("Preserved");
    expect(view.textContent).toContain("AI rewrite · prose-v2");
    expect(view.textContent).toContain("Model · prose-v2");
    // Active prose is still Original until switched
    expect(liveProse(session)).toContain("Nobody spoke of the missing ledger.");
    expect(liveProse(session)).not.toContain("vanished ledger");

    // Click Switch to activate the offered rewrite
    await act(async () => {
      clickButton(view, "Switch");
    });
    await settle();
    expect(liveProse(session)).toContain(
      "No one dared mention the vanished ledger.",
    );
    expect(liveProse(session)).not.toContain("missing ledger");

    // Click Restore original to bring back original text cleanly
    await act(async () => {
      clickButton(view, "Restore original");
    });
    await settle();
    expect(liveProse(session)).toContain("Nobody spoke of the missing ledger.");
    expect(liveProse(session)).not.toContain("vanished ledger");

    // Edit the inactive alternative independently via the UI editor (rename + save)
    await act(async () => {
      clickButton(view, "Edit");
    });
    await settle();
    const labelInput = view.querySelector<HTMLInputElement>(
      'input[aria-label="Alternative label"]',
    );
    expect(labelInput).not.toBeNull();
    await act(async () => {
      setNativeValue(labelInput as HTMLInputElement, "Tense revision");
    });
    await act(async () => {
      clickButton(view, "Save alternative");
    });
    await settle();
    expect(view.textContent).toContain("Tense revision");
    // Original prose in the manuscript remained untouched while editing the inactive alternative
    expect(liveProse(session)).toContain("Nobody spoke of the missing ledger.");
  });
});

for (const kind of ["blocks", "inline"] as const) {
  test(`the ${kind} version editor starts from live prose and preserves its own draft during a concurrent edit`, async () => {
    const storage = createMemoryStorage();
    const session = await openTestSession(storage, "editor", DOC_BLOCKS);
    const view = await mountPassages(session);
    await act(async () => {
      (
        await offerRewriteAlternative(session, {
          target:
            kind === "blocks"
              ? { kind, blockIds: ["b2"] }
              : { kind, blockId: "b2", startOffset: 0, endOffset: 6 },
          text: "Mara",
          activate: true,
        })
      )._unsafeUnwrap();
    });
    const type = async (text: string) =>
      act(async () =>
        session.editor.tf.insertText(text, { at: { path: [1, 0], offset: 4 } }),
      );
    await type(" Jane");
    await act(async () => clickButton(view, "Edit"));
    const surface = view.querySelector(".passages-alt-surface");
    expect(surface?.textContent).toContain("Mara Jane");
    await type(" B.");
    expect(surface?.textContent).toContain("Mara Jane");
    expect(
      view.querySelector(".passages-alt-editor [role=alert]"),
    ).not.toBeNull();
    expect(
      view.querySelector<HTMLButtonElement>(
        ".passages-alt-editor .button-primary",
      )?.disabled,
    ).toBe(true);
    expect(liveProse(session)).toContain("Mara B. Jane");
  });
}
