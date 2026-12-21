import { formatRef, parseRef } from "./refs";
import type { Story } from "./story";
import { TOUCH_KINDS, whatThisTouches } from "./touches";
import { activeStory } from "./trash";

/** Identities a stored answer could disclose. Start at a focused query's
 * roots or, for whole-story reports and text searches, every active owner. */
export function linkedSources(story: Story, roots?: Set<string>): string[] {
  story = activeStory(story);
  const refs = roots ?? new Set<string>();
  if (roots) {
    // Traverse the structured link graph. Text and repeated labels never identify a record.
    for (const text of refs) {
      const ref = parseRef(text);
      if (ref.isErr()) continue;
      const touched = whatThisTouches(story, ref.value);
      if (touched.isOk())
        for (const kind of TOUCH_KINDS)
          for (const t of touched.value.direct[kind])
            refs.add(formatRef(t.ref));
    }
  }
  for (const [kind, records] of [
    ["scene", story.scenes],
    ["actor", story.actors],
    ["object", story.objects],
    ["entity", story.entities],
  ] as const) {
    for (const record of records) {
      if (!roots) refs.add(`${kind}:${record.id}`);
      if (record.documentId !== undefined && refs.has(`${kind}:${record.id}`))
        refs.add(`document:${record.documentId}`);
    }
  }
  return [...refs];
}
