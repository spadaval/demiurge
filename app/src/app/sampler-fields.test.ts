import { expect, test } from "bun:test";
import type { BackendKind } from "~/llm/types";
import { type SamplerDraft, samplerText } from "./sampler-fields";

const saved = (base: object, draft: SamplerDraft, kind: BackendKind) =>
  JSON.parse(samplerText(JSON.stringify(base), draft, kind)._unsafeUnwrap());
const problem = (draft: SamplerDraft, kind: BackendKind) =>
  samplerText("{}", draft, kind)._unsafeUnwrapErr();

test("a key with its own field is refused in the JSON, by the kind of server", () => {
  expect(problem({ extra: '{"min_p":0.1}' }, "generic")).toBe(
    "Use the Min P field for min_p.",
  );
  expect(problem({ extra: '{"xtc_threshold":0.1}' }, "llamacpp")).toBe(
    "Use the XTC threshold field for xtc_threshold.",
  );
  // llama.cpp reads both names, so only one of them can be in a request.
  expect(problem({ extra: '{"repetition_penalty":1.1}' }, "llamacpp")).toBe(
    "Use the Repetition penalty field for repetition_penalty.",
  );
  // Other servers have no such field, so JSON is still the way to set it.
  expect(saved({}, { extra: '{"xtc_threshold":0.1}' }, "generic")).toEqual({
    xtc_threshold: 0.1,
  });
});

test("the repetition penalty goes by the name each kind of server reads", () => {
  const draft = {
    "sampler.repeat_penalty": "1.1",
    "sampler.repetition_penalty": "1.2",
  };
  expect(saved({}, draft, "llamacpp")).toEqual({ repeat_penalty: 1.1 });
  expect(saved({}, draft, "openrouter")).toEqual({
    repetition_penalty: 1.2,
  });
  expect(saved({ repetition_penalty: 1.3 }, {}, "llamacpp")).toEqual({
    repeat_penalty: 1.3,
  });
  // Both saved by hand: one is kept, and neither stops another field.
  expect(
    saved(
      { repeat_penalty: 1.1, repetition_penalty: 1.3 },
      { "sampler.top_p": "0.9" },
      "llamacpp",
    ),
  ).toEqual({ repeat_penalty: 1.1, top_p: 0.9 });
});

test("an untouched value outside a field's range is kept and blocks nothing", () => {
  expect(
    saved({ top_k: -1, seed: 7 }, { "sampler.top_p": "0.9" }, "generic"),
  ).toEqual({ top_k: -1, seed: 7, top_p: 0.9 });
});

test("ranges are checked, and an emptied field returns to the server's default", () => {
  expect(problem({ "sampler.top_k": "1.5" }, "generic")).toBe(
    "Use a whole number of 0 or more for Top K.",
  );
  expect(problem({ "sampler.top_p": "2" }, "generic")).toBe(
    "Use a number from 0 to 1 for Top P.",
  );
  expect(saved({ top_p: 0.9 }, { "sampler.top_p": " " }, "generic")).toEqual(
    {},
  );
});
