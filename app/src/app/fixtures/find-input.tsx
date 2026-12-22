import "../../test/happy-dom";
import assert from "node:assert/strict";

// Select native Slate input support before importing the editor, independently
// of other suites. Simulate only the DOM insertion happy-dom cannot perform.
Object.defineProperty(InputEvent.prototype, "getTargetRanges", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(navigator, "userAgent", {
  configurable: true,
  value:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/132.0.0.0 Safari/537.36",
});
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createMemoryHistory, RouterProvider } = await import(
  "@tanstack/react-router"
);
const { okAsync } = await import("neverthrow");
const { NodeApi } = await import("platejs");
const { IS_NODE_MAP_DIRTY } = await import("slate-dom");
const { createMemoryStorage } = await import("../../storage/memory");
const { createStorageConnection } = await import("../../workspace/connection");
const { createWorkspace } = await import("../../workspace/workspace");
const { createAppServices } = await import("../services");
const { createLayerSource } = await import("../layers");
const { createAppRouter } = await import("../router");
const { AppProviders } = await import("../hooks");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Rapid browser selections may precede Slate's throttled selectionchange.
const block = (event: Event) => event.stopImmediatePropagation();
document.addEventListener("selectionchange", block, true);
const original = "Copper bells rang.";
const content = () => [
  { type: "p", id: "prose", children: [{ text: original }] },
];
const storage = createMemoryStorage();
(
  await storage.documents.save({
    id: "doc",
    title: "Copper",
    content: content(),
    updatedAt: 1,
  })
)._unsafeUnwrap();
const connected = { ...storage, close() {} };
const keyValue = () => ({ getItem: () => null, setItem: () => {} });
const workspace = createWorkspace({
  worldId: "find-native",
  connection: createStorageConnection(connected, () => okAsync(connected)),
  readOnly: false,
  tabStore: keyValue(),
  schedule: () => () => {},
});
const services = await createAppServices({
  workspace,
  keyValue: keyValue(),
  layerSource: createLayerSource(),
  environment: {
    role: "writer",
    storage: "indexeddb",
    persistence: "granted",
    worldName: null,
  },
});
const router = createAppRouter(
  workspace,
  createMemoryHistory({ initialEntries: ["/doc/doc"] }),
);
const view = document.createElement("div");
document.body.append(view);
const root = createRoot(view);
await act(async () =>
  root.render(
    <AppProviders services={services}>
      <RouterProvider router={router} />
    </AppProviders>,
  ),
);
function required<T>(value: T | null | undefined): T {
  assert(value != null);
  return value;
}
const editor = required(workspace.session("doc")).editor;
// Plate enhances the same editor object used as slate-dom's map key.
const slateKey = editor as unknown as Parameters<
  typeof IS_NODE_MAP_DIRTY.get
>[0];
const field = required(
  view.querySelector<HTMLElement>('[data-slate-editor="true"]'),
);
const selection = required(document.getSelection());
const point = (offset: number) => ({ path: [0, 0], offset });
function domSelect(anchor: number, focus: number) {
  const [node] = required(editor.api.toDOMPoint(point(0)));
  selection.setBaseAndExtent(node, anchor, node, focus);
}
function key(target: HTMLElement, value: string, ctrlKey = false) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: value,
      ctrlKey,
      bubbles: true,
      cancelable: true,
    }),
  );
}
function type(data: string) {
  const input = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    inputType: "insertText",
    data,
  });
  Object.defineProperty(input, "getTargetRanges", {
    value: () => [selection.getRangeAt(0).cloneRange()],
  });
  field.dispatchEvent(input);
  if (!input.defaultPrevented) {
    assert(selection.isCollapsed);
    const node = selection.anchorNode;
    assert(node instanceof Text);
    const offset = selection.anchorOffset;
    node.insertData(offset, data);
    selection.collapse(node, offset + data.length);
    field.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data }),
    );
  }
}
for (const width of [320, 860, 1400]) {
  await act(async () => {
    (
      window as unknown as {
        happyDOM: { setViewport(s: { width: number; height: number }): void };
      }
    ).happyDOM.setViewport({ width, height: 900 });
  });
  for (const changed of ["unchanged", "moved", "cleared"])
    for (const established of [false, true])
      for (const [anchor, focus] of [
        [0, 6],
        [6, 0],
        [4, 4],
      ] as const) {
        await act(async () => {
          editor.tf.withoutSaving(() => editor.tf.setValue(content()));
          editor.tf.select(point(12));
          field.blur();
        });
        if (established) await act(async () => field.focus());
        await act(async () => {
          if (!established) field.focus();
          domSelect(anchor, focus);
          key(field, "k", true);
        });
        const query = required(
          view.querySelector<HTMLInputElement>(".find-query input"),
        );
        assert.equal(document.activeElement, query);
        if (changed !== "unchanged") {
          await act(async () => {
            if (changed === "cleared") editor.tf.deselect();
            else editor.tf.select(point(12));
            selection.removeAllRanges();
          });
          assert(!IS_NODE_MAP_DIRTY.get(slateKey));
        }
        await act(async () => {
          key(query, "Escape");
          assert.equal(document.activeElement, field);
          assert.equal(
            selection.anchorOffset,
            anchor,
            `${width} ${established}: anchor`,
          );
          assert.equal(
            selection.focusOffset,
            focus,
            `${width} ${established}: focus`,
          );
          assert.deepEqual(editor.selection, {
            anchor: point(anchor),
            focus: point(focus),
          });
          assert.equal(NodeApi.string(editor), original);
          type("X");
        });
        const start = Math.min(anchor, focus),
          end = Math.max(anchor, focus);
        assert.equal(
          NodeApi.string(editor),
          `${original.slice(0, start)}X${original.slice(end)}`,
        );
      }
}
// The DOM map still reflects the prior text during a native edit's render.
// Find must keep Slate's newer range and text rather than import stale DOM.
await act(async () => {
  editor.tf.withoutSaving(() => editor.tf.setValue(content()));
  field.focus();
  editor.tf.select(point(7));
});
await act(async () => {
  editor.tf.insertText("Y");
  key(field, "k", true);
});
const query = required(
  view.querySelector<HTMLInputElement>(".find-query input"),
);
await act(async () => {
  key(query, "Escape");
  type("Z");
});
assert.equal(NodeApi.string(editor), "Copper YZbells rang.");

// A text edit while Find is open leaves the DOM stale. Even if selection was
// moved or cleared too, restoration must not convert the new range against
// that stale DOM. The range reference still follows the text operation.
for (const cleared of [false, true]) {
  await act(async () => {
    editor.tf.withoutSaving(() => editor.tf.setValue(content()));
    field.focus();
    editor.tf.select(point(7));
  });
  await act(async () => {
    domSelect(7, 7);
    key(field, "k", true);
  });
  const query = required(
    view.querySelector<HTMLInputElement>(".find-query input"),
  );
  await act(async () => {
    editor.tf.select(point(0));
    editor.tf.insertText("Y");
    if (cleared) editor.tf.deselect();
    assert(IS_NODE_MAP_DIRTY.get(slateKey));
    const toDOMPoint = editor.api.toDOMPoint;
    editor.api.toDOMPoint = () => {
      throw Error("Find converted a range against unrendered text");
    };
    try {
      key(query, "Escape");
      assert.deepEqual(editor.selection, { anchor: point(8), focus: point(8) });
      assert.equal(NodeApi.string(editor), "YCopper bells rang.");
    } finally {
      editor.api.toDOMPoint = toDOMPoint;
    }
  });
  await act(async () => type("Z"));
  assert.equal(NodeApi.string(editor), "YCopper Zbells rang.");
}
await act(async () => root.unmount());
services.writing.dispose();
view.remove();
document.removeEventListener("selectionchange", block, true);
console.log("Find preserves native selection and immediate typing\n");
