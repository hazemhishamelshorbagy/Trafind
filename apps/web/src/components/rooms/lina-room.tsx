/**
 * What: Lina's room: her fixed rules, her campaigns (budget, batches, directions, leads), her
 * confirmation rounds, her holdouts and their audits, the trials counted so far, and the records
 * kept of what the office showed.
 * Why: It repeats committed rules and files, her journal and stored rows. Nothing here runs
 * research or approves anything, a lead is always shown as a candidate, and nothing Lina finds
 * trades.
 */
"use client";

import { useLina } from "@/hooks/use-office";
import { formatDateTime } from "@/lib/format";
import type { LinaBudgetLine, LinaCampaign, LinaExposureCount, LinaStatus } from "@/lib/types";
import { Figures, Loaded, Panel, Table } from "./parts";

const MARKETS = { SPOT: "Spot", FUTURES: "Futures" } as const;

function Rules({ lina }: { lina: LinaStatus }) {
  const { rules } = lina;
  const spent = (market: "SPOT" | "FUTURES") => `${lina.alpha[market].campaigns} of ${rules.lifetimeAlphaPerMarket}`;
  const roundsSpent = (market: "SPOT" | "FUTURES") => lina.alpha[market].rounds;
  return (
    <Panel
      title="Error budget"
      note={`Fixed in ${rules.version} before any campaign. A campaign may not change these numbers, and you approve each campaign file before it starts.`}
    >
      <Figures
        items={[
          { label: "Per campaign", value: String(rules.campaignAlpha), note: `${rules.rounds} confirmation rounds of ${rules.campaignAlpha / rules.rounds}, spent whatever they find` },
          { label: "Spot, ever", value: spent("SPOT"), note: `taken by campaigns; ${roundsSpent("SPOT")} spent by rounds` },
          { label: "Futures, ever", value: spent("FUTURES"), note: `taken by campaigns; ${roundsSpent("FUTURES")} spent by rounds` },
          { label: "Campaigns", value: String(lina.campaigns.length), note: lina.campaigns.length ? undefined : "none approved yet" },
        ]}
      />
      <ul className="muted">
        <li>
          Discovery screens at {rules.screenLevel} over {rules.batches} batches of at most {rules.maxBatchSize} ideas.
        </li>
        <li>
          A direction closes after {rules.closeAfterHypotheses} ideas and {rules.closeAfterBatchesWithoutLead} batches in a
          row without a lead. Only you reopen it.
        </li>
        <li>
          Confirmation days start {rules.embargoDays} days after a round&apos;s rules are committed, and a confirmed behaviour
          also needs a deflated Sharpe of at least {rules.deflatedSharpeMin}.
        </li>
      </ul>
    </Panel>
  );
}

function Holdouts({ lina }: { lina: LinaStatus }) {
  const today = new Date().toISOString().slice(0, 10);
  const audit = (id: string) => {
    const found = lina.holdoutAudits.find(({ holdout }) => holdout === id);
    if (!found?.auditedThrough) return "No audit yet";
    return found.approvedOn
      ? `Through ${found.auditedThrough}, ${found.exposures} records, you approved it on ${found.approvedOn}`
      : `Through ${found.auditedThrough}, waiting for your approval`;
  };
  return (
    <Panel
      title="Days kept unseen"
      note="Behaviours are confirmed only on these days. H1's days may have been seen in other ways, so a confirmation there is marked retrospective and does not lead to a forward test on its own."
    >
      <Table columns={["Holdout", "Market", "From", "To", "Kind", "Audit of seen days", "Check"]}>
        {lina.rules.holdouts.map((holdout) => (
          <tr key={holdout.id}>
            <th scope="row">{holdout.id}</th>
            <td>{MARKETS[holdout.market]}</td>
            <td>{holdout.start}</td>
            <td>{holdout.end ?? "Open, in 6-month slices"}</td>
            <td>{holdout.kind === "RETROSPECTIVE" ? "Retrospective" : "Prospective"}</td>
              <td>{audit(holdout.id)}</td>
            <td>
              {holdout.id === "H1"
                ? lina.h1.clean
                  ? "No study has read it"
                  : "A study has read it"
                : holdout.start > today
                  ? "Not started"
                  : "Collecting days"}
            </td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

function Trials({ lina }: { lina: LinaStatus }) {
  const { trials } = lina;
  // Lina's own registered trials count from their journal line, once each.
  const own = lina.campaigns.reduce((sum, { budget }) => sum + budget.trials.used, 0);
  const counted = trials.counted + own;
  return (
    <Panel
      title="Trials counted so far"
      note="Every strategy ever tried here makes a lucky pass more likely, so every one is counted. A study registered after its run counts four times, because nothing shows what else was tried."
    >
      <Figures
        items={[
          { label: "Counted", value: String(counted), note: `${trials.counted} before Lina, and ${own} of hers` },
          { label: "Also reported at", value: `${counted * 2} and ${counted * 10}`, note: "two and ten times as many" },
        ]}
      />
      <Table columns={["Study", "Record", "Listed", "Counted"]}>
        {trials.rows.map((row) => (
          <tr key={row.study}>
            <th scope="row">{row.study}</th>
            <td title={row.reason}>{row.state === "COMPLETE" ? "Complete" : "Incomplete"}</td>
            <td>{row.listed}</td>
            <td>{row.counted}</td>
          </tr>
        ))}
        {lina.campaigns.map((campaign) => (
          <tr key={campaign.id}>
            <th scope="row">Lina, {campaign.id}</th>
            <td>Journal</td>
            <td>{campaign.budget.trials.used}</td>
            <td>{campaign.budget.trials.used}</td>
          </tr>
        ))}
        {trials.unregistered.map((item) => (
          <tr key={item.source}>
            <th scope="row">Office backtests</th>
            <td title={item.note}>Stored</td>
            <td>{item.trials}</td>
            <td>{item.trials}</td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

function ExposureRow({ name, count }: { name: string; count: LinaExposureCount }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{count.rows}</td>
      <td>{count.latest ? formatDateTime(count.latest) : "None yet"}</td>
    </tr>
  );
}

function Exposure({ lina }: { lina: LinaStatus }) {
  return (
    <Panel
      title="What you were shown"
      note="A day counts as seen only when a stored record shows it. These tables only grow: the database refuses changes and deletions."
    >
      {lina.exposure === null ? (
        <p role="status">
          The tables are not in the database yet. Back it up, then apply the new migration with{" "}
          <code>pnpm --filter @trafind/database exec prisma migrate deploy</code>.
        </p>
      ) : (
        <Table columns={["Record", "Rows", "Latest"]}>
          <ExposureRow name="Mira's market descriptions" count={lina.exposure.miraSnapshots} />
          <ExposureRow name="Messages sent to you" count={lina.exposure.sentMessages} />
          <ExposureRow name="Office data reads" count={lina.exposure.apiReads} />
        </Table>
      )}
    </Panel>
  );
}

const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

/** One budget line as Rhea's limit bars show it. */
export function BudgetBar({ label, line, unit = "" }: { label: string; line: LinaBudgetLine; unit?: string }) {
  const share = line.limit > 0 ? Math.min(1, line.used / line.limit) : line.used > 0 ? 1 : 0;
  const used = Number.isInteger(line.used) ? String(line.used) : line.used.toFixed(1);
  return (
    <div className="limit">
      <span>{label}</span>
      <strong>
        {used}
        {unit} of {line.limit}
        {unit}
      </strong>
      <div className="limit-track" aria-hidden="true">
        <div className={share >= 1 ? "limit-full" : share >= 0.8 ? "limit-near" : undefined} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

/** A campaign's research budget; Rhea's room shows the same panel. */
export function CampaignBudget({ campaign }: { campaign: LinaCampaign }) {
  const { budget } = campaign;
  return (
    <Panel
      title={`Budget of ${campaign.id}`}
      note={`Only you raise these limits${budget.raises.length ? ` (raised on ${budget.raises.join(", ")})` : ""}. A run that overruns is still charged, and the campaign then starts nothing new.`}
    >
      <BudgetBar label="Ideas registered" line={budget.trials} />
      <BudgetBar label="Runs" line={budget.executions} />
      <BudgetBar label="Minutes of computing" line={budget.runtimeMinutes} unit=" min" />
      <BudgetBar label="Data requests" line={budget.dataRequests} />
      <p className="panel-actions">
        <span className={`mood mood-${budget.overdrawn ? "alert" : "good"}`}>
          {budget.overdrawn === null ? "Ledger not readable" : budget.overdrawn ? "Overdrawn: starts nothing new" : "Within its budget"}
        </span>
      </p>
    </Panel>
  );
}

function Campaign({ campaign, rules }: { campaign: LinaCampaign; rules: LinaStatus["rules"] }) {
  return (
    <>
      <Panel
        title={`Campaign ${campaign.id}`}
        note={`${campaign.market === "SPOT" ? "Spot" : "Futures"}, approved by you on ${campaign.approvedOn}. It holds ${campaign.alpha} of the market's error budget for ${campaign.rounds} confirmation rounds. Discovery uses ${campaign.batches.used} of its ${campaign.batches.of} batches.`}
      >
        <Table columns={["Batch", "Ideas", "Leads"]}>
          {campaign.batches.list.map((batch) => (
            <tr key={batch.batch}>
              <th scope="row">{batch.batch}</th>
              <td>{batch.trials}</td>
              <td>{batch.leads}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <CampaignBudget campaign={campaign} />
      <Panel
        title="Directions"
        note={`A direction closes after ${rules.closeAfterHypotheses} ideas and ${rules.closeAfterBatchesWithoutLead} batches in a row without a lead. Closed means not worth more budget now, never that the behaviour does not exist; only you reopen one.`}
      >
        <Table columns={["Direction", "Ideas", "Leads", "Too few days", "Rejected", "Failed", "State"]}>
          {campaign.directions.map((d) => (
            <tr key={d.direction}>
              <th scope="row">{d.label}</th>
              <td>{d.trials}</td>
              <td>{d.leads}</td>
              <td>{d.inconclusive}</td>
              <td>{d.rejected}</td>
              <td>{d.failed}</td>
              <td>{d.closedOn ? `Closed on ${d.closedOn}` : "Open"}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel
        title="Leads: candidates, not evidence"
        note="Each passed the discovery screen on years already seen, after many ideas were tried. Most such leads are luck or one effect counted many times. Only a confirmation round on unseen days can confirm one, and a confirmed behaviour is still not a strategy."
      >
        <Table columns={["Lead", "Direction", "Mean edge per day", "p", "Days"]}>
          {campaign.leads.map((lead) => (
            <tr key={lead.id}>
              <th scope="row" title={lead.id}>
                {lead.name} <span className="muted">(candidate)</span>
              </th>
              <td>{lead.direction}</td>
              <td>{pct(lead.meanExcess)}</td>
              <td>{lead.p.toFixed(4)}</td>
              <td>{lead.eventDays}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </>
  );
}

function Rounds({ lina }: { lina: LinaStatus }) {
  if (!lina.rounds.length) return null;
  return (
    <Panel
      title="Confirmation rounds"
      note="A round's members and rules were committed before its days, and it spends its share of the error budget whatever it finds. It runs once, after its slice ends, and only on days nobody was shown before its commit plus the embargo."
    >
      <Table columns={["Round", "Days kept unseen", "Kind", "Share", "Members", "State"]}>
        {lina.rounds.map((round) => (
          <tr key={round.id}>
            <th scope="row">{round.id}</th>
            <td>
              {round.holdout}, slice {round.slice}
            </td>
            <td>{round.label === "PROSPECTIVE" ? "Prospective" : "Retrospective"}</td>
            <td>{round.share ?? "Unknown"}</td>
            <td>
              <ul>
                {round.members.map((member) => (
                  <li key={member.id} title={member.id}>
                    {member.name}
                    {member.confirmed === null ? "" : member.confirmed ? ": confirmed, not yet a strategy" : ": not confirmed"}
                  </li>
                ))}
              </ul>
            </td>
            <td>{round.state === "RAN" ? "Ran" : "Waiting for its days"}</td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

export function LinaRoom() {
  return (
    <Loaded query={useLina()}>
      {(lina) => (
        <>
          <Rules lina={lina} />
          {lina.campaigns.map((campaign) => (
            <Campaign key={campaign.id} campaign={campaign} rules={lina.rules} />
          ))}
          <Rounds lina={lina} />
          <Holdouts lina={lina} />
          <Trials lina={lina} />
          <Exposure lina={lina} />
        </>
      )}
    </Loaded>
  );
}
