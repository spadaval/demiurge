import type { BackendProfile } from "../src/llm/types";

const router = "https://openrouter.ai/api/v1";
const primary = "deepseek/deepseek-v4.1-flash-1214-uncensored";

export function profiles() {
  const {
    DEMIURGE_EVAL_API_KEY: apiKey,
    DEMIURGE_EVAL_BASE_URL: baseUrl = router,
    DEMIURGE_EVAL_MODEL: model = primary,
    DEMIURGE_EVAL_SECONDARY_MODEL: secondary,
    DEMIURGE_EVAL_LOCAL_URL: local,
  } = process.env;
  const all: BackendProfile[] = [];
  if (apiKey) {
    const hosted: BackendProfile = {
      name: "primary",
      kind:
        new URL(baseUrl).hostname === "openrouter.ai"
          ? "openrouter"
          : "generic",
      baseUrl,
      apiKey,
      model,
      sampler: { temperature: 0 },
    };
    all.push(hosted);
    if (secondary) all.push({ ...hosted, name: "secondary", model: secondary });
  }
  if (local)
    all.push({
      name: "local",
      kind: "llamacpp",
      baseUrl: local,
      sampler: { temperature: 0 },
    });
  if (!all.length)
    throw new Error(
      "Set DEMIURGE_EVAL_API_KEY or DEMIURGE_EVAL_LOCAL_URL for live trials.",
    );
  return all;
}

export function positive(value: string) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0)
    throw new Error("Use positive finite prices and limits.");
  return number;
}
