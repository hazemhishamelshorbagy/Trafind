# Lina batch c-futures-1-b5

A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.

Budget after the batch: 58 of 96 trials, 58 of 96 executions, 2.41 of 480 minutes.
No direction closed.

| Hypothesis | Name | Proposer | Direction | State | Event-days | Mean d | p | Guards failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| h-0cba26e9ce2a | bullish engulfing candle | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2169 | -0.063% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-75507e957737 | bearish engulfing candle | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2169 | -0.065% | 0.9998 | mean excess not above 0; not positive without the best five days; positive in 1 blocks, fewer than 6 |
| h-0561e15601d4 | full-bodied rising candle | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2136 | -0.050% | 0.9899 | mean excess not above 0; not positive without the best five days; positive in 1 blocks, fewer than 6 |
| h-d56d26bf6400 | 30-hour RSI below 30, held 12 hours | mutation-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 314 | 2.282% | 0.0001 |  |
| h-90fd36f190e3 | 30-hour RSI above 70 | grid-v1 | USD_M_FUTURES/1h/indicator/universe | REJECTED | 494 | 0.546% | 0.1231 | positive in 5 blocks, fewer than 6 |
| h-88ede5523fb3 | 14-hour RSI below 20 | grid-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 323 | 2.060% | 0.0001 |  |
| h-106acc035e6b | close 10% above its 200-hour EMA, held 12 hours | mutation-v1 | USD_M_FUTURES/1h/indicator+price/universe | LEAD | 983 | 0.856% | 0.0001 |  |
| h-6227b7e03fff | 5-hour return below -3%, held 6 hours | mutation-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1828 | 0.587% | 0.0001 |  |
| h-048c91fd0fed | 5-hour return above 3%, held 6 hours | mutation-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1870 | 0.407% | 0.0001 |  |
| h-93e0cf92eec6 | 50-hour return below -10%, held 12 hours | mutation-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 817 | 1.304% | 0.0001 |  |

## Proposals examined

| Proposal | Name | Proposer | State | Reasons |
| --- | --- | --- | --- | --- |
| h-0cba26e9ce2a | bullish engulfing candle | grid-v1 | READY |  |
| h-75507e957737 | bearish engulfing candle | grid-v1 | READY |  |
| h-0561e15601d4 | full-bodied rising candle | grid-v1 | READY |  |
| h-d56d26bf6400 | 30-hour RSI below 30, held 12 hours | mutation-v1 | READY |  |
| h-90fd36f190e3 | 30-hour RSI above 70 | grid-v1 | READY |  |
| h-88ede5523fb3 | 14-hour RSI below 20 | grid-v1 | READY |  |
| h-106acc035e6b | close 10% above its 200-hour EMA, held 12 hours | mutation-v1 | READY |  |
| h-6227b7e03fff | 5-hour return below -3%, held 6 hours | mutation-v1 | READY |  |
| h-048c91fd0fed | 5-hour return above 3%, held 6 hours | mutation-v1 | READY |  |
| h-93e0cf92eec6 | 50-hour return below -10%, held 12 hours | mutation-v1 | READY |  |
