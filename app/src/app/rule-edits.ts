/**
 * Everything the writer does to the world's rules. Each is one story command
 * that lands at once, with the Undo every other action has (`./objects.ts`).
 */
import { err, ok } from "neverthrow";
import { nanoid } from "platejs";
import type { RuleTemplate } from "~/story/rule-templates";
import type { Ref, StoryRule } from "~/story/story";
import type { Bible } from "./bible";
import type { Objects, RuleCommand } from "./objects";
import type { RecordDrafts } from "./record-drafts";
import type { RuleChecks } from "./rule-checks";
import type { RulesViewStore } from "./rules-view";

/** What is written in a rule, by what its field is called. */
export const RULE_FIELDS = {
  name: "Name",
  description: "Description",
  code: "Code",
} as const;
export type RuleField = keyof typeof RULE_FIELDS;

const BLANK = {
  name: "Untitled rule",
  description: "",
  code: `(world: RuleWorld): RuleFinding[] => {
  const findings: RuleFinding[] = [];

  return findings;
}`,
};

export const ruleRef = (id: string): Ref => ({ kind: "rule", id });

export function createRuleEdits({
  bible,
  objects,
  records,
  checks,
  view,
}: {
  bible: Bible;
  objects: Objects;
  records: RecordDrafts;
  checks: RuleChecks;
  view: RulesViewStore;
}) {
  const run = async (command: RuleCommand): Promise<boolean> => {
    const refused = await objects.changeRule(command);
    if (refused !== null)
      objects.notice.set({ text: `Not saved. ${refused}`, error: true });
    return refused === null;
  };
  const stored = (id: string): StoryRule | undefined => {
    const state = bible.state.get();
    return state.kind === "ready"
      ? state.story.rules.find((rule) => rule.id === id)
      : undefined;
  };
  const save = (id: string, field: RuleField): Promise<void> => {
    const draft = records.of(ruleRef(id), field, RULE_FIELDS[field]);
    const { text, saving } = draft.state.get();
    const rule = stored(id);
    // While one saves, the stored value is about to change under this one.
    if (
      rule &&
      !saving &&
      (text === rule[field] || (field === "name" && text?.trim() === ""))
    ) {
      draft.discard();
      return Promise.resolve();
    }
    return records.save(ruleRef(id), field, async (words) => {
      const refused = await objects.changeRule({
        type: "updateRule",
        id,
        [field]: words,
      });
      return refused === null ? ok(true) : err(refused);
    });
  };
  /** Saves whatever is written in a rule and not saved yet. */
  const settle = async (id: string) => {
    for (const field of Object.keys(RULE_FIELDS) as RuleField[])
      await save(id, field);
  };
  return {
    save,
    /** Adds one, on, and opens it. */
    async add({
      name,
      description,
      code,
    }: Omit<RuleTemplate, "id"> = BLANK): Promise<string | null> {
      const id = nanoid(10);
      const added = await run({ type: "addRule", id, name, description, code });
      if (added) view.seek(id);
      return added ? id : null;
    },
    turn: (id: string, enabled: boolean) =>
      run({ type: "updateRule", id, enabled }),
    /** What was being written goes with it, and comes back with its Undo. */
    async remove(id: string): Promise<void> {
      await settle(id);
      await run({ type: "removeRule", id });
    },
    /** Tries it as it is written now. */
    async test(id: string): Promise<void> {
      await settle(id);
      // Code that couldn't be saved isn't what would run.
      if (records.isPending(ruleRef(id), "code")) return;
      await checks.runOne(id);
    },
  };
}

export type RuleEdits = ReturnType<typeof createRuleEdits>;
