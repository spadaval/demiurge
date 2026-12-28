/**
 * Continuity: where the story pulls against itself. What every world is
 * checked for is there at once. What this world's own rules found comes when
 * their run is over, and how the telling is paced is folded away below.
 */
import { RotateCw } from "lucide-react";
import { useMemo } from "react";
import { analyzePacing, pacingSignals } from "~/story/pacing";
import { enabledRules, type RuleRunError } from "~/story/rules";
import { time } from "./history-time";
import { useServices, useStore } from "./hooks";
import { contradictionKind, contradictionRefs } from "./inspector-model";
import {
  Dotted,
  plural,
  RecordRef,
  Refs,
  useInspector,
  ViewLink,
} from "./inspector-parts";
import { PlanningPage } from "./planning-page";
import { resultOf, ruleFindings, rulesInOrder } from "./rule-checks";
import {
  Findings,
  LongList,
  RefRun,
  RuleFailure,
  useWatchedRules,
} from "./rule-findings";
import "./rules.css";

export function ContinuityPage() {
  const { story, contradictions } = useInspector();
  const checks = useWatchedRules();
  const findings = ruleFindings(checks, story);
  const on = enabledRules(story).length;
  const signals = useMemo(() => pacingSignals(analyzePacing(story)), [story]);
  return (
    <PlanningPage
      view="contradictions"
      empty={contradictions.length + on + signals.length === 0}
      meta={
        <Dotted
          items={[
            plural(contradictions.length, "contradiction"),
            findings.length > 0 && plural(findings.length, "finding"),
          ]}
        />
      }
      after={
        <>
          {on > 0 ? (
            <RuleSection />
          ) : (
            <h2 className="section-title">
              <ViewLink view="rules">World rules</ViewLink>
            </h2>
          )}
          <Pacing signals={signals} />
        </>
      }
    >
      <ol className="rows contradictions">
        {contradictions.map((c) => {
          const refs = contradictionRefs(story, c);
          return (
            <li key={c.message} className="record-row">
              <div className="row-body">
                {c.source === "openQuestion" ? (
                  <RecordRef subject={c.ref} className="row-link" />
                ) : (
                  <p>{c.message}</p>
                )}
                <p className="row-line">
                  <Dotted
                    items={[
                      contradictionKind(c),
                      c.source !== "openQuestion" && refs.length > 0 && (
                        <Refs refs={refs} />
                      ),
                    ]}
                  />
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </PlanningPage>
  );
}

/** What the world's own rules found, and those that couldn't say. */
function RuleSection() {
  const { story } = useInspector();
  const { ruleChecks } = useServices();
  const checks = useStore(ruleChecks.state);
  const { status } = useStore(ruleChecks.service.state);
  const rules = rulesInOrder(enabledRules(story));
  const results = rules.map((rule) => resultOf(checks, rule));
  const errors = results.flatMap((r): RuleRunError[] =>
    r?.error ? [r.error] : [],
  );
  const running = status === "running";
  const waiting = results.filter((result) => !result).length;
  // The oldest: everything here is at least as new.
  const at = results.reduce(
    (first, result) => Math.min(first, result?.at ?? first),
    Number.POSITIVE_INFINITY,
  );
  return (
    <section aria-labelledby="continuity-rules" className="continuity-rules">
      <h2 id="continuity-rules" className="section-title">
        <ViewLink view="rules" className="row-link section-link">
          World rules
        </ViewLink>
        <output className="section-note">
          {running
            ? "Running"
            : waiting > 0
              ? `${waiting} not run yet`
              : time(at)}
        </output>
        <button
          type="button"
          className="button button-ghost button-small"
          aria-disabled={running || undefined}
          onClick={() => {
            if (!running) void ruleChecks.runAll();
          }}
        >
          <RotateCw size={16} aria-hidden="true" />
          Run again
        </button>
      </h2>
      {errors.length > 0 && (
        <LongList items={errors} className="rows rule-failures">
          {(error) => (
            <li key={error.ruleId} className="record-row">
              <RuleFailure of={error} named />
            </li>
          )}
        </LongList>
      )}
      <Findings findings={ruleFindings(checks, story)} named />
    </section>
  );
}

function Pacing({ signals }: { signals: ReturnType<typeof pacingSignals> }) {
  const { rulesView } = useServices();
  const { pacing } = useStore(rulesView);
  if (signals.length === 0) return null;
  return (
    <details
      className="pacing"
      open={pacing}
      onToggle={(event) => {
        const { open } = event.currentTarget;
        if (open !== rulesView.get().pacing) rulesView.foldPacing(open);
      }}
    >
      <summary>Pacing</summary>
      {pacing && (
        <LongList items={signals} className="rows">
          {({ message, scenes }, i) => (
            // Two can say the same of different scenes.
            <li key={i} className="record-row">
              <div className="row-body">
                <p>{message}</p>
                <p className="row-line">
                  <RefRun refs={scenes} />
                </p>
              </div>
            </li>
          )}
        </LongList>
      )}
    </details>
  );
}
