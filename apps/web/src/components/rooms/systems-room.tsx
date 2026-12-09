"use client";

import { useApiOnline, useDataStatus } from "@/hooks/use-office";
import { formatDateTime } from "@/lib/format";
import { isWorkerRunning } from "@/lib/team";
import { Panel } from "./parts";

function Service({ name, duty, running }: { name: string; duty: string; running: boolean | undefined }) {
  return (
    <li>
      <strong>{name}</strong>
      <span className={`mood mood-${running === undefined ? "busy" : running ? "good" : "alert"}`}>
        {running === undefined ? "Checking" : running ? "Running" : "Not running"}
      </span>
      <span className="muted">{duty}</span>
    </li>
  );
}

export function SystemsRoom() {
  const apiOnline = useApiOnline();
  const { data } = useDataStatus();
  const newest = data?.series
    .filter(({ interval }) => interval === "1m")
    .map(({ lastOpenTime }) => lastOpenTime)
    .sort()
    .at(-1);

  return (
    <Panel title="Services">
      <ul className="services">
        <Service name="API" duty="Answers every question from this office." running={apiOnline} />
        <Service
          name="Worker"
          duty={`Downloads candles and runs the practice accounts.${newest ? ` Newest minute stored: ${formatDateTime(newest)}.` : ""}`}
          // Without the API nobody can tell whether the worker runs.
          running={apiOnline && data ? isWorkerRunning(data) : undefined}
        />
      </ul>
    </Panel>
  );
}
