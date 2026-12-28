/**
 * World rules: the laws this world has of its own, each a function that finds
 * where the story breaks it (docs/rebuild/world-rules.md). One is open at a
 * time, with its code, and all of them say how they stand.
 */
import { ChevronRight, MessageSquare, Play, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatRef } from "~/story/refs";
import { RULE_TEMPLATES } from "~/story/rule-templates";
import type { StoryRule } from "~/story/story";
import { worldTab } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { useKeptField } from "./inspector-edits";
import { ActionRow, plural, useInspector } from "./inspector-parts";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
import { objectKey } from "./objects";
import { PlanningPage } from "./planning-page";
import { lastResultOf, rulesInOrder } from "./rule-checks";
import { type CodeField, RuleCode } from "./rule-code";
import { RULE_FIELDS, type RuleField, ruleRef } from "./rule-edits";
import {
  Findings,
  RuleFailure,
  type RuleStatus,
  StatusLine,
  useRuleStatus,
  useWatchedRules,
} from "./rule-findings";
import "./rules.css";

/** An address of a rule turns into the page it is on, with the rule open. */
export function RuleAddress({ id, tab }: { id: string; tab: string }) {
  const { rulesView, workspace } = useServices();
  useEffect(() => {
    rulesView.seek(id);
    workspace.commands.replaceTab(tab, worldTab("rules"));
  }, [rulesView, workspace, id, tab]);
  return null;
}

export function RulesPage() {
  const { story } = useInspector();
  const { rulesView, workspace } = useServices();
  const { open } = useStore(rulesView);
  const sought = useStore(rulesView.sought);
  const list = useRef<HTMLOListElement>(null);
  useWatchedRules();
  const rules = rulesInOrder(story.rules);
  const on = rules.filter(({ enabled }) => enabled).length;
  const found = rules.some(({ id }) => id === sought);
  useEffect(() => {
    if (sought === null || !found) return;
    rulesView.sought.set(null);
    const row = list.current?.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(formatRef(ruleRef(sought)))}"]`,
    );
    row?.focus({ preventScroll: true });
    row?.closest(".rule")?.scrollIntoView({ block: "start" });
  }, [sought, found, rulesView]);
  return (
    <PlanningPage
      view="rules"
      empty={rules.length === 0}
      meta={`${plural(rules.length, "rule")}${on < rules.length ? `, ${on} on` : ""}`}
      add={(empty) => !workspace.readOnly && <AddRule empty={empty} />}
    >
      <ol className="rows rules" ref={list}>
        {rules.map((rule) => (
          <RuleRow key={rule.id} rule={rule} open={rule.id === open} />
        ))}
      </ol>
    </PlanningPage>
  );
}

function AddRule({ empty }: { empty: boolean }) {
  const { ruleEdits } = useServices();
  return (
    <MenuButton
      label="Add rule"
      icon={Plus}
      className={empty ? "button button-primary" : "add-row"}
      items={() =>
        menuItems(
          { label: "Blank rule", run: () => void ruleEdits.add() },
          SEPARATOR,
          ...RULE_TEMPLATES.map((template) => ({
            label: template.name,
            run: () => void ruleEdits.add(template),
          })),
        )
      }
    >
      <span>Add rule</span>
    </MenuButton>
  );
}

function RuleRow({ rule, open }: { rule: StoryRule; open: boolean }) {
  const { coAuthor, ruleEdits, rulesView, workspace, records } = useServices();
  const { id, enabled } = rule;
  const name = rule.name.trim() || "Untitled rule";
  const code = useStore(
    records.of(ruleRef(id), "code", RULE_FIELDS.code).state,
  );
  const stored = useRuleStatus(rule);
  // What ran isn't what is written here now.
  const status: RuleStatus =
    code.dirty && stored.kind !== "running"
      ? { kind: enabled ? "idle" : "off" }
      : stored;
  const body = `rule-${id}`;
  const writable = !workspace.readOnly;
  return (
    <li className="rule" data-open={open || undefined}>
      <ActionRow
        as="div"
        name={name}
        className="record-row rule-head"
        items={() =>
          menuItems(
            {
              label: "Discuss",
              icon: MessageSquare,
              run: () =>
                coAuthor.discuss({
                  kind: "record",
                  ref: formatRef(ruleRef(id)),
                }),
            },
            SEPARATOR,
            writable && {
              label: "Remove rule",
              icon: Trash2,
              danger: true,
              run: () => void ruleEdits.remove(id),
            },
          )
        }
        actions={
          <button
            type="button"
            role="switch"
            className="rule-switch"
            aria-checked={enabled}
            aria-label={`Check “${name}”`}
            title={enabled ? "On" : "Off"}
            disabled={!writable}
            onClick={() => void ruleEdits.turn(id, !enabled)}
          />
        }
      >
        <button
          type="button"
          className="rule-open"
          data-row={objectKey({ kind: "rule", id })}
          aria-expanded={open}
          aria-controls={open ? body : undefined}
          aria-label={name}
          onClick={() => rulesView.open(open ? null : id)}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <div className="row-body">
          {open && writable ? (
            <RuleWords rule={rule} field="name" />
          ) : (
            <p className="rule-name">{name}</p>
          )}
          {!open && <StatusLine status={status} />}
        </div>
      </ActionRow>
      {open && <RuleBody id={body} rule={rule} status={status} />}
    </li>
  );
}

function RuleBody({
  id,
  rule,
  status,
}: {
  id: string;
  rule: StoryRule;
  status: RuleStatus;
}) {
  const { ruleChecks, ruleEdits, workspace } = useServices();
  // What the last run of it said stays beside the code while that is put
  // right. The status is what says whether it still goes for it.
  const last = lastResultOf(useStore(ruleChecks.state), rule);
  const code = useRef<CodeField>(null);
  const runs = useRef<HTMLButtonElement>(null);
  /** Whether what comes next is the answer to Run. */
  const asked = useRef(false);
  const failure = useRef<HTMLDivElement>(null);
  const run = () => {
    asked.current = true;
    void ruleEdits.test(rule.id);
  };
  // Long code leaves what went wrong below the window's edge.
  useEffect(() => {
    if (!last || !asked.current) return;
    asked.current = false;
    if (last.error) failure.current?.scrollIntoView({ block: "nearest" });
  }, [last]);
  const stale = status.kind === "idle" || status.kind === "off";
  return (
    <div className="rule-body" id={id}>
      {workspace.readOnly ? (
        rule.description.trim() && (
          <p className="record-text">{rule.description}</p>
        )
      ) : (
        <RuleWords rule={rule} field="description" />
      )}
      <RuleCode
        ref={code}
        id={rule.id}
        value={rule.code}
        onRun={run}
        onLeave={() => runs.current?.focus()}
      />
      <div className="rule-foot">
        <button
          ref={runs}
          type="button"
          className="button"
          // The field keeps its focus, and a Fold its keyboard.
          onMouseDown={(event) => event.preventDefault()}
          onClick={run}
        >
          <Play size={16} aria-hidden="true" />
          Run
        </button>
        <output>
          <StatusLine status={status} />
        </output>
      </div>
      {last && (
        <div
          className="rule-found"
          ref={failure}
          data-stale={stale || undefined}
        >
          {last.error ? (
            <RuleFailure
              of={last.error}
              onLine={(line) => code.current?.goTo(line)}
            />
          ) : (
            last.findings.length > 0 && <Findings findings={last.findings} />
          )}
        </div>
      )}
    </div>
  );
}

/** A rule's name or description, written where it stands. */
function RuleWords({
  rule,
  field,
}: {
  rule: StoryRule;
  field: Exclude<RuleField, "code">;
}) {
  const { records, ruleEdits } = useServices();
  const subject = ruleRef(rule.id);
  const label = RULE_FIELDS[field];
  const draft = records.of(subject, field, label);
  const state = useStore(draft.state);
  const save = () => void ruleEdits.save(rule.id, field);
  useKeptField(subject, field, save);
  const problem = `rule-${field}-${rule.id}`;
  return (
    <>
      <textarea
        className={`bare-field record-text rule-${field}`}
        rows={1}
        aria-label={label}
        aria-describedby={state.problem ? problem : undefined}
        placeholder={label}
        value={state.text ?? rule[field]}
        onChange={(event) =>
          draft.type(event.target.value.replace(/\s*\n\s*/g, " "))
        }
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape" && state.text !== null) {
            event.preventDefault();
            draft.discard();
          }
        }}
      />
      {state.problem !== null && (
        <p id={problem} className="record-problem" role="alert">
          Not saved. {state.problem}{" "}
          <button type="button" className="text-action" onClick={save}>
            Try again
          </button>
        </p>
      )}
    </>
  );
}
