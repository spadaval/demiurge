/**
 * What running the world's rules came to, wherever it is shown: how one stands
 * in a word, and the rows of what they found and of those that failed.
 */
import {
  Check,
  CircleDashed,
  CircleDot,
  Loader,
  type LucideIcon,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { formatRef } from "~/story/refs";
import type {
  RuleRunError,
  RuleRunErrorKind,
  WorldRuleFinding,
} from "~/story/rules";
import type { Ref, StoryRule } from "~/story/story";
import { time } from "./history-time";
import { useServices, useStore } from "./hooks";
import { Dotted, plural, RecordRef, Refs } from "./inspector-parts";
import { type RuleResult, resultOf } from "./rule-checks";
import { ruleRef } from "./rule-edits";

/** Keeps the rules checked while the page that calls it is open. */
export function useWatchedRules() {
  const { ruleChecks } = useServices();
  useEffect(() => ruleChecks.watch(), [ruleChecks]);
  return useStore(ruleChecks.state);
}

export type RuleStatus =
  | { readonly kind: "running" | "off" | "idle" }
  | { readonly kind: "passing"; readonly at: number }
  | { readonly kind: "findings"; readonly at: number; readonly count: number }
  | { readonly kind: "error"; readonly at: number; readonly of: RuleRunError };

/** How a rule stands, as it is written now. Only a run it passed is a pass. */
export function useRuleStatus(rule: StoryRule): RuleStatus {
  const { ruleChecks } = useServices();
  const checks = useStore(ruleChecks.state);
  const { status } = useStore(ruleChecks.service.state);
  if (checks.trying.has(rule.id) || (rule.enabled && status === "running"))
    return { kind: "running" };
  return statusOf(rule, resultOf(checks, rule));
}

export function statusOf(
  rule: Pick<StoryRule, "enabled">,
  result: RuleResult | undefined,
): RuleStatus {
  if (!result) return { kind: rule.enabled ? "idle" : "off" };
  const { at, error, findings } = result;
  return error
    ? { kind: "error", at, of: error }
    : findings.length > 0
      ? { kind: "findings", at, count: findings.length }
      : { kind: "passing", at };
}

const STATUS_ICONS: Record<RuleStatus["kind"], LucideIcon> = {
  running: Loader,
  off: CircleDashed,
  idle: CircleDashed,
  passing: Check,
  findings: CircleDot,
  error: TriangleAlert,
};

const FAILED: Record<RuleRunErrorKind, string> = {
  syntax: "Can’t be read",
  runtime: "Broke",
  timeout: "Took too long",
  invalid_return: "Didn’t return findings",
  not_run: "Didn’t run",
};

export function statusWords(status: RuleStatus): string {
  switch (status.kind) {
    case "running":
      return "Running";
    case "off":
      return "Off";
    case "idle":
      return "Not run yet";
    case "passing":
      return "Passing";
    case "findings":
      return plural(status.count, "finding");
    case "error":
      return FAILED[status.of.kind];
  }
}

export function StatusLine({ status }: { status: RuleStatus }) {
  const Icon = STATUS_ICONS[status.kind];
  return (
    <span className="rule-status" data-status={status.kind}>
      <Icon size={16} aria-hidden="true" />
      <span>{statusWords(status)}</span>
      {"at" in status && <span className="num">{time(status.at)}</span>}
    </span>
  );
}

/** Refs in a run, as many as a line or two takes. The rest open in place. */
const MANY_REFS = 8;
export function RefRun({ refs }: { refs: readonly Ref[] }) {
  const [all, setAll] = useState(false);
  const each = [...new Map(refs.map((ref) => [formatRef(ref), ref])).values()];
  if (all || each.length <= MANY_REFS + 1) return <Refs refs={each} />;
  return (
    <>
      {each.slice(0, MANY_REFS).map((ref) => (
        <span key={formatRef(ref)}>
          <RecordRef subject={ref} />
          {", "}
        </span>
      ))}
      <button
        type="button"
        className="text-action"
        onClick={() => setAll(true)}
      >
        {each.length - MANY_REFS} more
      </button>
    </>
  );
}

/** A long list as far as anyone reads at once, and a way to the rest. */
const AT_ONCE = 30;
export function LongList<T>({
  items,
  className,
  children,
}: {
  items: readonly T[];
  className: string;
  children: (item: T, index: number) => ReactNode;
}) {
  const [shown, setShown] = useState(AT_ONCE);
  const left = items.length - shown;
  return (
    <>
      <ol className={className}>{items.slice(0, shown).map(children)}</ol>
      {left > 0 && (
        <button
          type="button"
          className="add-row"
          onClick={() => setShown(shown + AT_ONCE)}
        >
          Show {Math.min(left, AT_ONCE)} more of {left}
        </button>
      )}
    </>
  );
}

const RuleName = ({ id, name }: { id: string; name: string }) => (
  <RecordRef subject={ruleRef(id)}>{name.trim() || "Untitled rule"}</RecordRef>
);

export function Findings({
  findings,
  named = false,
}: {
  findings: readonly WorldRuleFinding[];
  /** Says whose each is, where they are of several rules. */
  named?: boolean;
}) {
  return (
    <LongList items={findings} className="rows findings">
      {({ ruleId, ruleName, message, refs }, i) => (
        // A rule can find the same twice.
        <li key={`${ruleId}/${i}`} className="record-row">
          <div className="row-body">
            <p className="finding">{message}</p>
            {(named || refs.length > 0) && (
              <p className="row-line">
                <Dotted
                  items={[
                    named && <RuleName id={ruleId} name={ruleName} />,
                    refs.length > 0 && <RefRun refs={refs} />,
                  ]}
                />
              </p>
            )}
          </div>
        </li>
      )}
    </LongList>
  );
}

/** Why a rule said nothing about the story. */
export function RuleFailure({
  of: { ruleId, ruleName, kind, message, line },
  named = false,
  onLine,
}: {
  of: RuleRunError;
  named?: boolean;
  /** Goes to the line, where the code is beside it. */
  onLine?: (line: number) => void;
}) {
  const at = line !== undefined && `Line ${line}`;
  return (
    <div className="row-body rule-failure">
      <p className="finding">
        <TriangleAlert size={16} aria-hidden="true" />
        <span>
          {named && (
            <>
              <RuleName id={ruleId} name={ruleName} />
              {": "}
            </>
          )}
          {named
            ? FAILED[kind].replace(/^./, (c) => c.toLowerCase())
            : FAILED[kind]}
        </span>
      </p>
      <p className="row-line">
        <Dotted
          items={[
            at &&
              (onLine ? (
                <button
                  type="button"
                  className="text-action"
                  onClick={() => onLine(line ?? 1)}
                >
                  {at}
                </button>
              ) : (
                at
              )),
            message,
          ]}
        />
      </p>
    </div>
  );
}
