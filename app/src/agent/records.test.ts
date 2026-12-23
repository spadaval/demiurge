import { expect, test } from "bun:test";
import type { StoredAgentRecord } from "../storage/types";
import { readSession, sessionRecordId } from "./records";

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
