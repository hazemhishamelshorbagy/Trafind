# Lina: behaviour discovery (Phase C)

The approved design is Revision 5 of the Phase C design doc (approved 2026-12-12, decisions B1 to B11
taken as recommended). This file keeps what the code relies on. Nothing here trades: Lina finds
and confirms market behaviours, and a confirmed behaviour still needs its own forward test.

## Rules v1 (`packages/trading-core/src/research/lina-rules.ts`)

| Rule | Value |
| --- | --- |
| Alpha per campaign | 0.05, over 4 confirmation rounds of 0.0125 each, spent whatever the result |
| Lifetime alpha per market | 0.10 (two campaigns); Spot and Futures are separate campaigns |
| Discovery screen | S = 0.20 over K = 8 batches of at most 12 hypotheses; null passage near 20%, upper bound 25% |
| Discovery data | 2021-01-01 to 2026-12-10, split in two halves per root; one material retry per root |
| Confirmation | p = max(e-process, block bootstrap with 20-day blocks), Holm at alpha / R; 20-day embargo |
| Deflated Sharpe | DSR* = Φ(SR̂√(T−1)/√v − √(2 ln N)) ≥ 0.95, reported at N, 2N and 10N |
| Directions | closed after 24 hypotheses and two batches in a row without a lead; only the user reopens |
| Trials N | studies 1 to 12 and every later registered trial; an INCOMPLETE study counts 4× |
| Holdouts | H1 Spot 2018-01-01 to 2020-09-14 (retrospective; see the C0 check below), H2 Spot from 2026-12-11, H3 Futures from 2027-06-15, in 6-month slices |

A campaign file must pass `validateCampaign`: it uses these numbers unchanged and fits in what its
market has left of the lifetime alpha. The user approves it before its first registration.

A RETROSPECTIVE confirmation (H1) may be handed on only with that label; a forward test needs a
later PROSPECTIVE confirmation (H2 or H3).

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
