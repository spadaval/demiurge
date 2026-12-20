/** Reserved even before sync delivers the owner. Never ordinary prose. */
export const SCRATCHPAD_ID = "demiurge:world-scratchpad";
export const SCRATCHPAD_PURPOSE = "world-scratchpad";
export const isScratchpadId = (id: string | undefined | null) =>
  id === SCRATCHPAD_ID;

export const hasScratchpadPurpose = (record: unknown) =>
  typeof record === "object" &&
  record !== null &&
  Reflect.get(record, "purpose") === SCRATCHPAD_PURPOSE;

/** A second record key would let a late owner evade collision checks. */
export const validScratchpadOwnerKey = (id: string, kind: unknown) =>
  (id === "scratchpad") === (kind === "scratchpad");
