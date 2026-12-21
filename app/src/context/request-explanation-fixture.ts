/** Shared synthetic inputs for pinned, pre-explanation payload captures. */
import { p } from "~/content/test-trees";
import type { BuildContextInput, ContextEntry, Layout } from "./builder";

const entry = (
  id: string,
  title: string,
  aliases: string[],
  linked: boolean,
): ContextEntry => ({
  version: 1,
  canonicalName: id,
  formerNames: [],
  documentId: id,
  title,
  aliases,
  kind: "person",
  template: null,
  tags: [],
  fields: {},
  relations: [],
  wiki: {
    ref: `actor:${id}`,
    kindLabel: "Person",
    notes: `Notes for ${title}.`,
    facts: [],
    revealedFacts: [],
    withheldFacts: [],
    drives: [],
    prose: "",
    linkedToScene: linked,
  },
});
export const explanationInputs = () => {
  const cases: { name: string; input: BuildContextInput }[] = [];
  for (const layout of [
    "chat",
    "completion",
  ] as const satisfies readonly Layout[]) {
    for (const limit of [700, 1300, 5000]) {
      for (const mode of [
        "mixed",
        "manual",
        "legacy",
        "task",
        "fresh",
      ] as const) {
        const entries = [
          entry("a", "Ardelia", ["the Red Queen"], mode !== "manual"),
          entry("z", "Saltcombe", ["Old Salt"], false),
          entry("b", "Lamp", [], true),
        ];
        const input: BuildContextInput = {
          documentId: "scene",
          cursor: null,
          content:
            mode === "fresh"
              ? []
              : [
                  p("p1", { text: "Earlier prose. ".repeat(50) }),
                  {
                    type: "ai_segment",
                    id: "partial",
                    status: "generating",
                    children: [p("p2", { text: "PRIVATE PARTIAL" })],
                  },
                  p("p3", {
                    text: "the Red Queen left Old Salt. the Red Queen waited.",
                  }),
                ],
          entries:
            mode === "fresh"
              ? []
              : mode === "legacy"
                ? entries.map(({ wiki: _wiki, ...e }) => e)
                : entries,
          position:
            mode === "legacy"
              ? { kind: "none" }
              : { kind: "bible_scene", scene: "s" },
          pins: mode === "manual" || mode === "mixed" ? ["a"] : [],
          instruction: mode === "task" ? null : "  Keep the voice.  ",
          ...(mode === "task"
            ? {
                task: "Draft the beat.\nPurpose: test the gate.\nDo not reveal: the key.\nDirection: listen.",
              }
            : {}),
          ...(mode === "legacy"
            ? {}
            : {
                bible: {
                  packet: {
                    scope: { kind: "scene", scene: "s" },
                    sections: [
                      { title: "Scene", lines: ["Rain at the gate."] },
                      { title: "Excluded", lines: ["Not for the model."] },
                      {
                        title: "Long section",
                        lines: ["World record. ".repeat(30)],
                      },
                    ],
                  },
                  selection: {
                    pinned: ["Scene", "Missing section"],
                    excluded: ["Excluded"],
                  },
                },
              }),
          profile: {
            name: "test",
            kind: "generic",
            baseUrl: "https://model.invalid/v1",
            model: "stub",
            sampler: { temperature: 0.7 },
          },
          layout,
          stream: true,
          budget: { limit },
          window: { minimum: 10, preferred: 300 },
        };
        cases.push({ name: `${layout}/${limit}/${mode}`, input });
      }
    }
  }
  return cases;
};
