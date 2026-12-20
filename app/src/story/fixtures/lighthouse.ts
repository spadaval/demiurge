import { parseStory, type Story } from "../story";

// Exercise every current record kind without changing the legacy JSON input.
export const lighthouse: Story = {
  ...parseStory(
    await Bun.file(new URL("./lighthouse.story.json", import.meta.url)).text(),
  )._unsafeUnwrap(),
  summary: "A keeper faces a choice on the night of the storm.",
};
