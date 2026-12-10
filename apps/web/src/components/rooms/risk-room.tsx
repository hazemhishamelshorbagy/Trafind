"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { paperAccountsQueryKey, usePaperAccounts } from "@/hooks/use-paper-accounts";
import { rearmPaperAccountRiskLock } from "@/lib/client";
import { NEAR_LIMIT } from "@/lib/team";
import type { PaperAccount } from "@/lib/types";
import { Loaded, Panel } from "./parts";

function Limit({ label, used, limit }: { label: string; used: number | null; limit: number }) {
  // The API reports a gain as a negative loss.
  const loss = Math.max(0, used ?? 0);
  const share = Math.min(1, loss / limit);
  return (
    <div className="limit">
      <span>{label}</span>
      <strong>{used === null ? "Not known yet" : `${loss.toFixed(2)}% of the ${limit}% limit`}</strong>
      <div className="limit-track" aria-hidden="true">
        <div
          className={share >= 1 ? "limit-full" : share >= NEAR_LIMIT ? "limit-near" : undefined}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}

function AccountRisk({ account }: { account: PaperAccount }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const { risk } = account;
  const unlock = useMutation({
    mutationFn: () => rearmPaperAccountRiskLock(account.id),
    onSuccess: () => {
      setAsking(false);
      return queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey });
    },
  });

  return (
    <Panel title={account.name}>
      <Limit label="Lost today" used={risk.dailyLossPercent} limit={risk.dailyLossLimitPercent} />
      <Limit
        label="Below its highest value"
        used={risk.currentDrawdownPercent}
        limit={risk.maxDrawdownLimitPercent}
      />
      <p className="panel-actions">
        <span className={`mood mood-${risk.maxDrawdownLocked ? "alert" : "good"}`}>
          {risk.maxDrawdownLocked ? "Locked after a large loss" : "Not locked"}
        </span>
        {risk.maxDrawdownLocked && !asking && (
          <button type="button" className="button" onClick={() => setAsking(true)}>
            Unlock…
          </button>
        )}
        {asking && (
          <>
            <span>The account will be allowed to buy again.</span>
            <button
              type="button"
              className="button button-danger"
              disabled={unlock.isPending}
              onClick={() => unlock.mutate()}
            >
              Unlock account
            </button>
            <button type="button" className="button" onClick={() => setAsking(false)}>
              Keep locked
            </button>
          </>
        )}
        {unlock.isError && <span role="alert">{unlock.error.message}</span>}
      </p>
    </Panel>
  );
}

export function RiskRoom() {
  return (
    <Loaded query={usePaperAccounts()}>
      {(accounts) =>
        accounts.length === 0 ? (
          <Panel title="Nothing to watch">
            <p className="muted">Theo (Spot) or Felix (Futures) can open a practice account.</p>
          </Panel>
        ) : (
          accounts.map((account) => <AccountRisk key={account.id} account={account} />)
        )
      }
    </Loaded>
  );
}
