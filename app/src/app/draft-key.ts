import type { ArticleRef } from "~/story/commands";

declare const draftKey: unique symbol;
/** In-memory field identity. Durable IDs must enter through a constructor. */
export type DraftKey = string & { readonly [draftKey]: true };

// Encode every identity, including documents whose imported ID already looks
// like an encoded key. No prefix is reserved in a world file's durable IDs.
export const documentDraftKey = (id: string): DraftKey =>
  JSON.stringify(["document", id]) as DraftKey;
export const articleDraftKey = (subject: ArticleRef): DraftKey =>
  JSON.stringify(["article", subject.kind, subject.id]) as DraftKey;
