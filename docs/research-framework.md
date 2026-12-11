# Research framework

How every study from study 12 on is registered, run, judged and audited. Studies 1 to 11 and the
measurements kept their own scripts; their data use is recorded in the data ledger.

## Lifecycle

Hypothesis → pre-registration → data validation → historical research → statistical validation →
cost analysis → forward testing → decision.

1. **Hypothesis.** Write it as a research note (kind `IDEA`) in `apps/worker/src/research/research-notes.ts`:
   the behaviour, why it might exist, and what would disprove it.
2. **Pre-registration (one commit, before any run).**
   - Write a `StudySpec` (`packages/trading-core/src/research/study-spec.ts`) and its study definition, and
     add it to `apps/worker/src/research/studies/index.ts`.
   - Register its candidates in `apps/worker/src/research/candidates.ts`. Neighbours, run only to show
     stability, are not registered.
   - Add the data it will use to `apps/worker/src/research/data-ledger.ts`.
   - Add the rules in words to `docs/strategy-research.md`.
3. **Run.** `pnpm study <id>` runs the development period; `pnpm study <id> --hidden` runs the hidden
   period once. The runner does all of the following, and runs nothing if a check fails:
   - checks the spec;
   - checks that the spec and the register are committed and unchanged;
   - for confirmatory work, checks that the deciding period uses no month another study used;
   - loads and checks the data;
   - runs every candidate and neighbour at no, normal and double costs;
   - decides.
4. **Results commit.** Commit `apps/worker/research-results/<id>/` with a result section in
   `docs/strategy-research.md`, and a lesson in `research-notes.ts`.
5. **Forward test.** Only an ACCEPT goes on, under its own rules fixed before its first week, as in
   forward test 1. A forward ACCEPT earns 26 more weeks on paper, never real money directly.

## Two kinds of study

- **Behaviour** (`type: "behaviour"`): measures a market behaviour as events (`measureBehaviour`).
  - The detector receives only the `lookback` candles that end with the signal candle, so it can't see
    later ones.
  - Each event is measured from the next open over `horizon` candles, with funding, MAE and MFE.
  - Events of one coin never overlap, and events of one UTC day count once.
- **Strategy** (`type: "strategy"`): runs a `Strategy` through the trading engine (`runAll`, which
  calls `runBacktestEngine`), once with the account's limits and once signal-only (`signalOnly`). All
  fills, stops and funding come from the one code path.

Both kinds use the same families (trend, momentum, mean reversion, arbitrage, carry), statistics and
decision.

## Decision

`decideCandidate` applies the spec's pass rules in this order:

- **INCONCLUSIVE:** data is missing or failed its checks, or the sample is below `sampleMin`.
- **REJECT:** no profit at double costs.
- **INCONCLUSIVE:** any other rule fails:
  - the signal-only profit;
  - the deflated Sharpe ratio, counted over every registered candidate;
  - the Holm-adjusted p-value across the study's candidates;
  - the block-bootstrap share of resamples without profit;
  - the neighbours' sign;
  - the profit without the best five trades.
- **ACCEPT:** only for confirmatory work.

Exploratory work is capped at INCONCLUSIVE: it finds leads, it can't confirm them.

## Files

| Where | What | Committed |
| --- | --- | --- |
| `research-results/<id>/lock.json` | Spec hash, the commit that set the rules, each run's commit | Yes |
| `research-results/<id>/decision-<period>.json` | Decision, reasons and evidence of each candidate | Yes |
| `research-results/<id>/report-<period>.json` | Standard metrics of every run, hash of the trade or event file | Yes |
| `.study-cache/<id>/trades-<period>.json`, `events-<period>.json` | Every trade or event | No (too large); hash in the report |

- `pnpm research:compare` prints every candidate's decision.
- `pnpm research:audit` checks that:
  - each spec is unchanged since its first run;
  - each run came after the spec's commit;
  - the cached files match their hashes.

## Limits

- **Pair strategies** (Spot long with Futures short) need a two-account runner, which is not built yet.
- **Arbitrage beyond hourly closes** needs order-book data the project does not have.
- **History is already seen:** every Binance USDⓈ-M month to November 2026 is in the ledger, so confirmatory
  Futures work is forward by construction.
