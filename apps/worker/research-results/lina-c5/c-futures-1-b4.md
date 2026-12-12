# Lina batch c-futures-1-b4

A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.

Budget after the batch: 48 of 96 trials, 48 of 96 executions, 1.78 of 480 minutes.
No direction closed.

| Hypothesis | Name | Proposer | Direction | State | Event-days | Mean d | p | Guards failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| h-e98a524496d9 | four falling candles in a row | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2088 | -0.196% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-38911859bab6 | long lower wick | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2169 | 0.008% | 0.4180 | not positive without the best five days; positive in 4 blocks, fewer than 6 |
| h-2539738e02d0 | long upper wick | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2168 | 0.021% | 0.1723 | positive in 5 blocks, fewer than 6 |
| h-c27a2e06e6ee | last funding below -0.05% | grid-v1 | USD_M_FUTURES/1h/funding/universe | REJECTED | 463 | 0.108% | 0.3735 | not positive without the best five days; positive in 3 blocks, fewer than 6 |
| h-186ee203a88f | mean of the last 9 funding rates above 0.03% | grid-v1 | USD_M_FUTURES/1h/funding/universe | REJECTED | 257 | 0.865% | 0.0051 | positive in 5 blocks, fewer than 6 |
| h-d6311595c1ae | 6-hour RSI below 20, held 6 hours | mutation-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 1551 | 0.861% | 0.0001 |  |
| h-8d8769ab50ab | 6-hour RSI above 80, held 6 hours | mutation-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 1705 | 0.713% | 0.0001 |  |
| h-21b4bb15d903 | 30-hour RSI below 30 | grid-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 300 | 3.236% | 0.0001 |  |
| h-5d1791cb2983 | close 10% above its 200-hour EMA | grid-v1 | USD_M_FUTURES/1h/indicator+price/universe | LEAD | 962 | 0.615% | 0.0010 |  |
| h-92a8cc0b4e22 | 5-hour return below -3% | grid-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1774 | 0.487% | 0.0001 |  |
| h-2857d8453a92 | 5-hour return above 3% | grid-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1945 | 0.347% | 0.0001 |  |
| h-60c43ffa581f | 50-hour return below -10% | grid-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 895 | 1.353% | 0.0001 |  |

## Proposals examined

| Proposal | Name | Proposer | State | Reasons |
| --- | --- | --- | --- | --- |
| h-e98a524496d9 | four falling candles in a row | grid-v1 | READY |  |
| h-38911859bab6 | long lower wick | grid-v1 | READY |  |
| h-2539738e02d0 | long upper wick | grid-v1 | READY |  |
| h-c27a2e06e6ee | last funding below -0.05% | grid-v1 | READY |  |
| h-186ee203a88f | mean of the last 9 funding rates above 0.03% | grid-v1 | READY |  |
| h-d6311595c1ae | 6-hour RSI below 20, held 6 hours | mutation-v1 | READY |  |
| h-8d8769ab50ab | 6-hour RSI above 80, held 6 hours | mutation-v1 | READY |  |
| h-21b4bb15d903 | 30-hour RSI below 30 | grid-v1 | READY |  |
| h-5d1791cb2983 | close 10% above its 200-hour EMA | grid-v1 | READY |  |
| h-92a8cc0b4e22 | 5-hour return below -3% | grid-v1 | READY |  |
| h-2857d8453a92 | 5-hour return above 3% | grid-v1 | READY |  |
| h-60c43ffa581f | 50-hour return below -10% | grid-v1 | READY |  |
