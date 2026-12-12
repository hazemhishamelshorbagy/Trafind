# Lina: behaviour discovery (Phase C)

The approved design is Revision 5 of the Phase C design doc (approved 2026-12-12, decisions B1 to B11
taken as recommended). This file keeps what the code relies on. Nothing here trades: Lina finds
and confirms market behaviours, and a confirmed behaviour still needs its own forward test.

## Rules v2 (`packages/trading-core/src/research/lina-rules.ts`)

`LINA_RULES` is `LINA_RULES_V2`, approved by the user on 2026-12-12 after the C1b calibration of
v1 (see "Confirmation statistics" below). v1 stays frozen in the code for the record; no campaign
or hypothesis was ever registered under it.

| Rule | Value |
| --- | --- |
| Alpha per campaign | 0.05, over 4 confirmation rounds of 0.0125 each, spent whatever the result |
| Lifetime alpha per market | 0.10 (two campaigns); Spot and Futures are separate campaigns |
| Discovery screen | S = 0.20 over K = 8 batches of at most 12 hypotheses, Holm at a per-batch level chosen by calibration (B7); null passage upper bound 25% |
| Discovery data | 2021-01-01 to 2026-12-10, split in two halves per root; one material retry per root |
| Confirmation | p = max(e-process on z clipped to ±3 discovery spreads, block bootstrap with 20-day blocks), Holm at alpha / R; 20-day embargo |
| Deflated Sharpe | DSR* = Φ(SR̂√(T−1)/√v − √(2 ln N)) ≥ 0.95, reported at N, 2N and 10N |
| Directions | closed after 24 hypotheses and two batches in a row without a lead; only the user reopens |
| Trials N | studies 1 to 12 and every later registered trial; an INCOMPLETE study counts 4× |
| Holdouts | H1 Spot 2018-01-01 to 2020-09-14 (retrospective; see the C0 check below), H2 Spot from 2026-12-11, H3 Futures from 2027-06-15, in 6-month slices |

A campaign file must pass `validateCampaign`: it uses these numbers unchanged and fits in what its
market has left of the lifetime alpha. The user approves it before its first registration.

A RETROSPECTIVE confirmation (H1) may be handed on only with that label; a forward test needs a
later PROSPECTIVE confirmation (H2 or H3).

## Hypotheses (C1)

A hypothesis is a `BehaviourSpec` (`packages/trading-core/src/research/behaviour-spec.ts`): JSON
data, never code.

- **Inputs:** open, high, low, close, volume; return over n candles; body and wick shares,
  direction, run length, engulfing, inside bar, doji; relative volume, EMA, RSI, ATR, volatility;
  on Futures only, the last funding rate, the mean of the last k funding rates, and the open
  interest change (restored archive times only; a missing value is never carried forward). No
  time-of-day, weekday or month input exists.
- **Operators:** lag, diff, ratio, rolling mean, min, max, standard deviation, z-score, and rank
  across coins at the same candle time; comparisons `>` and `<`; `and`. Operators nest at most
  3 deep, and every n comes from a fixed ladder (2, 3, 5, 6, 10, 14, 20, 30, 50, 100, 200).
- **Factor:** one step, or a sequence of up to three, each later step 1 to 10 candles after the
  one before. **Combination:** two registered factors joined by AND, naming both parents.
- **Regime filters:** trend (close against its 200-candle EMA), volatility (20-candle volatility
  against its 100-candle mean), volume (20-candle relative volume against 1), and on Futures
  funding (mean of the last three rates: positive, negative, or beyond ±0.05%).
- **Candles:** 1h, 4h or 1d. Weekly candles are not supported yet.
- **Horizon:** 1, 2, 3, 6, 12 or 24 candles; entry at the next open, exit at the open after.

The id is `h-` and 12 hex digits of the SHA-256 of the canonical form. Equal specs give one
form: `a < b` is written `b > a`, `and` lists are flat and sorted, a combination's factors and
parents are sorted, and key order does not matter. The id includes the whole measurement block.

**No lookahead.** `behaviourSpecLookback` gives the candles a spec needs. Every value at a
candle uses only that candle and the ones before it inside that window; funding and open
interest are taken up to the candle's close. Indicators see three times their period, so a
value never depends on where a series starts. Tests remove all later data and check that no
signal changes, for every input, operator, sequence step and regime.

**Measurement blocks** (`measurement-block.ts`): six frozen v2 blocks, Spot and Futures × net,
hit rate and Sharpe. Each measures a position as **1x isolated with liquidation** at double
costs (Spot 0.6%, Futures 0.4% per round trip), with funding on Futures. A Futures position that
reaches the paper engine's liquidation price loses its margin, so a loss is never beyond
`-1 - costs`. A spec must use one of these blocks unchanged; a block without the cap is refused.

`measureBehaviourSpec` gives the events and, for each UTC day, `x` (the events' mean net), `y`
(the same position from every candle of the universe that day), `z = (1 + x) / max(1 + y, 0.05)
- 1` and `d = x - y`. The tests on them (both legs, Holm, DSR*) arrive in C1b.

## Confirmation statistics (C1b)

`packages/trading-core/src/research/lina-statistics.ts` and `alpha-ledger.ts`:

- **Leg 1** (`leg1`): an e-process on the daily relative return z, `W_t = W_(t-1)(1 + λ_t z_t)`.
  The betting rule `half-kelly-clipped-v1` is half Kelly from a running mean and second moment
  of z, seeded with 20 pseudo-days of the member's discovery result, clipped to `[0, 1/(2b)]`.
  `λ_t` reads only `z_1..z_(t-1)`. One stream uses Ville's inequality on the maximum; several
  streams use Markov's on their mean final wealth.
- **Streams** (`streamCount`): event-days are the UTC days of the signal candles. The last exit
  of day D is at D + 1 day + horizon·c and the first entry of day D + H at D + H days + c, so
  `H = 1 + ceil((horizon - 1)·c / 1 day)`: one stream for a 1-candle horizon on daily candles,
  two for 24 hours on hourly candles.
- **Loss bound** (`relativeLossBound`): `b = 1 + c / 0.05`, not the design's `1 + c`. A day that
  loses its whole margin has `1 + x = -c`, and the denominator floor of 0.05 gives
  `z = -1 - c / 0.05`. Leg 1 refuses a z below `-b`.
- **Leg 2** (`leg2`): recentred moving-block bootstrap of mean d, blocks of 20 days, 10,000
  samples, the measurement block's seed; p is `(count + 1) / (samples + 1)`.
- **A round** (`decideRound`): Holm at the round's share across every member's
  `max(p_e, p_b)` and every combination's test against its parent. A member is confirmed only
  if its entry is rejected, its parent test (if any) is rejected, its mean net is above 0, and,
  for a Sharpe primary, `DSR* = Φ(SR √(T-1)/√v − √(2 ln N)) ≥ 0.95` with at least 40
  event-days. Every condition can only remove a confirmation.
- **Alpha ledger** (`spendRound`): each round of a campaign spends 0.0125 once; a campaign
  never spends beyond 0.05; a market's campaigns never commit beyond 0.10. A refused round
  does not run.
- **Screen** (`screenBatch`, `leadGuards`): Holm at S / K = 0.025 across a batch, failed trials at
  p = 1; then Revision 3's guards: 100 event-days, positive without the best five days,
  positive in at least 6 of 8 blocks, and grid neighbours of the same sign.

**Calibration** (`lina-calibration.ts`, `pnpm research:lina-calibration`): section 6.9's
generators (real daily Futures returns from 2021-01-01 to 2026-11-30 in 20-day blocks; a
GARCH(1,1) Student-t factor model with a persistent regime; an edge that flips with the regime
and averages zero; planted edges), 1,000 campaigns per market and generator, 200 per planted
size. Each campaign runs eight batches of twelve trials with the screen and guards, then four
rounds on later days of the same series with the embargo, both legs, Holm and the ledger.
Signals are random coin-days: proposers, the pre-screen and the data split arrive in C2, and
the calibration runs again then. Results: `apps/worker/research-results/lina-c1b/`.

**Finding: Leg 1 has no power as designed.** The cap `λ ≤ 1/(2b)`, about 0.46, is needed
because one day can lose the whole margin, but daily excess returns spread about 1 to 3%. The
Kelly fraction is then tens of times the cap, and wealth grows about `λ·μ` a day instead of
`s²/2`, so section 6.8's power table does not hold. On i.i.d. days with a daily Sharpe of 0.5
and 160 days, Leg 1 confirmed 0% at the level of a 5-member round. Testing a clipped
`z̃ = clip(z, -k, k)` instead, with k fixed in the rules before any data (b = k), restores
power: about 40 to 85% at a daily Sharpe of 0.4 for k = 0.05. Its proven null becomes
`E[z̃ | F] ≤ 0`; Leg 2 on unclipped d and the mean-net condition still guard the plain mean.
This changes lina-rules and needs the user's decision before C4.

**Calibration v1 result** (`apps/worker/research-results/lina-c1b/calibration.md`):

- Leg 1 false confirmation: 0 of 1,000 campaigns for every generator and market (upper bound
  0.4%). This passes, but only because Leg 1 confirms nothing: no planted edge up to a daily
  Sharpe of 0.4 was confirmed, although 92 to 100% of those with 0.2 or more became leads.
- Screen null passage: 7% (real, Spot), 22% (real, Futures), 28 to 29% (factor model). The
  factor model's upper bounds, 31%, fail the 25% rule: blocking issue B7.
- Bootstrap uniformity: passes on the factor model and on real Futures returns; fails on real
  returns with Spot's long-only trials (KS p 0.0004).

C4 needs the user's decisions on the Leg 1 test and on B7 first.

## Registration

- Discovery is registered by the insert-only journal (research batches and trials).
- Each confirmation round's rules are committed to git before its slice begins. Days before that
  commit plus the 20-day embargo cannot confirm anything.

## Exposure records (C0)

Holdout days count as exposed only when a stored record shows that they were shown. These tables
are insert-only: a trigger refuses update, delete and truncate.

| Table | What it keeps |
| --- | --- |
| `mira_snapshots` | Each new market description Mira gave, per coin: the data range, markets used, generator, content, its SHA-256 and the previous snapshot's hash. A row is written only when the content changes. `createdAt` is the database clock and is the information date. |
| `sent_messages` | Every delivered daily report, check-in and alert, with the symbols it names. |
| `api_read_log` | Each successful GET of market, backtest, paper-trading or research data: path, market fields of the query, status and time. No address, header or token. |

Recording never breaks or delays a response or an alert; failures are only logged.

## C0 check: trials and H1

`pnpm research:lina-c0` writes `apps/worker/research-results/lina-c0/` from committed sources:

- **N = 238.** Studies 1 to 11 were registered after their runs, so they are INCOMPLETE and count
  4×. Study 12, forward test 1 and batch b1 are complete. Seven office backtests found in
  `backtest_runs` are added.
- **H1 was shortened.** Studies 6 and 7 read Spot candles from 2020-09-15 and 2020-11-02 to warm
  their indicators up, so the design's 2018-01-01 to 2020-12-31 was not clean. On 2026-12-12 the
  user decided that H1 ends 2020-09-14; no study read Spot data before 2020-09-15.
