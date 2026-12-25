/** Holds `wrangler.jsonc` to what a push to master may deploy. */
import { expect, test } from "bun:test";
import { BODIES_MIGRATION, WRITING_MIGRATION } from "./schema";
import { migrations } from "./testing";

interface Settings {
  readonly d1_databases?: readonly { readonly database_id?: string }[];
  readonly r2_buckets?: unknown;
  readonly durable_objects?: unknown;
  readonly migrations?: readonly object[];
  readonly vars: Record<string, unknown>;
}
interface Config extends Settings {
  readonly previews: Settings;
  readonly env: Record<string, Settings>;
}

// This build's Bun has it, and its types don't yet.
const { parse } = (
  Bun as unknown as { JSONC: { parse(text: string): unknown } }
).JSONC;
const config = parse(
  await Bun.file(new URL("../../wrangler.jsonc", import.meta.url)).text(),
) as Config;
const { ink, ...others } = config.env;

test("only the live site has a database, and no deploy can make one", () => {
  expect(others).toEqual({});
  for (const closed of [config, config.previews]) {
    expect(closed.d1_databases).toBeUndefined();
    expect(closed.r2_buckets).toBeUndefined();
    expect(closed.vars).toMatchObject({
      ACCESS_TEAM_DOMAIN: "",
      ACCESS_AUD: "",
    });
  }
  expect(ink?.r2_buckets).toEqual([
    { binding: "REQUESTS", bucket_name: "demiurge-requests" },
  ]);
  expect(ink?.d1_databases).toHaveLength(1);
  // Wrangler makes a database for a binding without an ID.
  for (const { database_id } of ink?.d1_databases ?? [])
    expect(database_id).toMatch(/^[0-9a-f-]{36}$/);
});

test("the old Durable Object class is deleted from both Workers, and stays so", () => {
  for (const worker of [config, config.previews, ink])
    expect(worker?.durable_objects).toBeUndefined();
  for (const worker of [config, ink])
    expect(worker?.migrations?.at(-1)).toEqual({
      tag: "v2",
      deleted_classes: ["SyncWorld"],
    });
});

test("the Worker asks for the newest migration there is", () => {
  expect([WRITING_MIGRATION, BODIES_MIGRATION]).toContain(
    migrations().at(-1) ?? "",
  );
});
