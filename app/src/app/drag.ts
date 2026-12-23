import { type DragEvent, useRef } from "react";

/** Only accept a drag that started in this list. No document IDs, prose or
 * links are put on the OS clipboard or interpreted from other windows. */
export function useRowDrag<T>(onChange?: (source: T | null) => void) {
  const source = useRef<T | null>(null);
  const hint = useRef<HTMLElement | null>(null);
  const clear = () => {
    if (hint.current) delete hint.current.dataset.drop;
    hint.current = null;
  };
  const finish = () => {
    clear();
    source.current = null;
    onChange?.(null);
  };
  const drag = (item: T) => ({
    draggable: true,
    onDragStart(event: DragEvent<HTMLElement>) {
      event.stopPropagation();
      event.dataTransfer.clearData();
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-demiurge-row", "move");
      source.current = item;
      onChange?.(item);
    },
    onDragEnd: finish,
  });
  const drop = (
    axis: "x" | "y" | "inside",
    move: (item: T, after: boolean) => void,
  ) => {
    const after = (e: DragEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      return axis === "x"
        ? e.clientX > rect.left + rect.width / 2
        : e.clientY > rect.top + rect.height / 2;
    };
    return {
      onDragOver(e: DragEvent<HTMLElement>) {
        if (source.current === null) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        if (hint.current !== e.currentTarget) clear();
        hint.current = e.currentTarget;
        hint.current.dataset.drop =
          axis === "inside" ? axis : after(e) ? "after" : "before";
      },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (
          e.currentTarget === hint.current &&
          !(
            e.relatedTarget instanceof Node &&
            e.currentTarget.contains(e.relatedTarget)
          )
        )
          clear();
      },
      onDrop(e: DragEvent<HTMLElement>) {
        const item = source.current;
        if (item === null) return;
        e.preventDefault();
        e.stopPropagation();
        finish();
        move(item, after(e));
      },
    };
  };
  /** For a tree, where what a row accepts depends on what is dragged. */
  const dropOn = (
    /** `at` is how far down the row the pointer is, from 0 to 1. */
    resolve: (
      item: T,
      at: number,
    ) => { hint: "before" | "after" | "inside"; run(): void } | null,
  ) => {
    const found = (e: DragEvent<HTMLElement>) => {
      if (source.current === null) return null;
      const rect = e.currentTarget.getBoundingClientRect();
      return resolve(
        source.current,
        rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0,
      );
    };
    return {
      onDragOver(e: DragEvent<HTMLElement>) {
        const target = found(e);
        if (hint.current !== e.currentTarget || !target) clear();
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        hint.current = e.currentTarget;
        hint.current.dataset.drop = target.hint;
      },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (
          e.currentTarget === hint.current &&
          !(
            e.relatedTarget instanceof Node &&
            e.currentTarget.contains(e.relatedTarget)
          )
        )
          clear();
      },
      onDrop(e: DragEvent<HTMLElement>) {
        const target = found(e);
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        finish();
        target.run();
      },
    };
  };
  return { drag, drop, dropOn };
}

/** The target slot after the source has been removed. */
export function dropIndex(from: number, target: number, after: boolean) {
  return target + Number(after) - Number(from < target);
}
