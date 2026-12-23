import { describe, expect, test } from "bun:test";
import { samplerText } from "~/app/sampler-fields";
import type { KeyValueStore } from "~/workspace/tabs";
import { formOf, parseProfile, profileFromForm } from "./profile";
import {
  assignment,
  connection,
  createProviderStore,
  ROLES,
  selectModel,
  updateProvider,
} from "./providers";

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
    const store = createProviderStore(keyValue, "w1");
    expect(store.profiles.prose.get()).toBeNull();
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
    store
      .save(updateProvider(store.get(), connection(profile), ["prose"]))
      ._unsafeUnwrap();
    const saved = store.profiles.prose.get();
    expect(saved).toEqual({
      ...profile,
      name: expect.stringMatching(/^profile-/),
    });
    expect(createProviderStore(keyValue, "w1").profiles.prose.get()).toEqual(
      saved,
    );
    expect(createProviderStore(keyValue, "w2").profiles.prose.get()).toBeNull();
    expect(profile.apiKey).toBe("sk-1");
  });

  test("anything unreadable counts as not set up", () => {
    const key = "worldcrafter:w1:backend-profile";
    for (const stored of ["{", "null", '{"name":"x"}', "[1]"]) {
      expect(
        createProviderStore(
          memory({ [key]: stored }),
          "w1",
        ).profiles.prose.get(),
      ).toBe(null);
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
    const store = createProviderStore(keyValue, "w1");
    const profile = profileFromForm(formOf(null), null)._unsafeUnwrap();
    expect(
      store
        .save(updateProvider(store.get(), connection(profile), ["prose"]))
        ._unsafeUnwrapErr(),
    ).toContain("quota");
    expect(store.profiles.prose.get()).toBeNull();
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
      sampler: { temperature: 0.8 },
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
      sampler: { temperature: 0.8 },
      proxied: true,
    });
    expect(parseProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    expect(formOf(profile)).toMatchObject({ proxied: true, apiKey: "" });
    expect(parseProfile({ ...profile, proxied: "yes" })).toBeNull();
  });
});

test("a shared provider is stored once and each role switches independently", () => {
  const kv = memory();
  const store = createProviderStore(kv, "w");
  const first = profileFromForm(
    { ...formOf(null), apiKey: "first-key", model: "alpha" },
    null,
  )._unsafeUnwrap();
  const second = profileFromForm(
    {
      ...formOf(null),
      name: "Other",
      baseUrl: "https://provider.example/v1",
      model: "beta",
    },
    null,
  )._unsafeUnwrap();
  const a = updateProvider(store.get(), connection(first), ROLES);
  const b = updateProvider(a, connection(second), ["agent", "ideas"]);
  const next = selectModel(
    b,
    "ideas",
    assignment(second.name, {
      ...second,
      model: "variety",
      sampler: { top_p: 0.75 },
    }),
    "Be concrete.",
  );
  store.save(next)._unsafeUnwrap();
  expect(
    kv.data.get("worldcrafter:w:backend-profile")?.split("first-key"),
  ).toHaveLength(2);
  const again = createProviderStore(kv, "w");
  expect(again.get()).toEqual(next);
  expect(again.profiles.prose.get()?.model).toBe("alpha");
  expect(again.profiles.agent.get()?.model).toBe("alpha");
  expect(again.profiles.ideas.get()).toMatchObject({
    model: "variety",
    guidance: "Be concrete.",
    sampler: { top_p: 0.75 },
  });
  again
    .save(
      updateProvider(
        again.get(),
        connection({ ...first, model: "revised", apiKey: "new-key" }),
        ROLES,
      ),
    )
    ._unsafeUnwrap();
  expect(again.profiles.prose.get()?.model).toBe("revised");
  expect(again.profiles.agent.get()?.apiKey).toBe("new-key");
  expect(again.profiles.ideas.get()?.model).toBe("variety");
  expect(again.get().roles.ideas.models).toHaveLength(2);
});

test("legacy roles retain identity, credentials and effective defaults across migration", () => {
  const key = "worldcrafter:w:backend-profile";
  const writing = profileFromForm(
    {
      ...formOf(null),
      layout: "completion",
      guidance: "Close third.",
      apiKey: "old-key",
    },
    null,
  )._unsafeUnwrap();
  const ideas = {
    ...writing,
    name: "ideas",
    apiKey: "other-key",
    model: "creative",
  };
  const kv = memory({
    [key]: JSON.stringify(writing),
    [`${key}:ideas`]: JSON.stringify(ideas),
  });
  const store = createProviderStore(kv, "w");
  expect(store.get().providers).toHaveLength(2);
  expect(store.profiles.prose.get()).toEqual(writing);
  expect(store.profiles.agent.get()).toMatchObject({
    name: writing.name,
    sampler: { temperature: 0.8 },
  });
  expect(store.profiles.agent.get()?.layout).toBeUndefined();
  expect(store.profiles.ideas.get()).toEqual(ideas);
  store.save(store.get())._unsafeUnwrap();
  const restored = createProviderStore(kv, "w");
  expect(restored.get()).toEqual(store.get());
  expect(kv.data.get(`${key}:ideas`)).toBe("null");
});

test("a catalog from before model lists keeps role overrides as reusable choices", () => {
  const key = "worldcrafter:w:backend-profile";
  const role = (model?: string) => ({
    name: "p",
    guidance: "",
    models: [{ provider: "p", sampler: {}, model }],
  });
  const kv = memory({
    [key]: JSON.stringify({
      providers: [
        {
          name: "p",
          kind: "generic",
          baseUrl: "https://example.com/v1",
          apiKey: "one-key",
        },
      ],
      roles: {
        prose: role(),
        agent: role("tools"),
        ideas: { ...role("creative"), disabled: true },
      },
    }),
  });
  const store = createProviderStore(kv, "w");
  expect(store.profiles.prose.get()?.model).toBeUndefined();
  expect(store.profiles.agent.get()?.model).toBe("tools");
  expect(store.get().providers[0]?.extraModels).toEqual(["tools", "creative"]);
  store
    .save(selectModel(store.get(), "agent", { provider: "p", sampler: {} }, ""))
    ._unsafeUnwrap();
  const again = createProviderStore(kv, "w");
  expect(again.profiles.agent.get()?.model).toBeUndefined();
  expect(again.profiles.ideas.get()).toBeNull();
  expect(again.get().providers[0]?.extraModels).toEqual(["tools", "creative"]);
});

test("an output limit saved by an older build is dropped, and none can be set", () => {
  const key = "worldcrafter:w:backend-profile";
  const role = (max_tokens: number) => ({
    name: "p",
    guidance: "",
    models: [{ provider: "p", sampler: { top_p: 0.9, max_tokens } }],
  });
  const kv = memory({
    [key]: JSON.stringify({
      providers: [
        { name: "p", label: "P", kind: "generic", baseUrl: "http://h/v1" },
      ],
      roles: { prose: role(400), agent: role(2000), ideas: role(400) },
    }),
  });
  const { profiles } = createProviderStore(kv, "w");
  for (const profile of [profiles.prose, profiles.agent, profiles.ideas])
    expect(profile.get()?.sampler).toEqual({ top_p: 0.9 });
  expect(
    samplerText(
      "{}",
      { extra: '{ "max_tokens": 50 }' },
      "generic",
    )._unsafeUnwrapErr(),
  ).toContain("doesn’t limit");
});
