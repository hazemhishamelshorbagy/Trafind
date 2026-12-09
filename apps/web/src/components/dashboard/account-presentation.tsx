import type { PaperAccount } from "@/lib/types";

const moneyFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const signedMoneyFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

const quantityFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 6,
});

const percentFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

const limitPercentFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(
  value: number | null | undefined,
  signed = false,
) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }

  const formatted = (signed ? signedMoneyFormatter : moneyFormatter).format(value);
  return `${formatted} USDT`;
}

function formatQuantity(value: number) {
  return quantityFormatter.format(value);
}

function formatPercent(value: number | null, signed = true) {
  return value === null || !Number.isFinite(value)
    ? "Unavailable"
    : `${(signed ? percentFormatter : limitPercentFormatter).format(value)}%`;
}

function formatProcessedTime(value: string | null) {
  if (!value) {
    return "No processed candle recorded";
  }

  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    return "Unavailable";
  }

  return `${timestamp.toISOString().replace("T", " ").replace("Z", " UTC")}`;
}

function DataPoint({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative";
}) {
  return (
    <div className="data-point">
      <span>{label}</span>
      <strong className={tone ? `value-${tone}` : undefined}>{value}</strong>
    </div>
  );
}

export function AccountHeading({ account }: { account: PaperAccount }) {
  return (
    <div className="account-heading">
      <div className="account-title">
        <span className="account-symbol">{account.symbol}</span>
        <h3>{account.name}</h3>
        <p>
          {account.marketType === "spot" ? "Spot" : "USD-M Futures"}
          <span aria-hidden="true">/</span>
          {account.strategyName}
        </p>
      </div>
      <div className="account-badges">
        <span className={`office-badge state-${account.status}`}>
          {account.status}
        </span>
        {account.risk.maxDrawdownLocked && (
          <span className="office-badge state-locked">Risk locked</span>
        )}
      </div>
    </div>
  );
}

export function FinancialSummary({ account }: { account: PaperAccount }) {
  return (
    <div className="account-data-grid financial-grid">
      <DataPoint label="Equity" value={formatMoney(account.equity)} />
      <DataPoint label="Cash" value={formatMoney(account.cash)} />
      <DataPoint
        label="Realized PnL"
        value={formatMoney(account.realizedPnl, true)}
        tone={account.realizedPnl > 0 ? "positive" : account.realizedPnl < 0 ? "negative" : undefined}
      />
      <DataPoint
        label="Unrealized PnL"
        value={formatMoney(account.unrealizedPnl, true)}
        tone={
          account.unrealizedPnl === null
            ? undefined
            : account.unrealizedPnl > 0
              ? "positive"
              : account.unrealizedPnl < 0
                ? "negative"
                : undefined
        }
      />
    </div>
  );
}

export function PositionSummary({
  account,
  compact = false,
}: {
  account: PaperAccount;
  compact?: boolean;
}) {
  const { position } = account;

  return (
    <section className={`account-subpanel${compact ? " compact" : ""}`}>
      <div className="subpanel-heading">
        <div>
          <span className="eyebrow">POSITION</span>
          <h4>{position.hasOpenPosition ? "Open position" : "Flat"}</h4>
        </div>
        {position.hasOpenPosition && position.direction && (
          <span className="direction-label">{position.direction}</span>
        )}
      </div>
      {position.hasOpenPosition ? (
        <div className="account-data-grid position-grid">
          <DataPoint label="Quantity" value={formatQuantity(position.quantity)} />
          <DataPoint
            label="Entry price"
            value={formatMoney(position.entryPrice)}
          />
          <DataPoint
            label="Last mark"
            value={formatMoney(position.markPrice)}
          />
          <DataPoint
            label="Position unrealized PnL"
            value={formatMoney(position.unrealizedPnl, true)}
            tone={
              position.unrealizedPnl === null
                ? undefined
                : position.unrealizedPnl > 0
                  ? "positive"
                  : position.unrealizedPnl < 0
                    ? "negative"
                    : undefined
            }
          />
        </div>
      ) : (
        <p className="subpanel-note">
          No open position. Position prices and PnL are not applicable.
        </p>
      )}
    </section>
  );
}

export function RiskSummary({
  account,
  compact = false,
}: {
  account: PaperAccount;
  compact?: boolean;
}) {
  const { risk } = account;
  const lockDescription = risk.maxDrawdownLocked
    ? risk.riskLockReason === "MAX_DRAWDOWN_LIMIT"
      ? "Max drawdown limit"
      : "Lock reason unavailable"
    : "No persistent risk lock";

  return (
    <section className={`account-subpanel risk-subpanel${compact ? " compact" : ""}`}>
      <div className="subpanel-heading">
        <div>
          <span className="eyebrow">RISK CONTROLS</span>
          <h4>Account risk</h4>
        </div>
        <span className={`lock-state${risk.maxDrawdownLocked ? " is-locked" : ""}`}>
          {risk.maxDrawdownLocked ? "Locked" : "Not locked"}
        </span>
      </div>
      <div className="risk-values">
        <div className="risk-value">
          <span>Daily loss</span>
          <strong>{formatPercent(risk.dailyLossPercent)}</strong>
          <small>
            {formatMoney(risk.dailyLossAmount, true)} /{" "}
            {formatPercent(risk.dailyLossLimitPercent, false)} limit
          </small>
        </div>
        <div className="risk-value">
          <span>Current drawdown</span>
          <strong>{formatPercent(risk.currentDrawdownPercent)}</strong>
          <small>
            {formatMoney(risk.currentDrawdownAmount, true)} /{" "}
            {formatPercent(risk.maxDrawdownLimitPercent, false)} limit
          </small>
        </div>
      </div>
      <p className="risk-reason">{lockDescription}</p>
      {!compact && (
        <p className="sign-convention">
          Negative values indicate equity above the relevant baseline or peak.
        </p>
      )}
    </section>
  );
}

export function AccountFreshness({ account }: { account: PaperAccount }) {
  return (
    <div className="account-freshness">
      <span className="freshness-mark" aria-hidden="true" />
      <div>
        <strong>Last processed candle</strong>
        <span>{formatProcessedTime(account.lastProcessedOpenTime)}</span>
      </div>
      <p>Metrics reflect persisted account state, not guaranteed live prices.</p>
    </div>
  );
}

export function PaperAccountCard({
  account,
  focus,
  children,
}: {
  account: PaperAccount;
  focus: "overview" | "trading" | "risk" | "finance";
  children?: React.ReactNode;
}) {
  return (
    <article className="paper-account-card">
      <AccountHeading account={account} />
      {focus === "overview" && (
        <>
          <FinancialSummary account={account} />
          <div className="account-overview-lower">
            <PositionSummary account={account} compact />
            <RiskSummary account={account} compact />
          </div>
        </>
      )}
      {focus === "trading" && (
        <>
          <FinancialSummary account={account} />
          <PositionSummary account={account} />
        </>
      )}
      {focus === "risk" && (
        <>
          <PositionSummary account={account} compact />
          <RiskSummary account={account} />
        </>
      )}
      {focus === "finance" && (
        <>
          <FinancialSummary account={account} />
          <PositionSummary account={account} compact />
        </>
      )}
      <AccountFreshness account={account} />
      {children}
    </article>
  );
}

export function AccountQueryFeedback({
  pending,
  error,
  hasData,
  onRetry,
}: {
  pending: boolean;
  error: boolean;
  hasData: boolean;
  onRetry: () => void;
}) {
  if (pending && !hasData) {
    return (
      <div className="state-panel" role="status">
        <span className="eyebrow">HEADQUARTERS DATA</span>
        <h3>Loading account information</h3>
        <p>Requesting the latest persisted account state.</p>
      </div>
    );
  }

  if (error && !hasData) {
    return (
      <div className="state-panel state-panel-error" role="alert">
        <span className="eyebrow">DATA UNAVAILABLE</span>
        <h3>Account information could not be loaded</h3>
        <p>Check the API connection and try again.</p>
        <button className="text-button" type="button" onClick={onRetry}>
          Retry request
        </button>
      </div>
    );
  }

  if (error && hasData) {
    return (
      <p className="stale-data-notice" role="status">
        Refresh failed. The account information below may be cached.
      </p>
    );
  }

  return null;
}

export function AccountEmptyState() {
  return (
    <div className="state-panel">
      <span className="eyebrow">TRADING FLOOR</span>
      <h3>No paper accounts</h3>
      <p>No account data is available to display in this office.</p>
    </div>
  );
}
