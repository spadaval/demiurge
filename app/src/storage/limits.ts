/** Bounds that writers keep to, so that every record can be stored and sent. */

/** Longest record key. */
export const MAX_KEY_LENGTH = 1024;
/**
 * Largest record, as UTF-8 bytes of JSON, that an agent's proposal may make.
 * Sync splits larger records (`sync/protocol.ts`), so nothing else needs it.
 */
export const MAX_RECORD_BYTES = 1_900_000;
/** World IDs are path segments, so they are kept to a safe alphabet. */
export const WORLD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
