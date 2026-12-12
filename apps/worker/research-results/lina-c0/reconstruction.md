# Lina C0: historical trials and the H1 check

Written by `pnpm research:lina-c0` from committed sources. Do not edit by hand.

## Trials so far

| Study | Record | Listed | Counted | Why |
| --- | --- | ---: | ---: | --- |
| 1 | INCOMPLETE | 6 | 24 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 2 | INCOMPLETE | 6 | 24 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 3 | INCOMPLETE | 1 | 4 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 4 | INCOMPLETE | 1 | 4 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 5 | INCOMPLETE | 2 | 8 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 6 | INCOMPLETE | 29 | 116 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 7 | INCOMPLETE | 2 | 8 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 8 | INCOMPLETE | 2 | 8 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 9 | INCOMPLETE | 1 | 4 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 10 | INCOMPLETE | 2 | 8 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 11 | INCOMPLETE | 2 | 8 | Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried. |
| 12 | COMPLETE | 1 | 1 | Registered in its rules commit 8078b29, before the run. |
| FT1 | COMPLETE | 2 | 2 | Both ideas fixed in docs/strategy-research.md (rules 2026-12-11) before its start on 2026-12-14. |
| d-b1 | COMPLETE | 12 | 12 | Registered by committing batch b1 (e150613) before the run. |
| office | COMPLETE | 7 | 7 | backtest_runs, read 2026-12-12: EMA Trend Pullback, Spot 1h, 6 runs from 2026-11-22; EMA Trend Pullback Long/Short, Futures 4h, 1 run on 2026-12-11. All data from 2025-12-08 on. |

Listed trials: **76**. Counted N for DSR*: **238**. DSR* is also reported at 238, 476, 2380.

## H1 (Spot, 2018-01-01 to 2020-12-31)

H1 is **not clean**. These reads fall inside it:

| Study | Use | From | To (exclusive) | Source |
| --- | --- | --- | --- | --- |
| 6 | WARM_UP | 2020-09-15 | 2021-01-01 | apps/worker/src/backtesting/five-strategies-study.ts: RANGE starts 2020-09-15 (BTC, ETH, SOL, XRP, BNB; 15m, 1h, 4h) |
| 7 | WARM_UP | 2020-11-02 | 2021-01-01 | apps/worker/src/backtesting/weekly-momentum-study.ts: HISTORY_DAYS = 60 before block 2021-01-01 (daily candles) |

Spot data before 2020-09-15 has not been read by any study. The user decides whether H1 ends the day before that.
