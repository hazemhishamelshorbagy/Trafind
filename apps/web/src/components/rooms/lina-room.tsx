/**
 * What: Lina's room: her fixed rules, the trials counted so far, her holdouts, and the records
 * kept of what the office showed.
 * Why: It repeats committed rules, a committed report and stored rows. Nothing here runs
 * research, and nothing Lina finds trades.
 */
"use client";

import { useLina } from "@/hooks/use-office";
import { formatDateTime } from "@/lib/format";
import type { LinaExposureCount, LinaStatus } from "@/lib/types";
import { Figures, Loaded, Panel, Table } from "./parts";

const MARKETS = { SPOT: "Spot", FUTURES: "Futures" } as const;

function Rules({ lina }: { lina: LinaStatus }) {
  const { rules } = lina;
  const spent = (market: string) =>
    lina.campaigns.filter((campaign) => campaign.market === market).reduce((sum, campaign) => sum + campaign.alpha, 0);
  return (
    <Panel
      title="Error budget"
      note={`Fixed in ${rules.version} before any campaign. A campaign may not change these numbers, and you approve each campaign file before it starts.`}
    >
      <Figures
        items={[
          { label: "Per campaign", value: String(rules.campaignAlpha), note: `${rules.rounds} confirmation rounds of ${rules.campaignAlpha / rules.rounds}, spent whatever they find` },
          { label: "Spot, ever", value: `${spent("SPOT")} of ${rules.lifetimeAlphaPerMarket}`, note: "used by campaigns so far" },
          { label: "Futures, ever", value: `${spent("FUTURES")} of ${rules.lifetimeAlphaPerMarket}`, note: "used by campaigns so far" },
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
  return (
    <Panel
      title="Days kept unseen"
      note="Behaviours are confirmed only on these days. H1's days may have been seen in other ways, so a confirmation there is marked retrospective and does not lead to a forward test on its own."
    >
      <Table columns={["Holdout", "Market", "From", "To", "Kind", "Check"]}>
        {lina.rules.holdouts.map((holdout) => (
          <tr key={holdout.id}>
            <th scope="row">{holdout.id}</th>
            <td>{MARKETS[holdout.market]}</td>
            <td>{holdout.start}</td>
            <td>{holdout.end ?? "Open, in 6-month slices"}</td>
            <td>{holdout.kind === "RETROSPECTIVE" ? "Retrospective" : "Prospective"}</td>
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
  return (
    <Panel
      title="Trials counted so far"
      note="Every strategy ever tried here makes a lucky pass more likely, so every one is counted. A study registered after its run counts four times, because nothing shows what else was tried."
    >
      <Figures
        items={[
          { label: "Counted", value: String(trials.counted), note: `${trials.listed} listed` },
          { label: "Also reported at", value: trials.sensitivity.slice(1).join(" and "), note: "two and ten times as many" },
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

export function LinaRoom() {
  return (
    <Loaded query={useLina()}>
      {(lina) => (
        <>
          <Rules lina={lina} />
          <Holdouts lina={lina} />
          <Trials lina={lina} />
          <Exposure lina={lina} />
        </>
      )}
    </Loaded>
  );
}
