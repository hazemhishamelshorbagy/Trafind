# Research framework

How every study from study 12 on is registered, run, judged and audited. Studies 1 to 11 and the
measurements kept their own scripts; their data use is recorded in the data ledger.
Lina's behaviour discovery (Phase C) adds its own rules on top of these: see
`docs/lina-behaviour-discovery.md`.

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
- **Strategy** (`type: "strategy"`): runs a `Strategy` through the trading engine (`runGroups`, which
  calls `runBacktestEngine`), once with the account's limits and once signal-only (`signalOnly`). All
  fills, stops and funding come from the one code path. The study's `market` decides how: a Spot study
  pays the Spot fee (`SPOT_COSTS`), gets no funding and never opens a short; a Futures study uses
  `FUTURES_COSTS` and every funding event.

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

## Declarative strategies (discovery engine, stage A)

A strategy can be written as data, a `StrategySpec` (`trading-core/src/research/strategy-spec.ts`), instead of
code. This is what generated ideas (a grid now, AI later) will be: never code.

- **Vocabulary.** Features in `research/features.ts`: `close`, `return`, `ema`, `rsi`, `atr`, `volatility`, on
  `1h`, `4h` or `1d` candles built from the hourly ones. Conditions: `>`, `<`, `crossesAbove`, `crossesBelow`,
  nested in `all` and `any` (at most 3 deep, 6 comparisons a side). Stops: a share of the price or ATR times a
  multiple. Funding, open interest, cross-coin rank and basis are refused until a later stage wires their data.
- **Validation.** `validateStrategySpec(spec, market)` refuses unknown fields and features, a short on Spot, a
  missing stop, and a feature that needs more candles than the fixed `lookback`.
- **Meaning.** At each decision (every candle close, or each Sunday's daily close with `decideEvery: "week"`)
  the conditions give the side wanted until the next one. Every hour the compiled strategy closes a position
  on the wrong side and opens one, with its stop, when flat; `entryWindowHours` limits entries to the first
  hours after a decision.
- **Same window everywhere.** The features always see the `lookback` candles that end at the decision, so a
  decision is the same whenever it is computed. Tests check this, and that candles after a decision never
  change it.
- **One idea, one form.** `canonicalSpec` sorts keys and the parts of `all` and `any`; its hash will
  de-duplicate generated ideas.
- **Trusted because checked.** `compileStrategy` gives the engine's `Strategy`. Written as a spec, study 12's
  strategy reproduces its stored result exactly (+$1,049.68 and 1,413 trades at double costs; signal-only
  +$1,022.02): `npx tsx apps/worker/src/research/check-compiler.ts`, which needs study 8's cache.

## Strategy discovery (Quinn, stage B)

Generated hypotheses go through the same pipeline as hand-written ones. Nothing new decides, sizes,
fills or charges a trade.

1. **Plan.** `pnpm discover plan <batch> <template> '<axes json>'` expands a template
   (`trading-core/src/research/strategy-grid.ts`: `own-trend-weekly`, `ema-trend-4h`, `rsi-reversion-4h`)
   over a grid into `apps/worker/src/research/batches/<batch>.json`. Each grid point is one hypothesis:
   - its id is `g-` and 12 hex digits of the SHA-256 of its market and `canonicalSpec`, so one idea has
     one id;
   - a point already registered by an earlier batch is listed under `duplicates` and not registered again;
   - a point that fails `validateStrategySpec` is listed under `refused`, with reasons, and never runs;
   - each point names its neighbours (one grid step away on one axis); one without any is refused;
   - at most 40 a batch, Futures only for now, on study 8's point-in-time blocks (`research/universe.ts`).
2. **Register.** Commit the batch file. From that commit every hypothesis in it is in `candidates.ts`
   (`batchCandidates`) and the data ledger, so the deflated Sharpe of every later study counts it, whatever
   becomes of it.
3. **Run.** `pnpm study d-<batch>`. The batch is an exploratory `StudySpec` whose spec file is the batch
   file, so the lock refuses an edited batch. Each hypothesis is compiled (`compileStrategy`) and run by
   `runGroups` at three cost levels, as an account and signal-only; Holm is taken over the batch, the
   deflated Sharpe over every registered candidate, and each hypothesis is judged against its own
   neighbours (`neighboursOf`). Rules: study 12's.
4. **Keep.** Results are saved like any study's. A run that throws keeps its attempt in `lock.json` and its
   error in `failure-<period>.json`; its hypotheses show as `FAILED` and stay counted.
5. **Show.** `pnpm research:sync` copies batches and trials into `research_batches` and `research_trials`
   (never deleting); Quinn's room shows them through `GET /api/research/discovery`. `pnpm discover list`
   prints the same in the terminal.

A **lead** is a hypothesis whose only reason is that its batch was exploratory. It is not an acceptance:
it needs a confirmatory study with its own rules commit on data nobody has seen, and only then a forward
test. Nothing in the office plans, runs or approves a batch.

## Files

| Where | What | Committed |
| --- | --- | --- |
| `research-results/<id>/lock.json` | Spec hash, the commit that set the rules, each run's commit | Yes |
| `research-results/<id>/decision-<period>.json` | Decision, reasons and evidence of each candidate | Yes |
| `research-results/<id>/report-<period>.json` | Standard metrics of every run, hash of the trade or event file | Yes |
| `.study-cache/<id>/trades-<period>.json`, `events-<period>.json` | Every trade or event | No (too large); hash in the report |
| `research-results/<id>/failure-<period>.json` | The error of a run that failed | Yes |
| `src/research/batches/<batch>.json` | A discovery batch: its generator, hypotheses, refused points and duplicates | Yes, before its run |

- `pnpm research:compare` prints every candidate's decision.
- `pnpm research:audit` checks that:
  - each spec is unchanged since its first run;
  - each run came after the spec's commit;
  - the cached files match their hashes.

## Limits

- **Pair strategies** (Spot long with Futures short) need a two-account runner, which is not built yet.
- **Arbitrage beyond hourly closes** needs order-book data the project does not have.
- **Discovery** runs Futures batches only: Spot needs its own point-in-time coin list and cache. Its features
  are price-only (no funding, open interest, cross-coin rank or basis yet), and its only generator is a grid;
  an AI generator would write batch files through the same checks. Behaviour discovery (Lina) is not built.
- **History is already seen:** every Binance USDⓈ-M month to November 2026 is in the ledger, so confirmatory
  Futures work is forward by construction.
