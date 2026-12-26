import { parseStory, type Story } from "../story";

// Exercise every current record kind without changing the legacy JSON input.
const legacy = parseStory(
  await Bun.file(new URL("./lighthouse.story.json", import.meta.url)).text(),
)._unsafeUnwrap();
const keeper = { kind: "actor", id: "mara" } as const;

export const lighthouse: Story = {
  ...legacy,
  relationships: [
    {
      id: "debt",
      from: keeper,
      to: { kind: "actor", id: "guild" },
      kind: "owes",
      note: "A debt",
    },
  ],
  entityStates: [
    {
      id: "duty",
      subject: keeper,
      attribute: "status",
      event: "storm",
      value: "on watch",
    },
  ],
  etudes: [
    {
      id: "watch",
      title: "The watch",
      summary: "",
      scope: "world",
      since: "storm",
    },
  ],
  etudeLinks: [{ etudeId: "watch", target: keeper }],
  counts: legacy.counts.map((c) =>
    c.id === "berths" ? { ...c, about: [keeper] } : c,
  ),
  trash: [{ kind: "document", id: "retired-draft" }],
  scratchpad: { documentId: "demiurge:world-scratchpad" },
  summary: "A keeper faces a choice on the night of the storm.",
};
