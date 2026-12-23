import { expect, test } from "bun:test";
import { Glob } from "bun";

test("a laptop with a touchscreen keeps the compact layout", async () => {
  // `any-pointer: coarse` matches it even while its mouse is in use.
  for await (const file of new Glob("*.css").scan(import.meta.dir))
    expect([
      file,
      (await Bun.file(`${import.meta.dir}/${file}`).text()).includes(
        "any-pointer",
      ),
    ]).toEqual([file, false]);
});
