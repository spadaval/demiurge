import { describe, expect, test } from "bun:test";
import type { KeyValueStore } from "~/workspace/tabs";
import {
  createProfileStore,
  formOf,
  parseProfile,
  profileFromForm,
  withFallback,
} from "./profile";

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe("backend profile", () => {
  test("is stored per world and read back", () => {
    const keyValue = memory();
    const store = createProfileStore(keyValue, "w1");
    expect(store.get()).toBeNull();
    const profile = profileFromForm(
      { ...formOf(null), apiKey: " sk-1 " },
      null,
      () => "p1",
    )._unsafeUnwrap();
    expect(profile).toMatchObject({ name: "p1", label: "Local model" });
    // Saving again keeps the identifier, whatever the label becomes.
    expect(
      profileFromForm(
        { ...formOf(profile), name: "Renamed" },
        profile,
      )._unsafeUnwrap(),
    ).toMatchObject({ name: "p1", label: "Renamed", apiKey: "sk-1" });
    store.save(profile)._unsafeUnwrap();
    expect(store.get()).toEqual(profile);
    expect(createProfileStore(keyValue, "w1").get()).toEqual(profile);
    expect(createProfileStore(keyValue, "w2").get()).toBeNull();
    expect(profile.apiKey).toBe("sk-1");
  });

  test("anything unreadable counts as not set up", () => {
    const key = "worldcrafter:w1:backend-profile";
    for (const stored of ["{", "null", '{"name":"x"}', "[1]"]) {
      expect(createProfileStore(memory({ [key]: stored }), "w1").get()).toBe(
        null,
      );
    }
    expect(
      parseProfile({
        name: "x",
        kind: "openrouter",
        baseUrl: "https://a/v1",
        sampler: {},
      }),
    ).toEqual({
      name: "x",
      kind: "openrouter",
      baseUrl: "https://a/v1",
      sampler: {},
    });
    expect(
      parseProfile({ name: "x", kind: "other", baseUrl: "u", sampler: {} }),
    ).toBeNull();
  });

  test("a refused write is reported, and the profile isn't changed", () => {
    const keyValue: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    const store = createProfileStore(keyValue, "w1");
    const profile = profileFromForm(formOf(null), null)._unsafeUnwrap();
    expect(store.save(profile)._unsafeUnwrapErr()).toContain("quota");
    expect(store.get()).toBeNull();
  });

  test("the form says what is wrong with it", () => {
    const form = formOf(null);
    expect(
      profileFromForm({ ...form, name: " " }, null)._unsafeUnwrapErr(),
    ).toContain("name");
    expect(
      profileFromForm(
        { ...form, baseUrl: "ftp://x/v1" },
        null,
      )._unsafeUnwrapErr(),
    ).toContain("http://");
    expect(
      profileFromForm({ ...form, sampler: "[]" }, null)._unsafeUnwrapErr(),
    ).toContain("JSON object");
    expect(
      profileFromForm(
        { ...form, baseUrl: "http://h:1/v1//", model: " " },
        null,
        () => "p2",
      )._unsafeUnwrap(),
    ).toEqual({
      name: "p2",
      label: form.name,
      kind: form.kind,
      baseUrl: "http://h:1/v1",
      sampler: { temperature: 0.8, max_tokens: 400 },
    });
  });

  test("a proxied profile keeps no key and needs an https server", () => {
    const form = { ...formOf(null), apiKey: "sk-secret", proxied: true };
    expect(profileFromForm(form, null)._unsafeUnwrapErr()).toContain(
      "https://",
    );
    const profile = profileFromForm(
      { ...form, baseUrl: "https://llm.example.net/v1" },
      null,
      () => "p3",
    )._unsafeUnwrap();
    expect(profile).toEqual({
      name: "p3",
      label: form.name,
      kind: form.kind,
      baseUrl: "https://llm.example.net/v1",
      sampler: { temperature: 0.8, max_tokens: 400 },
      proxied: true,
    });
    expect(parseProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    expect(formOf(profile)).toMatchObject({ proxied: true, apiKey: "" });
    expect(parseProfile({ ...profile, proxied: "yes" })).toBeNull();
  });
});

test("model assignments follow the primary profile until overridden and reset independently", () => {
  const kv = memory();
  const base = createProfileStore(kv, "w");
  const agent = createProfileStore(kv, "w", "agent");
  const review = withFallback(agent, base);
  const ideas = createProfileStore(kv, "w", "ideas");
  const writer = profileFromForm(
    {
      ...formOf(null),
      layout: "completion",
      contextTokens: "4096",
      guidance: "Close third.",
    },
    null,
  )._unsafeUnwrap();
  let changes = 0;
  const stop = review.subscribe(() => changes++);
  base.save(writer);
  expect(review.get()).toEqual(writer);
  agent.save({
    name: "pi",
    kind: "generic",
    baseUrl: writer.baseUrl,
    sampler: {},
  });
  ideas.save({ ...writer, name: "ideas" });
  expect(createProfileStore(kv, "w", "agent").get()?.name).toBe("pi");
  expect(createProfileStore(kv, "w").get()).toEqual(writer);
  agent.clear();
  expect(review.get()).toEqual(writer);
  expect(ideas.get()?.name).toBe("ideas");
  expect(changes).toBe(3);
  stop();
});
