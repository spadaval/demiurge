import { useMemo, useSyncExternalStore } from "react";

const subscribeNothing = () => () => {};

/** Whether `query` matches, following changes. False where unsupported. */
export function useMediaQuery(query: string): boolean {
  const list = useMemo(
    () =>
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia(query)
        : null,
    [query],
  );
  return useSyncExternalStore(
    list
      ? (listener) => {
          list.addEventListener("change", listener);
          return () => list.removeEventListener("change", listener);
        }
      : subscribeNothing,
    () => list?.matches ?? false,
  );
}
