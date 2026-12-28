import { expect, test } from "bun:test";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { proseMoved, useProseMoves } from "./prose-moves";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Overlay({ measure }: { measure: () => void }) {
  const anchor = useRef<HTMLDivElement>(null);
  useProseMoves(anchor, measure);
  return <div ref={anchor} />;
}
const page = (measure: () => void) => (
  <div className="sheet">
    <div className="prose" />
    <Overlay measure={measure} />
  </div>
);

test("an overlay is placed again when told that paragraphs moved", () => {
  const seen: string[] = [];
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(page(() => seen.push("first"))));
  const sheet = container.querySelector(".sheet");
  seen.length = 0;
  proseMoved(sheet);
  expect(seen).toEqual(["first"]);

  // With what it knows by then, and not after it is gone.
  act(() => root.render(page(() => seen.push("second"))));
  proseMoved(sheet);
  expect(seen).toEqual(["first", "second"]);
  act(() => root.unmount());
  proseMoved(sheet);
  expect(seen).toEqual(["first", "second"]);
});
