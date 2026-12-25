import { expect, test } from "bun:test";
import type { StoredAgentRecord } from "../storage/types";
import { readSession, sessionRecordId } from "./records";

test("a session about something its version doesn't know, or with a run about something else, isn't read", () => {
  const scratchpad = (choice: string, excerpt: string) => ({
    kind: "scratchpad",
    choice,
    excerpt,
  });
  const about = scratchpad("selection", "The lamp");
  const read = (version: number, run = about) =>
    readSession({
      id: sessionRecordId("s"),
      sessionId: "s",
      kind: "session",
      updatedAt: 1,
      data: {
        version,
        id: "s",
        role: "plan",
        scope: about,
        messages: [],
        runs: [{ index: 1, message: "Why?", context: { scope: run } }],
        next: "user",
        systemPrompt: "Plan.",
        steps: 0,
      },
    });
  expect(read(2).isOk()).toBe(true);
  expect(read(1).isErr()).toBe(true);
  expect(read(2, scratchpad("whole", "Another")).isErr()).toBe(true);
});

test("a session saved with an output limit is read without it", () => {
  const record: StoredAgentRecord = {
    id: sessionRecordId("s"),
    sessionId: "s",
    kind: "session",
    updatedAt: 1,
    data: {
      version: 1,
      id: "s",
      role: "plan",
      scope: { kind: "world" },
      messages: [],
      runs: [],
      next: "user",
      systemPrompt: "Plan.",
      steps: 0,
      sampler: { temperature: 0.7, max_tokens: 400 },
    },
  };
  expect(readSession(record)._unsafeUnwrap().sampler).toEqual({
    temperature: 0.7,
  });
});
