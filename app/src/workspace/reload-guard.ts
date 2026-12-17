import { createContext, useContext, useLayoutEffect } from "react";

/** Editors can also run outside the workspace, without an update action. */
type Register = (check: () => string | null) => () => void;
export const ReloadGuards = createContext<Register | null>(null);

/** A live check lets an independent editor inspect its tree only on reload. */
export function useReloadGuard(reason: string | null | (() => string | null)) {
  const register = useContext(ReloadGuards);
  useLayoutEffect(() => {
    if (reason !== null && register)
      return register(typeof reason === "function" ? reason : () => reason);
  }, [register, reason]);
}
