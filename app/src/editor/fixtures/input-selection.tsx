import "../../test/happy-dom";
import assert from "node:assert/strict";

// Supply the browser capability before importing Slate. Each input below
// carries its own static target. Slate's actual native listener handles it;
// this shim supplies no selectionchange or layout. type() supplies only the
// DOM mutation that Slate's native fast path expects before its input event.
Object.defineProperty(InputEvent.prototype, "getTargetRanges", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(navigator, "userAgent", {
  configurable: true,
  value: process.argv.includes("--android")
    ? "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36"
    : "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
});
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Plate, PlateContent, pipeHandler } = await import("platejs/react");
const { IS_ANDROID, NodeApi, RangeApi } = await import("platejs");
const { createDocumentEditor } = await import("../document-editor");
const { IS_COMPOSING } = await import("slate-dom");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Model a browser that has moved its range but has not yet delivered the
// selectionchange event. happy-dom otherwise dispatches that event eagerly.
document.addEventListener(
  "selectionchange",
  (event) => event.stopImmediatePropagation(),
  true,
);

const original = "Copper bells rang.";
const editor = createDocumentEditor([
  { type: "p", id: "prose", children: [{ text: original }] },
]);
if (process.argv.includes("--baseline")) {
  // A negative control removes only this handler, keeping the installed
  // native Slate path and all the other application plugins identical.
  const { InputSelectionPlugin } = await import("../input-selection-plugin");
  const plugin = editor.meta.pluginList.find(
    (p) => p.key === InputSelectionPlugin.key,
  );
  assert(plugin);
  plugin.handlers.onDOMBeforeInput = () => {};
}
if (process.argv.includes("--composition-baseline")) {
  const { InputSelectionPlugin } = await import("../input-selection-plugin");
  const plugin = editor.meta.pluginList.find(
    (p) => p.key === InputSelectionPlugin.key,
  );
  assert(plugin);
  plugin.handlers.onCompositionStart = () => {};
}
if (process.argv.includes("--arrow-baseline")) {
  const { InputSelectionPlugin } = await import("../input-selection-plugin");
  const plugin = editor.meta.pluginList.find(
    (p) => p.key === InputSelectionPlugin.key,
  );
  assert(plugin);
  plugin.handlers.onKeyDown = () => {};
}
const view = document.createElement("div");
document.body.append(view);
const root = createRoot(view);
await act(async () => {
  root.render(
    <Plate editor={editor}>
      <PlateContent />
    </Plate>,
  );
});
function required<T>(value: T | null | undefined): T {
  assert(value !== null && value !== undefined);
  return value;
}
const field = required(view.querySelector<HTMLElement>("[data-slate-editor]"));
const selection = required(document.getSelection());
// Plate exposes the same native Slate object with a different public type.
function composing(value: boolean) {
  IS_COMPOSING.set(
    editor as unknown as Parameters<typeof IS_COMPOSING.set>[0],
    value,
  );
}
const point = (offset: number, path = [0, 0]) => ({ path, offset });

async function reset() {
  await act(async () => {
    editor.tf.withoutSaving(() =>
      editor.tf.setValue([
        { type: "p", id: "prose", children: [{ text: original }] },
      ]),
    );
    editor.history.undos = [];
    editor.history.redos = [];
    field.focus();
    editor.tf.select(point(7));
  });
}
function domSelect(anchor: number, focus = anchor, path = [0, 0]) {
  const [node] = required(editor.api.toDOMPoint(point(anchor, path)));
  assert(node);
  selection.setBaseAndExtent(node, anchor, node, focus);
}
function input(
  data: string,
  options: { inputType?: string; isComposing?: boolean; target?: Range[] } = {},
) {
  const event = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    inputType: options.inputType ?? "insertText",
    data,
    isComposing: options.isComposing ?? false,
  });
  Object.defineProperty(event, "getTargetRanges", {
    value: () => options.target ?? [selection.getRangeAt(0).cloneRange()],
  });
  field.dispatchEvent(event);
  return event;
}
function composition(type: string, data = "") {
  const event = new CompositionEvent(type, { bubbles: true });
  // happy-dom's CompositionEvent constructor omits its data property.
  Object.defineProperty(event, "data", { value: data });
  field.dispatchEvent(event);
}
const WHICH: Readonly<Record<string, number>> = {
  Home: 36,
  ArrowLeft: 37,
  ArrowRight: 39,
  ArrowDown: 40,
};
function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  // Slate matches its hotkeys by this code, which happy-dom leaves out.
  Object.defineProperty(event, "which", { value: WHICH[key] });
  field.dispatchEvent(event);
  return event;
}
function type(data: string) {
  const event = input(data);
  if (!event.defaultPrevented) {
    // happy-dom cannot perform the browser's native insertion. Supply that
    // DOM operation and input event; Slate commits its own deferred edit.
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

if (process.argv.includes("--android")) {
  assert(IS_ANDROID);
  await reset();
  await act(async () => {
    domSelect(0);
    const before = structuredClone(editor.selection);
    pipeHandler(editor, { handlerKey: "onCompositionStart" })?.(
      new CompositionEvent("compositionstart"),
    );
    const event = new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "X",
      cancelable: true,
    });
    Object.defineProperty(event, "getTargetRanges", {
      value: () => [selection.getRangeAt(0).cloneRange()],
    });
    pipeHandler(editor, { handlerKey: "onDOMBeforeInput" })?.(event);
    assert.deepEqual(editor.selection, before);
    assert.equal(NodeApi.string(editor), original);
    assert(!event.defaultPrevented);
  });
  await act(async () => root.unmount());
  view.remove();
  console.log("Android selection stays with its input manager");
  process.exit(0);
}

try {
  for (const expanded of [false, true]) {
    await reset();
    await act(async () => {
      if (expanded) editor.tf.select({ anchor: point(7), focus: point(12) });
    });
    await act(async () => {
      domSelect(0);
      composition("compositionstart");
    });
    assert.equal(
      editor.selection?.anchor.offset,
      0,
      "composition start keeps browser caret",
    );
    assert.equal(
      selection.anchorOffset,
      0,
      "composition render keeps browser caret",
    );
    assert.equal(
      NodeApi.string(editor),
      original,
      "old selection must not delete prose",
    );
    await act(async () => {
      composition("compositionupdate", "う");
    });
    assert(editor.api.isComposing());
    for (const data of ["う", "うみ", "海"]) {
      await act(async () => {
        const before = structuredClone(editor.selection);
        assert(
          !input(data, {
            inputType: "insertCompositionText",
            isComposing: true,
          }).defaultPrevented,
        );
        assert.deepEqual(editor.selection, before);
        // The browser owns composition DOM updates. React's compositionend
        // fallback also reads that change to recover the committed text.
        const node = selection.anchorNode;
        assert(node instanceof Text);
        node.data = data + original;
        selection.collapse(node, data.length);
      });
    }
    await act(async () => {
      composition("compositionend", "海");
    });
    assert(!editor.api.isComposing());
    await act(async () => type("!"));
    assert.equal(NodeApi.string(editor), `海!${original}`);
    await act(async () => editor.tf.undo());
    assert.equal(NodeApi.string(editor), original);
  }

  // Home, End, Ctrl+Home/End, selection extension and collapsed arrows all
  // reduce to these browser ranges. No selectionchange occurs before X.
  for (const [anchor, focus] of [
    [0, 0],
    [18, 18],
    [7, 0],
    [7, 18],
    [6, 6],
    [8, 8],
  ] as const) {
    await reset();
    const start = Math.min(anchor, focus);
    const end = Math.max(anchor, focus);
    await act(async () => {
      domSelect(anchor, focus);
      type("X");
      assert.equal(editor.selection?.anchor.offset, start + 1);
    });
    await act(async () => {
      type("Y");
    });
    assert.equal(
      NodeApi.string(editor),
      `${original.slice(0, start)}XY${original.slice(end)}`,
    );
    assert.deepEqual(editor.history.undos[0]?.selectionBefore, {
      anchor: point(anchor),
      focus: point(focus),
    });
    await act(async () => editor.tf.undo());
    assert.equal(NodeApi.string(editor), original);
    await act(async () => editor.tf.redo());
    assert.equal(
      NodeApi.string(editor),
      `${original.slice(0, start)}XY${original.slice(end)}`,
    );
  }

  // The browser has moved the caret (Home, End, Ctrl+Home, Ctrl+End, or a
  // selection) and Slate has not read it when the arrow comes. The next two
  // characters go where the arrow then leads.
  for (const [anchor, focus, key, ctrlKey, end] of [
    [0, 0, "ArrowRight", false, 1],
    [18, 18, "ArrowLeft", false, 17],
    [0, 0, "ArrowRight", true, 6],
    [18, 18, "ArrowLeft", true, 13],
    [5, 18, "ArrowLeft", false, 5],
    [5, 0, "ArrowRight", false, 5],
  ] as const) {
    await reset();
    await act(async () => {
      domSelect(anchor, focus);
      assert(press(key, { ctrlKey }).defaultPrevented);
      assert.deepEqual(editor.selection?.focus, point(end), `${key} to ${end}`);
    });
    assert(RangeApi.isCollapsed(editor.selection));
    assert.equal(selection.anchorOffset, end, "the browser caret follows");
    await act(async () => type("X"));
    await act(async () => type("Y"));
    assert.equal(
      NodeApi.string(editor),
      `${original.slice(0, end)}XY${original.slice(end)}`,
    );
    await act(async () => editor.tf.undo());
    assert.equal(NodeApi.string(editor), original);
  }

  // Arrows pressed before React renders the first one, as when one is held
  // down: the browser caret still stands where the first one started.
  await reset();
  await act(async () => {
    domSelect(0);
    press("ArrowRight");
    press("ArrowRight");
    press("ArrowRight");
  });
  assert.deepEqual(editor.selection?.anchor, point(3));
  assert.equal(selection.anchorOffset, 3);

  // An arrow right after typing goes on from the typed text.
  await reset();
  await act(async () => {
    domSelect(0);
    type("1");
    press("ArrowRight");
  });
  assert.deepEqual(editor.selection?.anchor, point(2));

  // The browser moves the caret itself for these, and composition owns it.
  for (const [key, init] of [
    ["ArrowRight", { shiftKey: true }],
    ["ArrowDown", {}],
    ["Home", {}],
    ["ArrowRight", { isComposing: true }],
  ] as const) {
    await reset();
    await act(async () => {
      composing("isComposing" in init);
      domSelect(0);
      press(key, init);
      assert.equal(editor.selection?.anchor.offset, 7, key);
      composing(false);
    });
  }

  // One React batch keeps the DOM at the previous edit until act returns.
  // The next input must use the range Slate has already advanced.
  await reset();
  await act(async () => {
    domSelect(7);
    type("1");
    type("2");
    type("3");
  });
  assert.equal(NodeApi.string(editor), "Copper 123bells rang.");
  assert.deepEqual(editor.selection?.anchor, point(10));

  await reset();
  await act(async () => {
    domSelect(0);
    type("X");
    type("!");
  });
  assert.equal(NodeApi.string(editor), "X!Copper bells rang.");
  assert.deepEqual(editor.selection?.anchor, point(2));

  await reset();
  await act(async () => {
    domSelect(7);
    input("", { inputType: "deleteContentBackward" });
    type("X");
  });
  assert.equal(NodeApi.string(editor), "CopperXbells rang.");
  assert.deepEqual(editor.selection?.anchor, point(7));

  for (const composingNext of [false, true]) {
    await reset();
    await act(async () => {
      domSelect(7);
      input("", { inputType: "insertParagraph" });
      if (composingNext) composition("compositionstart");
      else type("X");
    });
    assert.deepEqual(
      editor.children.map((block) => NodeApi.string(block)),
      ["Copper ", composingNext ? "bells rang." : "Xbells rang."],
    );
    assert.deepEqual(
      editor.selection?.anchor,
      point(composingNext ? 0 : 1, [1, 0]),
    );
    if (composingNext) await act(async () => composition("compositionend"));
  }

  // A target different from the visible caret belongs to the browser (for
  // example an extension replacing a word). Slate must restore that caret.
  for (const inputType of ["insertText", "insertReplacementText"]) {
    await reset();
    await act(async () => {
      domSelect(7);
      const [node] = required(editor.api.toDOMPoint(point(0)));
      const target = document.createRange();
      target.setStart(node, 0);
      target.setEnd(node, 6);
      input("Brass", { inputType, target: [target] });
    });
    assert.equal(NodeApi.string(editor), "Brass bells rang.");
    assert.equal(editor.selection?.anchor.offset, 6);
  }

  for (const inputType of ["insertCompositionText", "deleteCompositionText"]) {
    await reset();
    await act(async () => {
      // The DOM shim does not run an IME. Establish Slate's composition
      // state explicitly, then send its real native composition input.
      composing(true);
      assert(editor.api.isComposing());
      domSelect(0);
      const prior = structuredClone(editor.selection);
      assert(!input("あ", { inputType, isComposing: true }).defaultPrevented);
      assert.deepEqual(editor.selection, prior);
      assert.equal(NodeApi.string(editor), original);
      composing(false);
    });
  }

  // Leave other input types alone, and do not change selection when the
  // browser supplies no target. Observe our hook before Slate handles them.
  for (const inputType of [
    "deleteContentBackward",
    "insertParagraph",
    "insertFromPaste",
    "insertReplacementText",
    "insertText",
  ]) {
    await reset();
    const capture = new InputEvent("beforeinput", {
      inputType,
      data: "XX",
      cancelable: true,
    });
    Object.defineProperty(capture, "getTargetRanges", { value: () => [] });
    await act(async () => {
      domSelect(0);
      pipeHandler(editor, { handlerKey: "onDOMBeforeInput" })?.(capture);
      assert.equal(editor.selection?.anchor.offset, 7);
      assert(!capture.defaultPrevented);
    });
  }

  for (const guard of [
    "event composing",
    "editor composing",
    "uncancelable",
    "prevented",
    "multiple targets",
    "different target",
    "no target API",
    "outside editor",
  ]) {
    await reset();
    await act(async () => {
      domSelect(0);
      const current = selection.getRangeAt(0).cloneRange();
      const event = new InputEvent("beforeinput", {
        inputType: "insertText",
        data: "X",
        cancelable: guard !== "uncancelable",
        isComposing: guard === "event composing",
      });
      if (guard === "editor composing") composing(true);
      if (guard === "prevented") event.preventDefault();
      if (guard === "different target") current.setEnd(current.endContainer, 6);
      Object.defineProperty(event, "getTargetRanges", {
        value:
          guard === "no target API"
            ? undefined
            : () =>
                guard === "multiple targets" ? [current, current] : [current],
      });
      const outside = document.createElement("p");
      if (guard === "outside editor") {
        outside.textContent = "Other writing";
        document.body.append(outside);
        assert(outside.firstChild);
        selection.collapse(outside.firstChild, 0);
      }
      const before = structuredClone(editor.selection);
      pipeHandler(editor, { handlerKey: "onDOMBeforeInput" })?.(event);
      assert.deepEqual(editor.selection, before, guard);
      assert.equal(NodeApi.string(editor), original);
      assert.equal(event.defaultPrevented, guard === "prevented");
      composing(false);
      outside.remove();
    });
  }

  await reset();
  await act(async () => {
    domSelect(0);
    type("X");
  });
  await act(async () => {
    domSelect(0);
    type("Y");
  });
  assert.equal(NodeApi.string(editor), "YXCopper bells rang.");

  // Typing within an existing link keeps its target and normal history.
  await act(async () => {
    editor.tf.withoutSaving(() =>
      editor.tf.setValue([
        {
          type: "p",
          id: "link",
          children: [
            { text: "" },
            {
              type: "a",
              url: "https://example.com",
              children: [{ text: "Copper" }],
            },
            { text: " bells" },
          ],
        },
      ]),
    );
    editor.history.undos = [];
    editor.history.redos = [];
    editor.tf.select(point(4, [0, 1, 0]));
  });
  await act(async () => {
    domSelect(1, 1, [0, 1, 0]);
    input("XX");
  });
  assert.equal(NodeApi.string(editor), "CXXopper bells");
  assert.equal(editor.api.node([0, 1])?.[0].url, "https://example.com");
  assert(RangeApi.isCollapsed(editor.selection));
  await act(async () => editor.tf.undo());
  assert.equal(NodeApi.string(editor), "Copper bells");
} finally {
  await act(async () => root.unmount());
  view.remove();
}
console.log("Native input selection regressions passed");
