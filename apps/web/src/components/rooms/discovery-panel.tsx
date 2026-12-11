/**
 * What: Quinn's Strategy Discovery: every batch of generated hypotheses, what became of each
 * trial (rejected and failed ones too), and the leads that passed every rule of their batch.
 * Why: Generated research is only honest if every attempt stays visible. Read-only: batches are
 * planned, committed and run from the command line, never from the office, and a lead is a
 * reason for a confirmatory study, not a trade.
 */
"use client";

import { useDiscovery } from "@/hooks/use-discovery";
import { formatDate, formatDateTime, formatMoneyChange } from "@/lib/format";
import type { DiscoveryBatch, DiscoveryTrial } from "@/lib/types";
import { Figures, Loaded, Panel, Table } from "./parts";

const LEAD_REASON = "exploratory: a lead for a confirmatory study, not a confirmation";

const VERDICT_NAMES: Record<DiscoveryTrial["verdict"], string> = {
  NOT_RUN: "Not run yet",
  FAILED: "Run failed",
  REJECTED: "Rejected",
  UNCLEAR: "Not proven",
  PASSED: "Passed",
};

const RUN_NAMES: Record<DiscoveryBatch["runStatus"], string> = { NOT_RUN: "Not run yet", FINISHED: "Finished", FAILED: "Failed" };

export const isLead = (trial: DiscoveryTrial) =>
  trial.verdict === "UNCLEAR" && trial.reasons.length === 1 && trial.reasons[0] === LEAD_REASON;

const number = (value: number | null, digits = 2) => (value === null ? "-" : value.toFixed(digits));

function verdictOf(trial: DiscoveryTrial) {
  return isLead(trial) ? "Lead" : VERDICT_NAMES[trial.verdict];
}

function Batch({ batch }: { batch: DiscoveryBatch }) {
  return (
    <section className="forward-test" aria-label={`Batch ${batch.id}`}>
      <h3>
        Batch {batch.id}: {batch.template}
      </h3>
      <p className="muted">{batch.idea}</p>
      <p className="muted">
        Planned {formatDate(batch.plannedOn)} from a grid over {Object.entries(batch.axes).map(([axis, values]) => `${axis} ${values.join(", ")}`).join("; ")}.
        Tested on {formatDate(batch.periodStart)} to {formatDate(batch.periodEnd)}, Futures, at double costs with every funding payment.
        {batch.refused.length > 0 && ` ${batch.refused.length} grid points refused by the checks and never run.`}
        {batch.duplicates > 0 && ` ${batch.duplicates} already tried in an earlier batch, not counted twice.`}
      </p>
      <p>
        Run: {RUN_NAMES[batch.runStatus]}
        {batch.runAt && `, started ${formatDateTime(batch.runAt)}`}
        {batch.runError && `: ${batch.runError}`}
      </p>
      <Table columns={["Hypothesis", "Verdict", "Trades", "Net, double costs", "Signal only", "Deflated Sharpe", "Holm p", "Why"]}>
        {batch.trials.map((trial) => (
          <tr key={trial.id}>
            <th scope="row" title={trial.id}>
              {trial.label}
            </th>
            <td>{verdictOf(trial)}</td>
            <td>{trial.sample ?? "-"}</td>
            <td>{trial.netDouble === null ? "-" : formatMoneyChange(trial.netDouble)}</td>
            <td>{trial.signalNetDouble === null ? "-" : formatMoneyChange(trial.signalNetDouble)}</td>
            <td>{number(trial.deflatedSharpe)}</td>
            <td>{number(trial.holmP, 3)}</td>
            <td>{isLead(trial) ? "Cleared every rule of this screen" : trial.reasons.join("; ") || "-"}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

export function DiscoveryPanel() {
  const discovery = useDiscovery();
  return (
    <Panel
      title="Strategy discovery"
      note="Hypotheses generated from fixed grids, each registered and counted before it ran. Every one stays here, rejected and failed ones too. A lead is only a reason for a confirmatory study on data nobody has seen; nothing here trades."
    >
      <Loaded query={discovery}>
        {({ batches }) => {
          if (batches.length === 0) return <p className="muted">No discovery batch has been synced yet.</p>;
          const trials = batches.flatMap((batch) => batch.trials);
          const leads = batches.flatMap((batch) => batch.trials.filter(isLead).map((trial) => ({ batch, trial })));
          const count = (verdict: DiscoveryTrial["verdict"]) => trials.filter((trial) => trial.verdict === verdict).length;
          const counted = batches.map(({ trialsCounted }) => trialsCounted ?? 0).reduce((a, b) => Math.max(a, b), 0);
          return (
            <>
              <Figures
                items={[
                  { label: "Hypotheses", value: String(trials.length), note: `${batches.length} batches` },
                  { label: "Rejected", value: String(count("REJECTED")), note: `${count("UNCLEAR") - leads.length} not proven` },
                  { label: "Leads", value: String(leads.length), note: "Need a confirmatory study" },
                  { label: "Waiting or failed", value: String(count("NOT_RUN") + count("FAILED")), note: `${count("FAILED")} failed` },
                  {
                    label: "Trials counted",
                    value: counted ? String(counted) : "-",
                    note: "Every candidate ever tried; the deflated Sharpe must still reach 0.95",
                  },
                ]}
              />
              {leads.map(({ batch, trial }) => (
                <p key={trial.id} role="status">
                  Lead from batch {batch.id}: {trial.label}, {formatMoneyChange(trial.netDouble ?? 0)} at double costs over {trial.sample} trades.
                  It needs a confirmatory study on unseen data before any forward test.
                </p>
              ))}
              {batches.map((batch) => (
                <Batch key={batch.id} batch={batch} />
              ))}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}
