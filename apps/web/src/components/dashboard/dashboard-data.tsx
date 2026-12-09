"use client";

import Link from "next/link";
import { offices } from "@/data/layout";
import { AccountQueryFeedback, PaperAccountCard } from "@/components/dashboard/account-presentation";
import { usePaperAccounts } from "@/hooks/use-paper-accounts";
import { BackendStatusIndicator } from "@/components/backend-status";

export default function DashboardData() {
  const {
    data: accounts,
    isPending,
    isError,
    isFetching,
    refetch,
  } = usePaperAccounts();

  const lockedAccounts = accounts?.filter(
    (account) => account.risk.maxDrawdownLocked,
  ) ?? [];
  const activeCount = accounts?.filter(
    (account) => account.status === "active",
  ).length;
  const pausedCount = accounts?.filter(
    (account) => account.status === "paused",
  ).length;

  return (
    <div className="reception-workspace">
      <section className="reception-hero">
        <div className="hero-copy">
          <span className="eyebrow">COMPANY HEADQUARTERS / RECEPTION</span>
          <h2>Operating overview</h2>
          <p>
            A verified view of paper accounts, risk controls, and recorded
            company activity.
          </p>
        </div>
        <div className="operational-status">
          <span className="eyebrow">SERVICE AVAILABILITY</span>
          <BackendStatusIndicator location="topbar" />
          <p>API health only. Worker and exchange-feed health are not exposed.</p>
        </div>
      </section>

      <AccountQueryFeedback
        pending={isPending}
        error={isError}
        hasData={accounts !== undefined}
        onRetry={() => void refetch()}
      />

      {isFetching && !isPending && !isError && (
        <p className="refresh-indicator" role="status">
          Refreshing account records...
        </p>
      )}

      <section className="reception-summary" aria-label="Account overview">
        <article className="summary-stat">
          <span className="eyebrow">PAPER ACCOUNTS</span>
          <strong>{accounts === undefined ? "-" : accounts.length}</strong>
          <span>Accounts returned by the API</span>
        </article>
        <article className="summary-stat">
          <span className="eyebrow">ACTIVE</span>
          <strong>{activeCount ?? "-"}</strong>
          <span>Trading status</span>
        </article>
        <article className="summary-stat">
          <span className="eyebrow">PAUSED</span>
          <strong>{pausedCount ?? "-"}</strong>
          <span>Trading status</span>
        </article>
        <article className="summary-stat">
          <span className="eyebrow">RISK LOCKED</span>
          <strong>{accounts === undefined ? "-" : lockedAccounts.length}</strong>
          <span>Persistent max-drawdown locks</span>
        </article>
      </section>

      {lockedAccounts.length > 0 && (
        <section className="risk-alert-panel" aria-labelledby="reception-risk-title">
          <div className="section-heading">
            <div>
              <span className="eyebrow">ATTENTION REQUIRED</span>
              <h2 id="reception-risk-title">Persistent risk locks</h2>
            </div>
            <Link className="text-link" href="/offices/risk-management">
              Open Risk Management
            </Link>
          </div>
          <div className="risk-alert-list">
            {lockedAccounts.map((account) => (
              <div className="risk-alert-row" key={account.id}>
                <span className="risk-alert-mark" aria-hidden="true">!</span>
                <div>
                  <strong>{account.name}</strong>
                  <span>{account.risk.riskLockReason ?? "Lock reason unavailable"}</span>
                </div>
                <span className="office-badge state-locked">Risk locked</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="reception-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">PORTFOLIO DESK</span>
            <h2>Account overview</h2>
            <p>Per-account values from the last persisted processing cycle.</p>
          </div>
          <Link className="text-link" href="/offices/trading-floor">
            Visit Trading Floor
          </Link>
        </div>

        {accounts?.length === 0 ? (
          <div className="state-panel">
            <span className="eyebrow">NO ACCOUNTS ON FILE</span>
            <h3>No paper accounts are available</h3>
            <p>
              The dashboard will display account data here when it is returned
              by the API.
            </p>
          </div>
        ) : (
          <div className="account-card-list">
            {accounts?.map((account) => (
              <PaperAccountCard
                key={account.id}
                account={account}
                focus="overview"
              />
            ))}
          </div>
        )}
      </section>

      <section className="directory-preview">
        <div className="section-heading">
          <div>
            <span className="eyebrow">OFFICE DIRECTORY</span>
            <h2>Visit a department</h2>
          </div>
        </div>
        <div className="office-shortcuts">
          {offices.map((office) => (
            <Link
              className="office-shortcut"
              href={`/offices/${office.slug}`}
              key={office.slug}
            >
              <span className="directory-code">{office.code}</span>
              <span className="shortcut-copy">
                <strong>{office.name}</strong>
                <small>{office.responsibility}</small>
              </span>
              <span className={`directory-status ${office.status}`}>
                {office.status}
              </span>
            </Link>
          ))}
          <Link className="office-shortcut" href="/meeting-rooms">
            <span className="directory-code">MR</span>
            <span className="shortcut-copy">
              <strong>Meeting Rooms</strong>
              <small>Dedicated spaces for planned reviews</small>
            </span>
            <span className="directory-status planned">planned</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
