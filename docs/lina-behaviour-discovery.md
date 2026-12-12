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
- **Screen** (`screenBatch`, `leadGuards`): Holm at the rules' per-batch level (v3: 0.0125; v2 used 0.015) across a
  batch, failed trials at p = 1; then Revision 3's guards: 100 event-days, positive without the best five days,
  positive in at least 6 of 8 blocks, and grid neighbours of the same sign.

**Calibration** (`lina-calibration.ts`, `pnpm research:lina-calibration`): section 6.9's
generators (real daily Futures returns from 2021-01-01 to 2026-11-30 in 20-day blocks; a
GARCH(1,1) Student-t factor model with a persistent regime; an edge that flips with the regime
and averages zero; planted edges), 1,000 campaigns per market and generator, 200 per planted
size. Each campaign runs eight batches of twelve trials with the screen and guards, then four
rounds on later days of the same series with the embargo, both legs, Holm and the ledger.
Signals are random coin-days: proposers, the pre-screen and the data split arrive in C2, and
the calibration runs again then. Results: `apps/worker/research-results/lina-c1b/`.

**Calibration of v1, and why v2 exists.** The first run, under v1, found three problems:

1. Leg 1 had no power. The cap `λ ≤ 1/(2b)`, about 0.46, is needed because one day can lose the
   whole margin, but daily excess returns spread about 1 to 3%, so wealth grows about `λ·μ` a
   day instead of section 6.8's `s²/2`. No planted edge up to a daily Sharpe of 0.4 was confirmed.
2. The screen passed 28 to 29% of null campaigns on the factor model (upper bound 31%), beyond
   the 25% rule: blocking issue B7.
3. The bootstrap's p-values were not uniform on real returns. The daily excess d is strongly
   skewed (skew about ±2.9: single coins jump), so one-sided tests are too strict for longs and
   too loose for shorts (8.7% at the 5% level). A plain t test, percentile and basic bootstraps,
   shorter blocks and bootstrap-t all failed the same way: it is the data, not the method.

Rules v2 answers them. Leg 1 tests `z̃ = clip(z, -k, k)` with `k = 3 ×` the member's discovery
spread of z, fixed in the round file (`leg1Clipped`); its proven null is `E[z̃ | F] ≤ 0`, and a
fixed k = 5% was rejected because clipping a long left tail would raise the mean of shorts.
The per-batch screen level was chosen on separate tuning seeds: 0.015 is the largest level of
the ladder whose upper bound is at most 25% for every generator and market. Bootstrap
uniformity is reported only; the screen is judged end to end on real returns instead, and in
confirmation Leg 2 can only remove.

**Calibration of v2** (`apps/worker/research-results/lina-c1b/calibration.md`), 1,000 campaigns
per generator and market on seeds other than the tuning run's; every pass rule holds:

- Leg 1 false confirmation: at most 1 in 1,000 campaigns (upper bound 0.6%, rule 5%), on real
  returns with shorts included.
- Screen null passage: 4.5% (real, Spot), 15.2% (real, Futures), 19% (factor model); upper
  bounds at most 22%.
- Power: a planted daily Sharpe of 0.3 is confirmed 54% (Spot) to 69% (Futures) of the time,
  0.4 is confirmed 89 to 94%; 0.2 only 12 to 21%.
- An edge that flips with the regime and averages zero (true H0', false H0), tested directly in
  every round: Leg 1 alone confirms it in 12% of campaigns, both legs in 4% (Spot) and 7%
  (Futures). No proof covers this case; after the screen it reaches a round in under 2%.

## Lineage, data split, pre-screen and directions (C2)

`packages/trading-core/src/research/lina-lineage.ts`, `lina-prescreen.ts`, `lina-directions.ts`:

- **Lifecycle** (`canTransition`): section 8's states. A hypothesis is a trial from REGISTERED on;
  REJECTED, NOT_CONFIRMED and the failed states are final, and a CONFIRMING slice cannot be
  withdrawn.
- **Campaign seed** (`campaignSeed`): SHA-256 of the campaign id and the full commit hash of its
  file, so it exists before any proposal.
- **Units:** a market-wide hypothesis splits by block and symbol of the block's point-in-time
  universe; a single-asset one by block and calendar month (`assetMonthUnits`). The eight blocks
  are `DISCOVERY_BLOCKS` (2021-01-01 to 2026-12-10).
- **Split** (`splitRoot`, `verifySplit`): in every block, units ordered by
  HMAC-SHA256(seed, root id ‖ market ‖ block ‖ unit); the first half, rounded up, is A. The
  record stores both lists and their hash; anyone with the commit recomputes it.
- **Inheritance** (`allowedUnits`): a root measures its A; the one material retry or any other
  descendant of a measured root measures the root's B and uses its retry; a combination of two
  roots measures B₁ ∩ B₂ and uses both retries; after that, nothing (DEFERRED_SAMPLE). A unit any
  member of a lineage measured is never measured again by it.
- **Pre-screen** (`preScreen`), in section 8's order: testable, data, lookahead (signals unchanged
  when later data is removed), duplicate (same canonical id), near duplicate (Jaccard of event
  sets at least 0.8 in the same market, timeframe, side, horizon and scope), material change (a
  descendant states it and differs from its parents), lineage (allowed units hold 100 event-days,
  else DEFERRED_SAMPLE), direction open. Its inputs are definitions and event counts
  (`EventCounter`): no return reaches it.
- **Proposer boundary** (`summarizeForProposer`): a proposer reads id, state, direction,
  event-days, mean excess and p, never a unit.
- **Directions** (`directionOf`): market, timeframe, input families of the factors, and scope.
  `directionClosure` closes one at 24 registered hypotheses with no lead in its last two batches;
  `validateReopening` accepts only the user's committed record citing a new input, new data, or a
  report dated after the closure. `allocateDirections` serves untried directions first, weights
  the rest by leads, INCONCLUSIVE results, rejections and Quinn's cost feedback, and caps each at
  25% of what remains.

Storage of these records (the insert-only journal) is C3.

### Calibration with the split (C2)

Since C2 the simulator measures each trial as a root on its portion A: half the coins of every
block, by HMAC, for both its events and its baseline. The calibration ran again under rules v2
(`apps/worker/research-results/lina-c2/`, `LINA_CALIBRATION_RUN` names the folder):

- Leg 1 false confirmation: 0 of 1,000 everywhere (upper bound 0.4%). Passes.
- Screen null passage: real Spot 6.6%, adversarial 15.3%, real Futures 17.9%, factor Spot 22.2%
  (upper bound 24.9%), factor Futures 22.5% (upper bound **25.2%**, rule 25%). **Fails by 0.2
  points.**
- The tuning run on the split chose 0.0125, not v2's 0.015.
- Mean-zero edge tested directly, both legs: 1.9 to 2.6%.
- Power falls as section 7 predicted: confirmed at a daily Sharpe of 0.3, 37 to 49% (v2 without the
  split 54 to 69%); at 0.4, 83 to 90%.

The user approved rules v3 on 2026-12-12 (`LINA_RULES_V3`): v2 with the per-batch screen level
lowered to 0.0125 and nothing else. They were committed before the final run, which took seeds
from 31,000,000, used by no earlier run.

### Calibration of v3 (final)

1,000 campaigns per generator and market, every root on its portion A. Every pass rule holds:

- Leg 1 false confirmation: 0 of 1,000 everywhere (upper bound 0.4%).
- Screen null passage: real Spot 6.8%, adversarial 13.4%, factor Futures and real Futures 16.1%
  (upper bound 18.5%), factor Spot 20.2% (upper bound 22.8%). Rule: upper bound at most 25%.
- Mean-zero edge after the screen, confirmed: 0.6 to 0.7%. Tested directly in every round: Leg 1
  alone 2.4 to 3.4%, both legs 1.6 to 1.7% (no proof covers this case; reported).
- Power, planted edges confirmed: daily Sharpe 0.2, 3 to 6%; 0.3, 40 to 48%; 0.4, 83 to 89%.
- Bootstrap KS p, reported: 0.03 (real Spot) to 0.49.

The equal counts of factor and real Futures (161) are a coincidence: their campaigns' lead
levels match in 7 of 1,000.

## Journal, ledger and recovery (C3a)

`packages/trading-core/src/research/lina-journal.ts`, `lina-ledger.ts`, `lina-recorder.ts`, and the
files in `apps/worker/src/research/lina-journal-file.ts`:

- **Journal** (`Journal`): insert-only JSON lines in `apps/worker/research-journal/lina.jsonl`. Each
  line holds its sequence, key, type, the writer's fence, the previous line's hash and its own.
  The writer appends under an exclusive lock, refuses a torn tail, a fence below the journal's
  highest and a key already used, fsyncs, and reads the line back.
- **Ledger** (`LedgerStore`): attempts (`att:<id>:<n>`, PENDING, COMMITTED or RELEASED),
  reservations of trials, executions and runtime (ACTIVE, SETTLED or RELEASED; the last two
  final; at most one ACTIVE per hypothesis and kind), the lease and the mirror. A transaction
  checks the fence first and applies all or nothing. A reservation is inserted only if
  `limit − ACTIVE − SETTLED` covers it; overruns are charged and make the campaign OVERDRAWN.
- **Lease and fence:** taking the lease adds one to the fence; the new holder quarantines a torn
  tail, writes `fence:<n>`, then reconciles. A stale worker is refused by the journal and by the
  ledger.
- **Normal path** (`LinaRecorder`): attempt and trial reservation in one transaction; `reg:<id>`
  (the commit point); attempt COMMITTED, trial SETTLED, mirror. A run reserves an execution and
  its runtime estimate, writes `run:<id>:<k>`, measures, writes the result file whole,
  `fin:<id>:<k>` with its hash, then settles the measured runtime.
- **Reconciler** (`reconcile`): applies section 11's crash-state table until a pass changes
  nothing. Rows 9 and 14 stop Lina and alert; a trial or run the journal shows and the ledger does
  not is charged again under `rec:` keys, past the limit (row 8).
- **Invariants** (`checkInvariants`): one COMMITTED attempt and one settled trial charge per reg
  line; ACTIVE trial reservations only for PENDING attempts; one ACTIVE per hypothesis and kind;
  every RUN_STARTED ended; settled trials equal the journal's registrations; the chain holds and
  the mirror equals the journal's last line.
- **Tests:** every row of the table; 21 crash points, each repeated one to five times; 1,000 seeded
  random crash sequences of one to four hypotheses (thousands of crashes): each hypothesis is
  registered once and measured once, no unique-key error, totals equal the journal.

### The ledger in the database

- **Tables** (migration `20261212150000_add_lina_ledger`): `lina_campaign_ledgers` (limits,
  OVERDRAWN, mirror), `lina_leases`, `lina_attempts`, `lina_reservations`. A partial unique index,
  `lina_reservations_one_active`, allows one ACTIVE reservation per hypothesis and kind; Prisma
  cannot express it, so review every later migration for a drop of it (`research:audit` checks
  it). Triggers refuse deleting a ledger row, changing a final state, and changing a fixed field.
- **Transactions** (`runLinaLedgerTransaction`): read the lease `FOR SHARE` and abort on a stale
  fence, lock the campaign row `FOR UPDATE`, load the campaign, apply the change, and write only
  inserts and status updates. Taking the lease is one `UPDATE … RETURNING`.
- **`DatabaseLedger`** (`apps/worker/src/research/lina-ledger-db.ts`) implements the same
  `LedgerStore` as `MemoryLedger`; the recorder is asynchronous for it. Offline tests run 200
  random crash sequences over an in-memory copy of the repository with the database's rules;
  `tests/test-lina-ledger-db.ts` runs the same checks through SQL on a throwaway database.
- **One journal per campaign:** `apps/worker/research-journal/lina-<campaign>.jsonl`, with results
  under `research-journal/results/<campaign>/`. Revision 5 names one `lina.jsonl`, but each
  campaign has its own ledger and mirror, and the mirror must equal its journal's last line.
- **`pnpm research:audit`** also checks Lina: for every campaign journal, the chain, a torn tail,
  and the invariants against its ledger, and that the partial index exists. With no journal it
  reads no database.

The migration is not applied anywhere yet. Apply it with `prisma migrate deploy` after a backup,
when Lina's first campaign is approved.

## Holdout registry and exposure audit (C3b)

`packages/trading-core/src/research/lina-holdouts.ts` holds the rules; the worker reads the
records and files.

- **Slices.** A holdout is cut into 6-month slices from its start (`holdoutSlice`). H1's last
  slice ends on 2020-09-14.
- **Audit.** `pnpm research:lina-exposure <H1|H2|H3> [--through YYYY-MM-DD]` reads every stored
  source (`backtest_runs`, paper accounts, the study reads in the data ledger and
  `WARM_UP_READS`, `mira_snapshots`, `sent_messages`, `api_read_log`) and writes
  `apps/worker/research-results/lina-holdouts/<H>-evidence-<through>.json` and `.md`: the query
  of each source, its row count, every exposed record clipped to the holdout, the first logged
  day, the audit's limits and a SHA-256. Where a record does not say which days it showed, the
  audit takes a generous window and states it: a message covers the 7 days before it in both
  markets; an office read without a range, the 30 days before it; without a market, both;
  without a symbol, every symbol. Study reads name markets, so they expose every symbol.
- **Approval.** No unit is ELIGIBLE until the user commits `<H>-approval.json` beside the
  evidence: its hash, `by: "USER"`, the full hash of the commit that added the evidence file and
  the date. The loader (`lina-holdout-registry.ts`) checks through git that both files are
  committed unchanged and that the named commit added the evidence.
- **Registry.** A unit (market, symbol, UTC day) is RESERVED (forward tests in the data ledger),
  CONSUMED (a round used its slice), EXPOSED (a record, with its reason) or ELIGIBLE. Days before
  the exposure tables existed are flagged UNLOGGED and stay ELIGIBLE (decision 5). Days after the
  evidence's last audited day are UNAUDITED and never used: re-run the audit before a round
  measures them. A retrospective holdout (H1) whose every audited unit is EXPOSED is invalid and
  no round may use it.
- **Exposure after the commit.** The first H2 audit (2026-12-12) found every H2 day exposed: the
  office reads the live market every few seconds, and Mira and the daily report describe it. A
  prospective round only uses days from its commit + 20, so anyone saw them after its members
  and rules were fixed; that cannot have shaped the round (section 6.4). On 2026-12-12 the user
  decided that in prospective rounds (H2, H3) recorded exposure does not refuse a day and a
  prospective holdout is never invalid; RESERVED, CONSUMED and UNAUDITED days still are refused,
  and each report gives the share of its event-days with recorded exposure
  (`exposedAfterCommitShare`). In H1 recorded exposure still refuses a day.
- **Rounds.** A prospective round (H2, H3) may begin inside a slice that has already started,
  but uses only days from its commit + 20: on 2026-12-12 the user chose this over refusing such
  rounds (blocking issue B2), so H2's first slice (2026-12-11 to 2027-06-10) stays usable.
  `roundWindow` starts the usable days at the later of slice start + 20 and commit + 20, and
  every prospective round is labelled PROSPECTIVE. `validateRoundTiming` refuses a round whose
  commit + 20 is past its slice's end, a consumed slice and an invalid holdout. H1 rounds are
  labelled RETROSPECTIVE. `eligibleEventDays` keeps an event only when every day of its outcome window is
  in that window, after the member's information date and ELIGIBLE, gives each refusal's reason,
  and reports the UNLOGGED share. `consumeSlice` marks the whole slice used afterwards.

Nothing here has been run on the real database yet: the evidence files and their approval come
before the first round.

## Campaign c-futures-1 and the smoke batch (C4)

- **Campaign** `apps/worker/research-campaigns/c-futures-1.json`: Futures, rules v3, alpha 0.05
  in 4 rounds, S = 0.20 over 8 batches of at most 12 at a batch level of 0.0125. Its limits are the
  smoke batch's: 12 trials, 12 executions, 60 minutes, 0 data requests; only the user raises them.
  The user approved it on 2026-12-13. Starting it takes 0.05 of Futures' lifetime 0.10.
- **Smoke plan** `c-futures-1-smoke.json`: batch `c-futures-1-b1`, 12 hand-written roots
  (proposer `hand-written-smoke-v1`) on 1h candles of study 8's point-in-time universe of 20
  coins per block: momentum, reversal, overextension, breakout, breakdown, volume spikes, RSI
  extremes, funding extremes and cross-coin rank. Each uses the frozen `m-futures-net-v2` block.
- **Runner** `pnpm research:lina-smoke` (`lina-smoke.ts`): refuses unless both files are committed
  unchanged and pass `validateCampaign` and `validateSmokePlan`; the seed comes from the commit
  that added the campaign file. Each root is pre-screened, registered through the journal
  (`apps/worker/research-journal/lina-c-futures-1.jsonl`) and the database ledger, and measured
  once on its portion A: half of each block's coins, which alone form the panel, so no price,
  rank or baseline of portion B enters. The batch is screened by Leg 2 p-values, Holm at 0.0125
  (failed trials at p = 1) and the lead guards, and the invariants are checked. Repeating it
  registers and runs nothing twice.
- **Report** `apps/worker/research-results/lina-c4/`. A lead is a candidate, never evidence; the
  smoke batch confirms nothing and spends no alpha.

## The autonomous loop (C5a)

`pnpm research:lina-loop [--batches <n>]` (`lina-loop.ts`, pure parts in `trading-core`
`lina-loop.ts`) runs batch after batch of campaign `c-futures-1` until something stops it.

- **Proposers** read hypothesis-level summaries and specs only, never a unit's outcome:
  `grid-v1`, 32 frozen roots on 1h candles across candle shapes, RSI, price against its EMA,
  price, rank, volume, funding, and price with volume; and `mutation-v1`, one descendant per lead
  root that holds it for the next horizon on the ladder (12 for 24). A descendant uses its root's
  one retry and is measured on the root's portion B. Combinations are not proposed yet.
- **Slots**: a batch holds at most 12, fewer when the trials, executions or runtime left (at 5
  minutes a run) are fewer. Untried directions get slots first; then tried ones by the weights of
  `allocateDirections` (leads and inconclusive results raise them, rejections lower them); no
  direction gets more than a quarter of the batch, nor more than it has proposals for.
- **Each batch**: pre-screen in the proposers' order until each direction's slots are filled;
  register, run once, and screen as in C4 (Leg 2, Holm at 0.0125 over every trial, failed ones at
  p = 1, then the lead guards). A hypothesis ends LEAD, REJECTED, INCONCLUSIVE (fewer than 100
  event-days measured) or FAILED. A `BATCH` journal line records the outcome and every proposal
  examined, which is never proposed again. A direction with at least 24 trials whose last two
  batches gave no lead gets a `CLOSE` line; its proposals are then refused. No reopening record
  exists yet, so nothing reopens.
- **Stops**: OVERDRAWN, all K = 8 batches used (the smoke batch is the first), no trial, no
  execution, or less runtime than one run's estimate left; an invariant failing; or no proposal
  passing the pre-screen. A batch begun before a crash is finished as planned; nothing joins it.
- **Limits** rise only through the committed file `research-campaigns/c-futures-1-limits.json`
  (`validateLimitsFile`): raises approved by the user, in date order, never lowered, data requests
  0. Each raise is applied to the ledger once (a `LIMITS` journal line). Raising limits does not
  clear OVERDRAWN.
- **Reports**: `apps/worker/research-results/lina-c5/`, one file per batch and the campaign
  summary; alerts for new leads, closures and stops. Leads are candidates, never evidence.

## Confirmation rounds (C5b)

`pnpm research:lina-round draft <round> <holdout> <slice> <ids...> | check <round id> | run <round id>`
(`lina-round.ts`; pure parts in `trading-core` `lina-rounds.ts`).

- **Round file** `apps/worker/research-rounds/<campaign>-r<n>.json`, never edited once written:
  members (1 to 12 LEADs of the campaign, each with its spec, its discovery result's SHA-256 and
  event-days, and Leg 1's clip width and seeded betting rule computed from its discovery z), the
  holdout and slice, and the user's approval. `validateRoundFile` recomputes every hash and
  setting from the journal and result files. Committing a round file spends its share α / R
  (0.0125) whatever happens; the alpha ledger is the set of committed round files.
- **Runner** refuses unless: the file is committed unchanged; its share is available (campaign
  0.05, market lifetime 0.10); the holdout's audit evidence and the user's approval load; the
  timing holds (commit plus the 20-day embargo before the slice's end, slice not consumed); the
  slice has ended; and the journal holds no `round:<id>` line. It then measures each member on
  the slice's point-in-time universe, keeps the event-days whose whole outcome window is
  eligible for every coin with an event that day, and decides: Leg 1 on clipped z with the
  file's fixed rule over interleaved streams, Leg 2 on d, p = max of the two, Holm at the share,
  mean net above 0, and at least 40 eligible event-days. The result is a `ROUND` journal line (so
  it never runs twice) and `research-results/lina-rounds/<id>.{json,md}`; the slice is CONSUMED.
- **Data for a slice**: the loader of slice candles (approved Binance archives, the universe rule
  applied at the slice's own dates) is not built yet; the runner refuses before needing it until
  the slice ends. Rounds' runtime is not yet charged to the campaign's budget.
- **Hand-off**: each CONFIRMED member goes to Quinn with validity CONFIRMED and implementability
  UNTESTED. A PROSPECTIVE one needs Quinn's strategy test and the user's approval of its own
  forward test; a RETROSPECTIVE one first needs a later PROSPECTIVE confirmation.
- **Quinn's reports** (`apps/worker/research-quinn/*.json`, `validateQuinnReport`): about a
  handed-off behaviour, dated after its slice, with one reason of STATISTICAL_FAILURE, HIGH_COSTS,
  EXECUTION_DIFFICULTY, DATA_QUALITY or RISK_MANAGEMENT. HIGH_COSTS and EXECUTION_DIFFICULTY lower
  the direction's weight in the loop's allocation; nothing changes how anything is judged.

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

## C6: the office (done 2026-12-13)

Lina's room and Rhea's room now repeat stored facts about her research. `apps/api/src/services/lina-research.ts`
reads the committed campaign, limits, round and holdout-evidence files and Lina's journal; the database
ledger is read only for OVERDRAWN. `/api/lina` returns them with her rules and the C0 report.

- Lina's room: the error budget per market (taken by campaigns, spent by rounds); each campaign's batches,
  budget, directions (open or closed, with counts) and leads, every lead labelled "candidate, not evidence";
  confirmation rounds with PROSPECTIVE/RETROSPECTIVE, share, members and state; each holdout's audit and
  whether the user approved that evidence; trials counted including Lina's own.
- Rhea's room: each campaign's budget (ideas, runs, minutes, data requests, raises, OVERDRAWN).
- The office is read-only for Lina: it cannot start a run, and approvals stay committed files written by the
  user. Lina's brief never calls a lead evidence (`apps/web/tests/office.test.ts`).
