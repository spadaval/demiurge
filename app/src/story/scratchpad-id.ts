/** Reserved even before sync delivers the owner. Never ordinary prose. */
export const SCRATCHPAD_ID = "demiurge:world-scratchpad";
export const SCRATCHPAD_PURPOSE = "world-scratchpad";
export const isScratchpadId = (id: string | undefined | null) =>
  id === SCRATCHPAD_ID;
